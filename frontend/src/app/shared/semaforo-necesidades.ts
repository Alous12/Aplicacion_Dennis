import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Registro } from '../core/modelos';

export type Nivel = 'rojo' | 'ambar' | 'verde';

/** Semáforo por cantidad de necesidades pendientes: 0–1 verde, 2–3 ámbar, 4 o más rojo. */
export function nivelNecesidades(pendientes: number): Nivel {
  if (pendientes >= 4) return 'rojo';
  if (pendientes >= 2) return 'ambar';
  return 'verde';
}

export const NIVELES: Record<Nivel, { etiqueta: string; icono: string }> = {
  rojo: { etiqueta: 'Más necesidades', icono: 'error' },
  ambar: { etiqueta: 'Intermedio', icono: 'warning' },
  verde: { etiqueta: 'Pocas necesidades', icono: 'check_circle' },
};

export interface FilaSemaforo {
  id: string;
  nombre: string;
  pendientes: number;
  urgentes: number;
  nivel: Nivel;
}

/** Indicadores (rojo / ámbar / verde) para saber qué ministerio necesita más prioridad. */
@Component({
  selector: 'app-semaforo-necesidades',
  imports: [RouterLink],
  template: `
    <p class="leyenda pequeno texto-2">
      @for (n of niveles; track n.clave) {
        <span><span class="punto" [attr.data-nivel]="n.clave"></span>{{ n.etiqueta }} ({{ n.rango }})</span>
      }
    </p>
    @if (filas().length) {
      <div class="rejilla">
        @for (f of filas(); track f.id) {
          <a class="indicador" [attr.data-nivel]="f.nivel" [routerLink]="['/ministerios/necesidades', f.id]"
            [attr.aria-label]="f.nombre + ': ' + nivel(f.nivel).etiqueta + ', ' + f.pendientes + ' pendientes'">
            <span class="icono estado">{{ nivel(f.nivel).icono }}</span>
            <span class="texto">
              <strong>{{ f.nombre }}</strong>
              <span class="insignia" [class]="f.nivel">{{ nivel(f.nivel).etiqueta }}</span>
              <span class="pequeno texto-2">
                {{ f.pendientes }} pendiente{{ f.pendientes === 1 ? '' : 's' }}@if (f.urgentes) {<span> · {{ f.urgentes }} urgente{{ f.urgentes === 1 ? '' : 's' }}</span>}
              </span>
            </span>
          </a>
        }
      </div>
    } @else {
      <p class="texto-2 pequeno">Aún no hay ministerios registrados.</p>
    }
  `,
  styles: `
    :host { display: block; }
    .leyenda {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      margin: 0 0 10px;
    }
    .punto {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      margin-right: 5px;
      vertical-align: -1px;
    }
    [data-nivel='rojo'] { --nivel: var(--nivel-rojo); }
    [data-nivel='ambar'] { --nivel: var(--nivel-ambar); }
    [data-nivel='verde'] { --nivel: var(--nivel-verde); }
    .punto { background: var(--nivel); }
    .rejilla {
      display: grid;
      gap: 8px;
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    }
    .indicador {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--borde);
      border-left: 5px solid var(--nivel);
      border-radius: 10px;
      background: var(--superficie);
      color: inherit;
      text-decoration: none;
      &:hover { background: var(--superficie-2); }
      .estado { color: var(--nivel); font-size: 26px; }
      .texto {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
        align-items: flex-start;
        gap: 3px;
        strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
      }
      .insignia { white-space: nowrap; }
    }
  `,
})
export class SemaforoNecesidades {
  readonly ministerios = input<Registro[]>([]);
  readonly necesidades = input<Registro[]>([]);

  readonly niveles = [
    { clave: 'rojo', etiqueta: NIVELES.rojo.etiqueta, rango: '4 o más' },
    { clave: 'ambar', etiqueta: NIVELES.ambar.etiqueta, rango: '2–3' },
    { clave: 'verde', etiqueta: NIVELES.verde.etiqueta, rango: '0–1' },
  ];

  /** Ministerios ordenados de mayor a menor prioridad. */
  readonly filas = computed<FilaSemaforo[]>(() => {
    const cuenta = new Map<string, { pendientes: number; urgentes: number }>();
    for (const n of this.necesidades()) {
      if (n['estado'] === 'resuelta') continue;
      const c = cuenta.get(n['ministerioId']) ?? { pendientes: 0, urgentes: 0 };
      c.pendientes++;
      if (n['prioridad'] === 'alta') c.urgentes++;
      cuenta.set(n['ministerioId'], c);
    }
    return this.ministerios()
      .map((m) => {
        const c = cuenta.get(m.id) ?? { pendientes: 0, urgentes: 0 };
        return { id: m.id, nombre: String(m['nombre'] ?? ''), ...c, nivel: nivelNecesidades(c.pendientes) };
      })
      .sort((a, b) => b.pendientes - a.pendientes || b.urgentes - a.urgentes || a.nombre.localeCompare(b.nombre));
  });

  nivel(n: Nivel) {
    return NIVELES[n];
  }
}
