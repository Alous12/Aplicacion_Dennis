import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { MESES, moneda } from '../core/utilidades';

export interface FilaMes {
  mes: string; // AAAA-MM
  ingresos: number;
  ventas: number;
  egresos: number;
  entradas: number; // ingresos + ventas
}

export interface ResumenFinanzas {
  meses: FilaMes[];
  actual: FilaMes;
  anterior: FilaMes;
  variacion: { entradas: number | null; egresos: number | null };
  saldo: number;
  reservado: number;
  disponible: number;
  ejecutado: Record<string, number>;
}

/** Mes local actual (AAAA-MM), para no depender de la zona horaria del servidor. */
export function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const nombreMes = (m: string) => MESES[Number(m.slice(5, 7)) - 1] ?? m;
const corto = (m: string) => nombreMes(m).slice(0, 3);

// Dos series con colores distinguibles también para daltónicos (azul / naranja oscuro).
const COLOR_ENTRADAS = 'var(--grafico-1)';
const COLOR_EGRESOS = 'var(--grafico-2)';

// Geometría del gráfico (unidades del viewBox).
const ANCHO = 640;
const ALTO = 220;
const MARGEN = { arriba: 12, derecha: 8, abajo: 28, izquierda: 56 };

/** Cifra abreviada para el eje: 1.2 mil, 15 mil… */
function abreviar(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('es', { maximumFractionDigits: 1 })} M`;
  if (n >= 1000) return `${(n / 1000).toLocaleString('es', { maximumFractionDigits: 1 })} mil`;
  return n.toLocaleString('es', { maximumFractionDigits: 0 });
}

/** Escala "bonita" para el eje Y (4 líneas de referencia). */
function escala(maximo: number): number[] {
  if (maximo <= 0) return [0, 1];
  const paso0 = maximo / 4;
  const pot = 10 ** Math.floor(Math.log10(paso0));
  const paso = [1, 2, 2.5, 5, 10].map((f) => f * pot).find((p) => p >= paso0)!;
  return Array.from({ length: Math.ceil(maximo / paso) + 1 }, (_, i) => i * paso);
}

/** Barra con las esquinas superiores redondeadas y la base recta sobre el eje. */
function barra(x: number, y: number, ancho: number, alto: number): string {
  if (alto <= 0) return '';
  const r = Math.min(4, ancho / 2, alto);
  const base = y + alto;
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + ancho - r}Q${x + ancho},${y} ${x + ancho},${y + r}V${base}Z`;
}

/**
 * Tarjeta de finanzas del inicio: comparación con el mes anterior (↑ 12 %),
 * gráfico de barras de los últimos meses y dinero disponible.
 */
@Component({
  selector: 'app-resumen-finanzas',
  imports: [RouterLink],
  template: `
    @if (datos(); as d) {
      <section class="tarjeta" style="--modulo: var(--c-tesoreria)">
        <div class="tarjeta-titulo"><span class="icono">monitoring</span> Finanzas de {{ nombreMes(d.actual.mes) }}</div>

        <div class="kpis">
          <div class="kpi">
            <span class="etiqueta">Entradas (ofrendas, diezmos y ventas)</span>
            <strong>{{ moneda(d.actual.entradas) }}</strong>
            <span class="cambio" [class]="claseCambio(d.variacion.entradas, false)">
              @if (d.variacion.entradas === null) {
                Sin datos de {{ nombreMes(d.anterior.mes) }}
              } @else {
                <span class="icono">{{ d.variacion.entradas >= 0 ? 'arrow_upward' : 'arrow_downward' }}</span>
                {{ porcentaje(d.variacion.entradas) }} vs. {{ nombreMes(d.anterior.mes) }}
              }
            </span>
          </div>
          <div class="kpi">
            <span class="etiqueta">Egresos (pagos)</span>
            <strong>{{ moneda(d.actual.egresos) }}</strong>
            <span class="cambio" [class]="claseCambio(d.variacion.egresos, true)">
              @if (d.variacion.egresos === null) {
                Sin datos de {{ nombreMes(d.anterior.mes) }}
              } @else {
                <span class="icono">{{ d.variacion.egresos >= 0 ? 'arrow_upward' : 'arrow_downward' }}</span>
                {{ porcentaje(d.variacion.egresos) }} vs. {{ nombreMes(d.anterior.mes) }}
              }
            </span>
          </div>
          <div class="kpi">
            <span class="etiqueta">Disponible</span>
            <strong>{{ moneda(d.disponible) }}</strong>
            <span class="cambio neutro">Saldo {{ moneda(d.saldo) }} · apartado {{ moneda(d.reservado) }}</span>
          </div>
        </div>

        <div class="leyenda" aria-hidden="true">
          <span><i [style.background]="colorEntradas"></i>Entradas</span>
          <span><i [style.background]="colorEgresos"></i>Egresos</span>
        </div>
        <div class="grafico" #grafico (mouseleave)="activo.set(null)">
          <svg [attr.viewBox]="'0 0 ' + ancho() + ' ' + alto" role="img" [attr.aria-label]="descripcion()">
            @for (t of geometria().marcas; track t.valor) {
              <line class="rejilla" [attr.x1]="margen.izquierda" [attr.x2]="ancho() - margen.derecha" [attr.y1]="t.y" [attr.y2]="t.y" />
              <text class="eje" [attr.x]="margen.izquierda - 6" [attr.y]="t.y + 4" text-anchor="end">{{ t.texto }}</text>
            }
            @for (g of geometria().grupos; track g.mes; let i = $index) {
              <path [attr.d]="g.entradas" [style.fill]="colorEntradas" [attr.opacity]="activo() === null || activo() === i ? 1 : 0.45" />
              <path [attr.d]="g.egresos" [style.fill]="colorEgresos" [attr.opacity]="activo() === null || activo() === i ? 1 : 0.45" />
              <text class="eje" [class.actual]="i === geometria().grupos.length - 1" [attr.x]="g.centro" [attr.y]="alto - 8" text-anchor="middle">{{ g.etiqueta }}</text>
              <!-- Zona de toque más grande que las barras -->
              <rect class="zona" [attr.x]="g.zonaX" [attr.y]="margen.arriba" [attr.width]="g.zonaAncho" [attr.height]="alto - margen.arriba - margen.abajo"
                (mouseenter)="activo.set(i)" (click)="activo.set(activo() === i ? null : i)" />
            }
            <line class="base" [attr.x1]="margen.izquierda" [attr.x2]="ancho() - margen.derecha" [attr.y1]="geometria().y0" [attr.y2]="geometria().y0" />
          </svg>
          @if (activo() !== null) {
            @let f = d.meses[activo()!];
            <div class="tooltip" [style.left.%]="(geometria().grupos[activo()!].centro / ancho()) * 100">
              <strong>{{ nombreMes(f.mes) }} {{ f.mes.slice(0, 4) }}</strong>
              <span><i [style.background]="colorEntradas"></i>Entradas <b>{{ moneda(f.entradas) }}</b></span>
              <span class="sub">Ofrendas/diezmos {{ moneda(f.ingresos) }} · Ventas {{ moneda(f.ventas) }}</span>
              <span><i [style.background]="colorEgresos"></i>Egresos <b>{{ moneda(f.egresos) }}</b></span>
              <span>Balance <b>{{ moneda(f.entradas - f.egresos) }}</b></span>
            </div>
          }
        </div>

        <details class="tabla-datos">
          <summary>Ver como tabla</summary>
          <table class="tabla">
            <thead>
              <tr><th>Mes</th><th class="num">Entradas</th><th class="num">Egresos</th><th class="num">Balance</th></tr>
            </thead>
            <tbody>
              @for (f of d.meses; track f.mes) {
                <tr>
                  <td>{{ nombreMes(f.mes) }} {{ f.mes.slice(0, 4) }}</td>
                  <td class="num">{{ moneda(f.entradas) }}</td>
                  <td class="num">{{ moneda(f.egresos) }}</td>
                  <td class="num">{{ moneda(f.entradas - f.egresos) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </details>

        <a class="btn btn-texto mt" routerLink="/tesoreria/reportes">Ver reportes <span class="icono">chevron_right</span></a>
      </section>
    }
  `,
  styles: `
    .kpis {
      display: grid;
      gap: 12px;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      margin-bottom: 12px;
    }
    .kpi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      .etiqueta {
        font-size: 0.8rem;
        color: var(--texto-2);
      }
      strong {
        font-family: var(--fuente-titulo);
        font-size: 22px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
    }
    .cambio {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      font-size: 0.85rem;
      font-weight: 600;
      .icono {
        font-size: 16px;
      }
      &.bien {
        color: var(--exito);
      }
      &.mal {
        color: var(--peligro);
      }
      &.neutro {
        color: var(--texto-2);
        font-weight: 500;
      }
    }
    .leyenda {
      display: flex;
      gap: 16px;
      font-size: 0.8rem;
      color: var(--texto-2);
      margin-bottom: 4px;
    }
    i {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 2px;
      margin-right: 6px;
      vertical-align: -1px;
    }
    .grafico {
      position: relative;
    }
    svg {
      width: 100%;
      height: auto;
      display: block;
      overflow: visible;
    }
    .rejilla {
      stroke: var(--borde);
      stroke-width: 1;
    }
    .base {
      stroke: var(--texto-2);
      stroke-width: 1;
    }
    .eje {
      font-size: 11px;
      fill: var(--texto-2);
      &.actual {
        font-weight: 700;
        fill: var(--texto);
      }
    }
    .zona {
      fill: transparent;
      cursor: pointer;
    }
    .tooltip {
      position: absolute;
      top: 0;
      transform: translateX(-50%);
      background: var(--superficie);
      border: 1px solid var(--borde);
      box-shadow: var(--sombra-alta);
      border-radius: 10px;
      padding: 8px 10px;
      font-size: 0.8rem;
      display: flex;
      flex-direction: column;
      gap: 2px;
      pointer-events: none;
      white-space: nowrap;
      z-index: 2;
      .sub {
        color: var(--texto-2);
        padding-left: 16px;
      }
    }
    .tabla-datos {
      margin-top: 8px;
      summary {
        cursor: pointer;
        font-size: 0.85rem;
        color: var(--texto-2);
      }
    }
  `,
})
export class ResumenFinanzasTarjeta {
  private api = inject(ApiService);
  readonly datos = signal<ResumenFinanzas | null>(null);
  readonly activo = signal<number | null>(null);
  readonly moneda = moneda;
  readonly nombreMes = nombreMes;
  readonly colorEntradas = COLOR_ENTRADAS;
  readonly colorEgresos = COLOR_EGRESOS;
  /** Ancho real del gráfico en píxeles: el texto del eje no crece con la pantalla. */
  readonly ancho = signal(ANCHO);
  private readonly contenedor = viewChild<ElementRef<HTMLElement>>('grafico');
  readonly alto = ALTO;
  readonly margen = MARGEN;

  readonly geometria = computed(() => {
    const filas = this.datos()?.meses ?? [];
    const maximo = Math.max(0, ...filas.flatMap((f) => [f.entradas, f.egresos]));
    const marcas = escala(maximo);
    const tope = marcas[marcas.length - 1] || 1;
    const y0 = ALTO - MARGEN.abajo;
    const altoUtil = y0 - MARGEN.arriba;
    const y = (v: number) => y0 - (v / tope) * altoUtil;
    const anchoGrupo = (this.ancho() - MARGEN.izquierda - MARGEN.derecha) / Math.max(1, filas.length);
    const anchoBarra = Math.min(28, (anchoGrupo - 16) / 2);
    const separacion = 2; // espacio entre las dos barras del mes
    return {
      y0,
      marcas: marcas.map((v) => ({ valor: v, y: y(v), texto: abreviar(v) })),
      grupos: filas.map((f, i) => {
        const centro = MARGEN.izquierda + anchoGrupo * i + anchoGrupo / 2;
        const xE = centro - anchoBarra - separacion / 2;
        const xG = centro + separacion / 2;
        return {
          mes: f.mes,
          etiqueta: corto(f.mes),
          centro,
          zonaX: MARGEN.izquierda + anchoGrupo * i,
          zonaAncho: anchoGrupo,
          entradas: barra(xE, y(f.entradas), anchoBarra, y0 - y(f.entradas)),
          egresos: barra(xG, y(f.egresos), anchoBarra, y0 - y(f.egresos)),
        };
      }),
    };
  });

  readonly descripcion = computed(() => {
    const d = this.datos();
    if (!d) return '';
    return `Entradas y egresos de los últimos ${d.meses.length} meses. ${d.meses.map((f) => `${nombreMes(f.mes)}: entradas ${moneda(f.entradas)}, egresos ${moneda(f.egresos)}`).join('; ')}.`;
  });

  constructor() {
    effect((alLimpiar) => {
      const el = this.contenedor()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const obs = new ResizeObserver(([e]) => this.ancho.set(Math.max(280, Math.round(e.contentRect.width))));
      obs.observe(el);
      alLimpiar(() => obs.disconnect());
    });
    this.api
      .get<ResumenFinanzas>(`finanzas/resumen?mes=${mesActual()}&meses=6`)
      .then((d) => this.datos.set(d))
      .catch(() => {
        /* sin permiso o sin conexión: la tarjeta no se muestra */
      });
  }

  porcentaje(v: number) {
    return `${Math.abs(v).toLocaleString('es', { maximumFractionDigits: 1 })} %`;
  }

  /** Subir las entradas es bueno; subir los egresos, no. */
  claseCambio(v: number | null, alReves: boolean) {
    if (v === null || v === 0) return 'cambio neutro';
    return (v > 0) !== alReves ? 'cambio bien' : 'cambio mal';
  }
}
