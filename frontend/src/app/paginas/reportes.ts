import { ApplicationRef, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeError } from '../core/auth.interceptor';
import { AuthService } from '../core/auth.service';
import { ConfigService } from '../core/config.service';
import { ApiService } from '../core/api.service';
import type { Opcion, Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { deISO, descargarCSV, fechaCorta, fechaLarga, hoy, legible, MESES, moneda, primerDiaMes, ultimoDiaMes } from '../core/utilidades';
import { DetalleConteo, type ConteoImpreso } from './detalle-conteo';
import { CATEGORIA_EGRESO, METODO_PAGO, ORIGEN_INGRESO, textoOrigen, textoTipo } from '../modulos.config';
import { Deslizable } from '../shared/deslizable';

interface Fila {
  clave: string;
  etiqueta: string;
  monto: number;
  presupuesto?: number;
}

/** Método de pago de un ingreso, pago o venta. */
const metodoDe = (r: Registro) => String(r['metodo'] || r['metodoPago'] || '');
const sumar = (l: Registro[], campo: string) => l.reduce((a, r) => a + (Number(r[campo]) || 0), 0);
const porFecha = (a: Registro, b: Registro) => String(a['fecha']).localeCompare(String(b['fecha']));

/** Agrupa una lista sumando un campo; devuelve filas ordenadas de mayor a menor. */
function agrupar(lista: Registro[], campo: string, montoCampo: string, etiquetas: (v: string) => string): Fila[] {
  const m = new Map<string, number>();
  for (const r of lista) {
    const k = String(r[campo] || '—');
    m.set(k, (m.get(k) ?? 0) + (Number(r[montoCampo]) || 0));
  }
  return [...m.entries()].map(([clave, monto]) => ({ clave, etiqueta: etiquetas(clave), monto })).sort((a, b) => b.monto - a.monto);
}

const etiquetaDe = (lista: Opcion[]) => (v: string) => lista.find((o) => o.valor === v)?.etiqueta ?? legible(v);

type Atajo = 'mes' | 'mesAnterior' | 'anio' | 'anioAnterior';

/** Rango de fechas de cada atajo. */
function rangoDe(a: Atajo): { desde: string; hasta: string } {
  const h = new Date();
  switch (a) {
    case 'mes':
      return { desde: primerDiaMes(h), hasta: ultimoDiaMes(h) };
    case 'mesAnterior': {
      const m = new Date(h.getFullYear(), h.getMonth() - 1, 1);
      return { desde: primerDiaMes(m), hasta: ultimoDiaMes(m) };
    }
    case 'anio':
      return { desde: `${h.getFullYear()}-01-01`, hasta: `${h.getFullYear()}-12-31` };
    case 'anioAnterior':
      return { desde: `${h.getFullYear() - 1}-01-01`, hasta: `${h.getFullYear() - 1}-12-31` };
  }
}

/** Reportes financieros por rango de fechas: resumen, desgloses, presupuesto, tendencia mensual y reporte imprimible. */
@Component({
  selector: 'app-reportes',
  imports: [Deslizable, FormsModule, DetalleConteo],
  host: { style: '--modulo: var(--c-tesoreria)' },
  template: `
    <div class="pagina">
      <!-- ═════ Vista en pantalla (no se imprime) ═════ -->
      <div class="no-imprimir">
        <div class="pagina-encabezado">
          <div>
            <h1><span class="icono">bar_chart</span>Reportes financieros</h1>
            <p>{{ config.nombre() }} · {{ periodoTexto() }}{{ metodo() ? ' · Solo ' + nombreMetodo(metodo()) : '' }}</p>
          </div>
        </div>

        <div class="barra-filtros">
          <app-deslizable>
            <div class="chips" style="margin: 0" role="group" aria-label="Periodo">
              @for (a of atajos; track a.clave) {
                <button type="button" class="chip" [class.activo]="atajoActivo() === a.clave" [attr.aria-pressed]="atajoActivo() === a.clave" (click)="usarAtajo(a.clave)">
                  {{ a.etiqueta }}
                </button>
              }
            </div>
          </app-deslizable>
          <label class="fecha-filtro">
            <span>Desde</span>
            <input class="control" type="date" aria-label="Desde" [max]="hasta()" [ngModel]="desde()" (ngModelChange)="cambiarFecha('desde', $event)" />
          </label>
          <label class="fecha-filtro">
            <span>Hasta</span>
            <input class="control" type="date" aria-label="Hasta" [min]="desde()" [ngModel]="hasta()" (ngModelChange)="cambiarFecha('hasta', $event)" />
          </label>
        </div>
        <app-deslizable>
          <div class="chips" role="group" aria-label="Método de pago">
            <button type="button" class="chip" [class.activo]="!metodo()" [attr.aria-pressed]="!metodo()" (click)="metodo.set('')">Total</button>
            @for (m of metodos; track m.valor) {
              <button type="button" class="chip" [class.activo]="metodo() === m.valor" [attr.aria-pressed]="metodo() === m.valor" (click)="metodo.set(m.valor)">{{ m.etiqueta }}</button>
            }
          </div>
        </app-deslizable>

        @if (cargando()) {
          <div class="cargando"></div>
        } @else {
          <div class="estadisticas">
            <div class="estadistica"><div class="etiqueta">Ofrendas / diezmos / donaciones</div><div class="valor">{{ moneda(t().ingresos) }}</div></div>
            <div class="estadistica"><div class="etiqueta">Ventas</div><div class="valor">{{ moneda(t().ventas) }}</div></div>
            <div class="estadistica"><div class="etiqueta">Pagos y gastos</div><div class="valor">{{ moneda(t().egresos) }}</div></div>
            <div class="estadistica" [class.positivo]="t().balance >= 0" [class.negativo]="t().balance < 0">
              <div class="etiqueta">Balance</div>
              <div class="valor">{{ moneda(t().balance) }}</div>
            </div>
          </div>

          <!-- Siempre con el total, aunque arriba se filtre por un método -->
          <section class="tarjeta mb">
            <div class="tarjeta-titulo"><span class="icono">payments</span> Por método de pago</div>
            <div class="tabla-contenedor" style="box-shadow: none">
              <table class="tabla por-metodo">
                <thead>
                  <tr><th>Método</th><th class="num">Ofrendas / diezmos</th><th class="num">Ventas</th><th class="num">Pagos y gastos</th><th class="num">Balance</th></tr>
                </thead>
                <tbody>
                  @for (f of porMetodo(); track f.clave) {
                    <tr [class.elegido]="metodo() === f.clave" [class.fila-total]="f.clave === 'total'">
                      <td data-label="Método" class="principal">{{ f.etiqueta }}</td>
                      <td data-label="Ofrendas / diezmos" class="num">{{ moneda(f.ingresos) }} <span class="texto-2 pequeno">({{ f.nIngresos }})</span></td>
                      <td data-label="Ventas" class="num">{{ moneda(f.ventas) }} <span class="texto-2 pequeno">({{ f.nVentas }})</span></td>
                      <td data-label="Pagos y gastos" class="num">{{ moneda(f.egresos) }} <span class="texto-2 pequeno">({{ f.nEgresos }})</span></td>
                      <td data-label="Balance" class="num negrita" [class.rojo-texto]="f.balance < 0">{{ moneda(f.balance) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <p class="texto-2 pequeno" style="margin-bottom: 0">Entre paréntesis, cuántos registros hay.</p>
          </section>

          @if (porMes().length > 1) {
            <section class="tarjeta mb">
              <div class="tarjeta-titulo"><span class="icono">calendar_month</span> Balance mes a mes</div>
              <div class="tabla-contenedor" style="box-shadow: none">
                <table class="tabla">
                  <thead>
                    <tr><th>Mes</th><th class="num">Entradas</th><th class="num">Salidas</th><th class="num">Balance</th></tr>
                  </thead>
                  <tbody>
                    @for (f of porMes(); track f.mes) {
                      <tr>
                        <td data-label="Mes" class="principal">{{ f.mes }}</td>
                        <td data-label="Entradas" class="num">{{ moneda(f.entradas) }}</td>
                        <td data-label="Salidas" class="num">{{ moneda(f.salidas) }}</td>
                        <td data-label="Balance" class="num negrita" [class.rojo-texto]="f.balance < 0">{{ moneda(f.balance) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }

          <div class="rejilla">
            @for (b of bloques(); track b.titulo) {
              <section class="tarjeta">
                <div class="tarjeta-titulo"><span class="icono">{{ b.icono }}</span> {{ b.titulo }}</div>
                @if (!b.filas.length) {
                  <p class="texto-2">Sin datos en el periodo.</p>
                } @else {
                  <ul class="barras">
                    @for (f of b.filas; track f.clave) {
                      <li [title]="f.etiqueta + ': ' + moneda(f.monto) + (f.presupuesto ? ' de ' + moneda(f.presupuesto) + ' presupuestado' : '')">
                        <div class="fila-texto">
                          <span>{{ f.etiqueta }}</span>
                          <strong>{{ moneda(f.monto) }}</strong>
                        </div>
                        <div class="pista">
                          <div class="barra" [style.width.%]="ancho(f, b.maximo)"></div>
                          @if (f.presupuesto) {
                            <div class="meta" [style.left.%]="(f.presupuesto / b.maximo) * 100"></div>
                          }
                        </div>
                        @if (f.presupuesto) {
                          <div class="pequeno texto-2">
                            Presupuesto {{ moneda(f.presupuesto) }} ·
                            <span [class.rojo-texto]="b.tipo === 'egreso' && f.monto > f.presupuesto">{{ porcentaje(f) }}% ejecutado</span>
                          </div>
                        }
                      </li>
                    }
                  </ul>
                  <div class="fila-texto total"><span>Total</span><strong>{{ moneda(b.total) }}</strong></div>
                }
              </section>
            }
          </div>

          <section class="tarjeta mt seccion-detalle">
            <div class="detalle-cabecera">
              <div class="tarjeta-titulo">
                <span class="icono">savings</span> Detalle de ofrendas, diezmos e ingresos{{ origen() ? ' · ' + nombreOrigen(origen()) : '' }}{{ metodo() ? ' · ' + nombreMetodo(metodo()) : '' }}
              </div>
              <div class="acciones">
                <select class="control" aria-label="Origen" [ngModel]="origen()" (ngModelChange)="origen.set($event)">
                  <option value="">Todos los orígenes</option>
                  @for (o of opcionesOrigen(); track o.valor) {
                    <option [value]="o.valor">{{ o.etiqueta }}</option>
                  }
                </select>
                <button class="btn" type="button" (click)="imprimir()"><span class="icono">print</span> Imprimir</button>
                <button class="btn" type="button" (click)="exportar()"><span class="icono">download</span> CSV</button>
              </div>
            </div>
            @if (!ingresosDetalle().length) {
              <p class="texto-2">Sin ingresos en el periodo{{ origen() ? ' con ese origen' : '' }}{{ metodo() ? ' con ese método' : '' }}.</p>
            } @else {
              <app-detalle-conteo
                [ingresos]="ingresosDetalle()"
                [todos]="todosLosIngresos()"
                [tipos]="tipos()"
                [origenes]="origenes()"
                [celulas]="celulas()"
                [eventos]="eventos()"
                (cambio)="recargarIngresos()"
                (confirmado)="alConfirmar($event)"
                (imprimir)="imprimirConteo($event)"
              />
              <div class="fila-texto total"><span>Total ({{ ingresosDetalle().length }})</span><strong>{{ moneda(totalDetalle()) }}</strong></div>
            }
          </section>

          <section class="tarjeta mt">
            <div class="tarjeta-titulo"><span class="icono">list_alt</span> Detalle de pagos y gastos{{ metodo() ? ' · ' + nombreMetodo(metodo()) : '' }}</div>
            @if (!pagos().length) {
              <p class="texto-2">Sin pagos en el periodo{{ metodo() ? ' con ese método' : '' }}.</p>
            } @else {
              <div class="tabla-contenedor" style="box-shadow: none">
                <table class="tabla">
                  <thead>
                    <tr><th>Fecha</th><th>Concepto</th><th>Pagado a</th><th>Método</th><th class="num">Monto</th></tr>
                  </thead>
                  <tbody>
                    @for (p of pagos(); track p.id) {
                      <tr>
                        <td data-label="Fecha">{{ fechaCorta(p['fecha']) }}</td>
                        <td data-label="Concepto" class="principal">{{ p['concepto'] }}</td>
                        <td data-label="Pagado a">{{ p['beneficiario'] || '—' }}</td>
                        <td data-label="Método"><span class="insignia gris">{{ nombreMetodo(metodoDe(p)) }}</span></td>
                        <td data-label="Monto" class="num">{{ moneda(p['monto']) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <div class="fila-texto total"><span>Total ({{ pagos().length }})</span><strong>{{ moneda(t().egresos) }}</strong></div>
            }
          </section>
          @if (hayPresupuesto()) {
            <p class="texto-2 pequeno mt">La línea vertical en cada barra marca el monto presupuestado para los meses del periodo.</p>
          }
        }
      </div>

      <!-- ═════ Reporte imprimible: solo lo esencial ═════ -->
      @if (!cargando()) {
        <article class="reporte solo-impresion">
          <header class="rep-cabecera">
            @if (config.logo()) {
              <img [src]="config.logo()" alt="" />
            }
            <div>
              <div class="rep-iglesia">{{ config.nombre() }}</div>
              <h1>{{ origen() || conteo() ? 'Reporte de ofrendas, diezmos e ingresos' : 'Reporte financiero' }}</h1>
              @if (conteo(); as c) {
                <div>Fecha: <strong>{{ fechaLarga(c.fecha) }}</strong></div>
                <div>Origen: <strong>{{ c.nombre }}</strong></div>
              } @else {
                <div>Periodo: <strong>{{ periodoTexto() }}</strong>{{ metodo() ? ' · Solo pagos con ' + nombreMetodo(metodo()) : '' }}</div>
              }
              @if (origen() && !conteo()) {
                <div>Origen: <strong>{{ nombreOrigen(origen()) }}</strong></div>
              }
              <div class="rep-gris">Generado el {{ fechaLarga(hoy()) }}{{ auth.usuario()?.nombre ? ' por ' + auth.usuario()?.nombre : '' }}</div>
            </div>
          </header>

          @if (origen() || conteo()) {
            <h2>Resumen</h2>
            <table class="rep-tabla rep-resumen">
              <tbody>
                @for (f of impresoPorMetodo(); track f.clave) {
                  <tr><td>{{ f.etiqueta }}</td><td class="num">{{ moneda(f.monto) }}</td></tr>
                }
                <tr class="rep-total"><td>Total recibido ({{ impresos().length }} registros)</td><td class="num">{{ moneda(totalImpreso()) }}</td></tr>
              </tbody>
            </table>

            @if (impresoPorTipo().length) {
              <h2>Por tipo</h2>
              <table class="rep-tabla rep-resumen">
                <tbody>
                  @for (f of impresoPorTipo(); track f.clave) {
                    <tr><td>{{ f.etiqueta }}</td><td class="num">{{ moneda(f.monto) }}</td></tr>
                  }
                </tbody>
              </table>
            }

            <h2>Detalle del conteo</h2>
            @if (!impresos().length) {
              <p class="rep-gris">Sin ingresos de este origen en el periodo.</p>
            } @else {
              <table class="rep-tabla">
                <thead>
                  <tr><th>Fecha</th><th>N.º</th><th>Tipo</th><th>Origen</th><th>Método</th><th>Contó</th><th>Testigo</th><th class="num">Monto</th></tr>
                </thead>
                <tbody>
                  @for (r of impresos(); track r.id) {
                    <tr>
                      <td>{{ fechaCorta(r['fecha']) }}</td>
                      <td>{{ r['numeroRecibo'] ?? '—' }}</td>
                      <td>{{ tipoDe(r) }}</td>
                      <td>{{ origenDe(r) }}</td>
                      <td>{{ nombreMetodo(metodoDe(r)) }}</td>
                      <td>{{ r['contador'] || '—' }}</td>
                      <td>{{ r['testigo'] || '—' }}</td>
                      <td class="num">{{ moneda(r['monto']) }}</td>
                    </tr>
                  }
                  <tr class="rep-total"><td colspan="7">Total</td><td class="num">{{ moneda(totalImpreso()) }}</td></tr>
                </tbody>
              </table>
            }
          } @else {
          <h2>Resumen</h2>
          <table class="rep-tabla rep-resumen">
            <tbody>
              <tr><td>Ofrendas, diezmos y donaciones ({{ ingresos().length }})</td><td class="num">{{ moneda(t().ingresos) }}</td></tr>
              <tr><td>Ventas ({{ ventas().length }})</td><td class="num">{{ moneda(t().ventas) }}</td></tr>
              <tr class="rep-sub"><td>Total de entradas</td><td class="num">{{ moneda(t().ingresos + t().ventas) }}</td></tr>
              <tr><td>Pagos y gastos ({{ pagos().length }})</td><td class="num">{{ moneda(t().egresos) }}</td></tr>
              <tr class="rep-total"><td>Balance del periodo</td><td class="num">{{ moneda(t().balance) }}</td></tr>
            </tbody>
          </table>

          @if (!metodo()) {
            <h2>Por método de pago</h2>
            <table class="rep-tabla">
              <thead>
                <tr><th>Método</th><th class="num">Ofrendas / diezmos</th><th class="num">Ventas</th><th class="num">Pagos y gastos</th><th class="num">Balance</th></tr>
              </thead>
              <tbody>
                @for (f of porMetodo(); track f.clave) {
                  <tr [class.rep-total]="f.clave === 'total'">
                    <td>{{ f.etiqueta }}</td>
                    <td class="num">{{ moneda(f.ingresos) }}</td>
                    <td class="num">{{ moneda(f.ventas) }}</td>
                    <td class="num">{{ moneda(f.egresos) }}</td>
                    <td class="num">{{ moneda(f.balance) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          }

          <h2>Ofrendas, diezmos e ingresos — conteo</h2>
          @if (!ingresos().length) {
            <p class="rep-gris">Sin ingresos en el periodo.</p>
          } @else {
            <table class="rep-tabla">
              <thead>
                <tr><th>Fecha</th><th>N.º</th><th>Tipo</th><th>Origen</th><th>Método</th><th>Contó</th><th>Testigo</th><th class="num">Monto</th></tr>
              </thead>
              <tbody>
                @for (r of ingresos(); track r.id) {
                  <tr>
                    <td>{{ fechaCorta(r['fecha']) }}</td>
                    <td>{{ r['numeroRecibo'] ?? '—' }}</td>
                    <td>{{ tipoDe(r) }}</td>
                    <td>{{ origenDe(r) }}</td>
                    <td>{{ nombreMetodo(metodoDe(r)) }}</td>
                    <td>{{ r['contador'] || '—' }}</td>
                    <td>{{ r['testigo'] || '—' }}</td>
                    <td class="num">{{ moneda(r['monto']) }}</td>
                  </tr>
                }
                <tr class="rep-total"><td colspan="7">Total</td><td class="num">{{ moneda(t().ingresos) }}</td></tr>
              </tbody>
            </table>
            @if (porTipo().length > 1) {
              <p class="rep-gris">
                Por tipo:
                @for (f of porTipo(); track f.clave; let ultimo = $last) {
                  {{ f.etiqueta }} {{ moneda(f.monto) }}{{ ultimo ? '' : ' · ' }}
                }
              </p>
            }
          }

          <h2>Pagos y gastos</h2>
          @if (!pagos().length) {
            <p class="rep-gris">Sin pagos en el periodo.</p>
          } @else {
            <table class="rep-tabla">
              <thead>
                <tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Pagado a</th><th>Método</th><th class="num">Monto</th></tr>
              </thead>
              <tbody>
                @for (p of pagos(); track p.id) {
                  <tr>
                    <td>{{ fechaCorta(p['fecha']) }}</td>
                    <td>{{ p['concepto'] }}</td>
                    <td>{{ categoria(p['categoria']) }}</td>
                    <td>{{ p['beneficiario'] || '—' }}</td>
                    <td>{{ nombreMetodo(metodoDe(p)) }}</td>
                    <td class="num">{{ moneda(p['monto']) }}</td>
                  </tr>
                }
                <tr class="rep-total"><td colspan="5">Total</td><td class="num">{{ moneda(t().egresos) }}</td></tr>
              </tbody>
            </table>
          }

          <h2>Ventas</h2>
          @if (!ventas().length) {
            <p class="rep-gris">Sin ventas en el periodo.</p>
          } @else {
            <table class="rep-tabla rep-resumen">
              <tbody>
                @for (f of ventasPorMetodo(); track f.clave) {
                  <tr><td>{{ f.etiqueta }}</td><td class="num">{{ moneda(f.monto) }}</td></tr>
                }
                <tr class="rep-total"><td>Total ({{ ventas().length }} ventas)</td><td class="num">{{ moneda(t().ventas) }}</td></tr>
              </tbody>
            </table>
          }

          @if (porMes().length > 1) {
            <h2>Balance mes a mes</h2>
            <table class="rep-tabla">
              <thead>
                <tr><th>Mes</th><th class="num">Entradas</th><th class="num">Salidas</th><th class="num">Balance</th></tr>
              </thead>
              <tbody>
                @for (f of porMes(); track f.mes) {
                  <tr>
                    <td>{{ f.mes }}</td>
                    <td class="num">{{ moneda(f.entradas) }}</td>
                    <td class="num">{{ moneda(f.salidas) }}</td>
                    <td class="num">{{ moneda(f.balance) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          }

          }

          @if (impresos().length) {
            <p class="rep-gris">Conteo verificado: {{ verificadosImpresos() }} de {{ impresos().length }} registros.</p>
          }

          <footer class="rep-firmas">
            <div>Tesorero(a)</div>
            <div>Revisado por</div>
          </footer>
        </article>
      }
    </div>
  `,
  styles: `
    .detalle-cabecera {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
      .tarjeta-titulo {
        margin: 0;
      }
      select {
        width: auto;
        min-width: 190px;
      }
      @media (max-width: 599px) {
        .acciones {
          display: grid;
          grid-template-columns: 1fr 1fr;
          width: 100%;
        }
        select {
          grid-column: 1 / -1;
          width: 100%;
          min-width: 0;
        }
        .btn {
          justify-content: center;
        }
      }
    }
    .fecha-filtro {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--texto-2);
      input {
        width: auto;
      }
      @media (max-width: 599px) {
        flex-direction: column;
        align-items: stretch;
        gap: 4px;
        input {
          width: 100%;
          min-width: 0;
        }
      }
    }
    .barras {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 12px;
    }
    .fila-texto {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 0.9rem;
      margin-bottom: 4px;
      strong {
        font-variant-numeric: tabular-nums;
      }
      &.total {
        border-top: 1px solid var(--borde);
        margin-top: 12px;
        padding-top: 10px;
      }
    }
    .pista {
      position: relative;
      height: 10px;
      border-radius: 4px;
      background: var(--superficie-2);
    }
    .barra {
      height: 100%;
      border-radius: 0 4px 4px 0;
      background: var(--primario);
      min-width: 2px;
    }
    .meta {
      position: absolute;
      top: -3px;
      bottom: -3px;
      width: 2px;
      background: var(--texto);
    }
    .por-metodo {
      .elegido td {
        background: color-mix(in srgb, var(--modulo) 8%, transparent);
      }
      .fila-total td {
        font-weight: 700;
      }
    }

    /* ───── Reporte impreso: documento sobrio en blanco y negro ───── */
    .reporte {
      counter-reset: seccion;
      color: #000;
      font-size: 11px;
      line-height: 1.35;
      h1 {
        font-size: 20px;
        margin: 2px 0 4px;
        font-family: var(--fuente-titulo);
      }
      h2 {
        font-size: 13px;
        margin: 16px 0 6px;
        padding-bottom: 3px;
        border-bottom: 1.5px solid #000;
        font-family: var(--fuente-titulo);
        break-after: avoid;
        &::before {
          counter-increment: seccion;
          content: counter(seccion) '. ';
        }
      }
      p {
        margin: 6px 0 0;
      }
    }
    .rep-cabecera {
      display: flex;
      align-items: center;
      gap: 14px;
      padding-bottom: 10px;
      border-bottom: 2px solid #000;
      img {
        width: 56px;
        height: 56px;
        object-fit: contain;
      }
    }
    .rep-iglesia {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .rep-gris {
      color: #444;
    }
    .rep-tabla {
      width: 100%;
      border-collapse: collapse;
      th,
      td {
        border: 1px solid #999;
        padding: 3px 6px;
        text-align: left;
        vertical-align: top;
      }
      th {
        background: #eee;
        font-weight: 700;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .num {
        text-align: right;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      tr {
        break-inside: avoid;
      }
      .rep-sub td {
        font-weight: 600;
      }
      .rep-total td {
        font-weight: 700;
        background: #f2f2f2;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
    }
    .rep-resumen {
      max-width: 420px;
    }
    .rep-firmas {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 48px;
      margin-top: 56px;
      break-inside: avoid;
      div {
        border-top: 1px solid #000;
        padding-top: 4px;
        text-align: center;
      }
    }
  `,
})
export class Reportes {
  private app = inject(ApplicationRef);
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);

  readonly auth = inject(AuthService);
  readonly config = inject(ConfigService);
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;
  readonly fechaLarga = fechaLarga;
  readonly hoy = hoy;
  readonly metodoDe = metodoDe;
  readonly metodos = METODO_PAGO;
  readonly atajos: { clave: Atajo; etiqueta: string }[] = [
    { clave: 'mes', etiqueta: 'Este mes' },
    { clave: 'mesAnterior', etiqueta: 'Mes anterior' },
    { clave: 'anio', etiqueta: 'Este año' },
    { clave: 'anioAnterior', etiqueta: 'Año anterior' },
  ];

  /** Rango elegido en el calendario (por defecto, el mes actual). */
  readonly desde = signal(primerDiaMes());
  readonly hasta = signal(ultimoDiaMes());
  /** Método de pago elegido ('' = total, todos los métodos). */
  readonly metodo = signal('');
  /** Origen elegido en el detalle de ingresos ('' = todos). También define qué se imprime. */
  readonly origen = signal('');
  readonly cargando = signal(true);
  /** Orígenes de ingreso personalizados (pestaña "Orígenes"). */
  readonly origenes = signal<Registro[]>([]);
  /** Tipos de ingreso personalizados (pestaña "Tipos"). */
  readonly tipos = signal<Registro[]>([]);
  /** Cultos y eventos: dan nombre a cada tarjeta del conteo. */
  readonly eventos = signal<Registro[]>([]);
  private readonly datos = signal({
    ingresos: [] as Registro[],
    egresos: [] as Registro[],
    ventas: [] as Registro[],
    presupuestos: [] as Registro[],
    celulas: [] as Registro[],
  });

  readonly atajoActivo = computed(() => this.atajos.find((a) => {
    const r = rangoDe(a.clave);
    return r.desde === this.desde() && r.hasta === this.hasta();
  })?.clave ?? null);

  /** Meses (año y mes) que toca el rango. */
  private readonly mesesDelRango = computed(() => {
    const d = deISO(this.desde());
    const h = deISO(this.hasta());
    const lista: { anio: number; mes: number }[] = [];
    for (let f = new Date(d.getFullYear(), d.getMonth(), 1); f <= h && lista.length < 120; f = new Date(f.getFullYear(), f.getMonth() + 1, 1)) {
      lista.push({ anio: f.getFullYear(), mes: f.getMonth() + 1 });
    }
    return lista;
  });

  /** Datos del periodo con el método de pago elegido. */
  private readonly periodo = computed(() => {
    const d = this.datos();
    const m = this.metodo();
    const filtrar = (l: Registro[]) => (m ? l.filter((r) => metodoDe(r) === m) : l);
    return { ingresos: filtrar(d.ingresos), egresos: filtrar(d.egresos), ventas: filtrar(d.ventas) };
  });

  readonly ingresos = computed(() => [...this.periodo().ingresos].sort(porFecha));
  readonly pagos = computed(() => [...this.periodo().egresos].sort(porFecha));
  readonly ventas = computed(() => this.periodo().ventas);

  /** Monto y número de registros por método, más el total del periodo (no depende del método elegido). */
  readonly porMetodo = computed(() => {
    const p = this.datos();
    const fila = (clave: string, etiqueta: string, es: (r: Registro) => boolean) => {
      const [i, v, e] = [p.ingresos.filter(es), p.ventas.filter(es), p.egresos.filter(es)];
      const [ingresos, ventas, egresos] = [sumar(i, 'monto'), sumar(v, 'total'), sumar(e, 'monto')];
      return { clave, etiqueta, ingresos, ventas, egresos, balance: ingresos + ventas - egresos, nIngresos: i.length, nVentas: v.length, nEgresos: e.length };
    };
    const conocidos = METODO_PAGO.map((m) => m.valor);
    const otros = fila('sin', 'Sin especificar', (r) => !conocidos.includes(metodoDe(r)));
    return [
      ...METODO_PAGO.map((m) => fila(m.valor, m.etiqueta, (r) => metodoDe(r) === m.valor)),
      ...(otros.nIngresos + otros.nVentas + otros.nEgresos ? [otros] : []),
      fila('total', 'Total', () => true),
    ];
  });

  /** "Diciembre 2026", "Año 2026" o "Del 05/12/2026 al 20/12/2026". */
  readonly periodoTexto = computed(() => {
    const [d, h] = [this.desde(), this.hasta()];
    const fd = deISO(d);
    if (d === h) return fechaCorta(d);
    if (d === primerDiaMes(fd) && h === ultimoDiaMes(fd)) return `${MESES[fd.getMonth()]} ${fd.getFullYear()}`;
    if (d === `${fd.getFullYear()}-01-01` && h === `${fd.getFullYear()}-12-31`) return `Año ${fd.getFullYear()}`;
    return `Del ${fechaCorta(d)} al ${fechaCorta(h)}`;
  });

  readonly t = computed(() => {
    const p = this.periodo();
    const ingresos = sumar(p.ingresos, 'monto');
    const ventas = sumar(p.ventas, 'total');
    const egresos = sumar(p.egresos, 'monto');
    return { ingresos, ventas, egresos, balance: ingresos + ventas - egresos };
  });

  /** Monto presupuestado por categoría para los meses del periodo (el anual se reparte entre 12). */
  private readonly presupuestoPorCategoria = computed(() => {
    const r = new Map<string, number>();
    // El presupuesto es por el total: no se compara con lo movido por un solo método.
    if (this.metodo()) return r;
    const meses = this.mesesDelRango();
    for (const p of this.datos().presupuestos) {
      const anio = Number(p['anio']);
      const pm = Number(p['mes']) || 0;
      const planificado = Number(p['montoPlanificado']) || 0;
      let monto = 0;
      for (const m of meses) {
        if (m.anio !== anio) continue;
        if (pm === m.mes) monto += planificado;
        else if (pm === 0) monto += planificado / 12;
      }
      if (monto) r.set(p['categoria'], (r.get(p['categoria']) ?? 0) + monto);
    }
    return r;
  });
  readonly hayPresupuesto = computed(() => this.presupuestoPorCategoria().size > 0);

  readonly porTipo = computed(() => this.agruparPorTipo(this.periodo().ingresos));

  /** Orígenes para elegir: los fijos y los creados en la pestaña "Orígenes". */
  readonly opcionesOrigen = computed(() => [
    ...ORIGEN_INGRESO.map((o) => ({ valor: o.valor, etiqueta: o.valor === 'otro' ? 'Otro' : o.etiqueta })),
    ...this.origenes().map((o) => ({ valor: o.id, etiqueta: String(o['nombre'] ?? o.id) })),
  ]);
  /** Ingresos del detalle (y del reporte impreso) con el origen elegido. */
  readonly ingresosDetalle = computed(() => {
    const o = this.origen();
    return o ? this.ingresos().filter((r) => String(r['origen'] || 'culto') === o) : this.ingresos();
  });
  /** Sin filtros de método ni origen: el conteo siempre se confirma completo. */
  readonly todosLosIngresos = computed(() => this.datos().ingresos);
  readonly celulas = computed(() => this.datos().celulas);
  /** Tarjeta que se está imprimiendo sola (al confirmar su conteo); null = se imprime lo filtrado. */
  readonly conteo = signal<ConteoImpreso | null>(null);
  /** Ingresos del reporte impreso: los de la tarjeta (sin filtros) o los del detalle en pantalla. */
  readonly impresos = computed(() => {
    const c = this.conteo();
    return c ? this.ingresosDe(c) : this.ingresosDetalle();
  });
  readonly totalImpreso = computed(() => sumar(this.impresos(), 'monto'));
  readonly impresoPorMetodo = computed(() => agrupar(this.impresos(), 'metodo', 'monto', (v) => this.nombreMetodo(v)));
  readonly impresoPorTipo = computed(() => this.agruparPorTipo(this.impresos()));
  readonly verificadosImpresos = computed(() => this.impresos().filter((r) => r['verificado']).length);
  readonly totalDetalle = computed(() => sumar(this.ingresosDetalle(), 'monto'));
  readonly detallePorMetodo = computed(() => agrupar(this.ingresosDetalle(), 'metodo', 'monto', (v) => this.nombreMetodo(v)));

  readonly ventasPorMetodo = computed(() => agrupar(this.ventas(), 'metodoPago', 'total', (v) => this.nombreMetodo(v)));

  readonly bloques = computed(() => {
    const p = this.periodo();
    const pres = this.presupuestoPorCategoria();
    const celulas = this.datos().celulas;
    const conPresupuesto = (filas: Fila[]) => filas.map((f) => ({ ...f, presupuesto: pres.get(f.clave) }));
    const ingresosCelula = p.ingresos.filter((r) => r['origen'] === 'celula');
    const definiciones = [
      // Los tipos escritos a mano ("Otro") se agrupan por lo escrito; el resto por su clave (para comparar con el presupuesto).
      { titulo: 'Ingresos por tipo', icono: 'savings', tipo: 'ingreso', filas: conPresupuesto(this.porTipo()) },
      {
        titulo: 'Ingresos por origen',
        icono: 'call_split',
        tipo: 'ingreso',
        // Agrupa por el texto visible: los orígenes escritos a mano y los personalizados aparecen con su nombre.
        filas: agrupar(
          p.ingresos.map((r) => ({ ...r, origenTexto: textoOrigen(r, this.origenes()) })),
          'origenTexto',
          'monto',
          (v) => v,
        ),
      },
      {
        titulo: 'Ingresos por iglesia en el hogar',
        icono: 'diversity_3',
        tipo: 'ingreso',
        filas: agrupar(ingresosCelula, 'celulaId', 'monto', (id) => celulas.find((c) => c.id === id)?.['nombre'] ?? 'Sin iglesia en el hogar'),
      },
      { titulo: 'Pagos por categoría', icono: 'payments', tipo: 'egreso', filas: conPresupuesto(agrupar(p.egresos, 'categoria', 'monto', etiquetaDe(CATEGORIA_EGRESO))) },
      {
        titulo: 'Ventas por método de pago',
        icono: 'point_of_sale',
        tipo: 'ingreso',
        filas: agrupar(p.ventas, 'metodoPago', 'total', (v) => (v === 'qr' ? 'QR' : 'Efectivo')).map((f) => ({ ...f, presupuesto: undefined as number | undefined })),
      },
    ];
    return definiciones.map((b) => ({
      ...b,
      total: b.filas.reduce((s, f) => s + f.monto, 0),
      maximo: Math.max(1, ...b.filas.map((f) => Math.max(f.monto, f.presupuesto ?? 0))),
    }));
  });

  /** Balance de cada mes del rango (se muestra si el rango abarca más de un mes). */
  readonly porMes = computed(() => {
    const d = this.periodo();
    return this.mesesDelRango().map(({ anio, mes }) => {
      const clave = `${anio}-${String(mes).padStart(2, '0')}`;
      const enMes = (l: Registro[]) => l.filter((r) => String(r['fecha']).slice(0, 7) === clave);
      const entradas = sumar(enMes(d.ingresos), 'monto') + sumar(enMes(d.ventas), 'total');
      const salidas = sumar(enMes(d.egresos), 'monto');
      return { mes: `${MESES[mes - 1]} ${anio}`, entradas, salidas, balance: entradas - salidas };
    });
  });

  constructor() {
    this.cargar();
  }

  usarAtajo(a: Atajo) {
    const r = rangoDe(a);
    this.desde.set(r.desde);
    this.hasta.set(r.hasta);
    this.cargar();
  }

  cambiarFecha(cual: 'desde' | 'hasta', valor: string) {
    if (!valor) return; // fecha borrada a medias en el calendario
    (cual === 'desde' ? this.desde : this.hasta).set(valor);
    // Si quedan al revés, se intercambian.
    if (this.desde() > this.hasta()) {
      const [d, h] = [this.hasta(), this.desde()];
      this.desde.set(d);
      this.hasta.set(h);
    }
    this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    const rango = { desde: this.desde(), hasta: this.hasta() };
    const anios = new Set(this.mesesDelRango().map((m) => m.anio));
    try {
      const [ingresos, egresos, ventas, presupuestos, celulas] = await Promise.all([
        this.api.listar('ingresos', rango),
        this.api.listar('egresos', rango),
        this.api.listar('ventas', rango),
        this.api.listar('presupuestos'),
        this.api.listar('celulas', {}, true),
      ]);
      this.origenes.set(await this.api.listar('origenes-ingreso', {}, true).catch(() => []));
      this.tipos.set(await this.api.listar('tipos-ingreso', {}, true).catch(() => []));
      this.eventos.set(await this.api.listar('eventos', {}, true).catch(() => []));
      this.datos.set({ ingresos, egresos, ventas, presupuestos: presupuestos.filter((p) => anios.has(Number(p['anio']))), celulas });
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Tras confirmar, editar o anular: actualiza los ingresos sin recargar toda la pantalla. */
  async recargarIngresos() {
    const [desde, hasta] = [this.desde(), this.hasta()];
    try {
      const ingresos = await this.api.listar('ingresos', { desde, hasta });
      if (desde === this.desde() && hasta === this.hasta()) this.datos.update((d) => ({ ...d, ingresos }));
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  /** Los tipos escritos a mano ("Otro") se agrupan por lo escrito; el resto por su clave (para comparar con el presupuesto). */
  private agruparPorTipo(lista: Registro[]) {
    return agrupar(
      lista.map((r) => ({ ...r, tipoClave: r['tipo'] === 'otro' ? `otro:${r['tipoDetalle'] || 'Otro'}` : r['tipo'] })),
      'tipoClave',
      'monto',
      (v) => (v.startsWith('otro:') ? v.slice(5) : textoTipo({ id: '', tipo: v }, this.tipos())),
    );
  }

  nombreOrigen(v: string) {
    return this.opcionesOrigen().find((o) => o.valor === v)?.etiqueta ?? legible(v);
  }

  nombreMetodo(m: string) {
    return METODO_PAGO.find((o) => o.valor === m)?.etiqueta ?? 'Sin especificar';
  }

  tipoDe(r: Registro) {
    return textoTipo(r, this.tipos());
  }

  /** Origen visible; si es una iglesia en el hogar, con su nombre. */
  origenDe(r: Registro) {
    const o = textoOrigen(r, this.origenes());
    const celula = r['origen'] === 'celula' ? this.datos().celulas.find((c) => c.id === r['celulaId'])?.['nombre'] : '';
    return celula ? `${o} · ${celula}` : o;
  }

  categoria(v: string) {
    return etiquetaDe(CATEGORIA_EGRESO)(v);
  }

  ancho(f: Fila, maximo: number) {
    return (f.monto / maximo) * 100;
  }

  porcentaje(f: Fila) {
    return f.presupuesto ? Math.round((f.monto / f.presupuesto) * 100) : 0;
  }

  /** Imprime el reporte (no la pantalla). El título sugiere el nombre del PDF. */
  imprimir() {
    this.conteo.set(null);
    this.lanzarImpresion(this.origen()
      ? `Ingresos ${this.nombreOrigen(this.origen())} - ${this.periodoTexto()}`
      : `Reporte financiero - ${this.periodoTexto()}`);
  }

  /** Conteo confirmado: trae los datos ya verificados e imprime solo esa tarjeta. */
  async alConfirmar(c: ConteoImpreso) {
    await this.recargarIngresos();
    const lista = this.ingresosDe(c);
    // Si no se pudieron actualizar los datos no se imprime un reporte sin verificar (queda el botón de la tarjeta).
    if (lista.length === c.ids.length && lista.every((r) => r['verificado'])) this.imprimirConteo(c);
  }

  imprimirConteo(c: ConteoImpreso) {
    this.conteo.set(c);
    this.lanzarImpresion(`Conteo ${c.nombre} - ${fechaCorta(c.fecha)}`);
  }

  private ingresosDe(c: ConteoImpreso) {
    return this.todosLosIngresos().filter((r) => c.ids.includes(r.id));
  }

  private lanzarImpresion(nombre: string) {
    const titulo = document.title;
    // En algunos teléfonos print() no espera: se restaura cuando el navegador avisa que terminó.
    window.addEventListener('afterprint', () => {
      document.title = titulo;
      this.conteo.set(null);
    }, { once: true });
    document.title = nombre;
    this.app.tick(); // el reporte debe estar dibujado antes de imprimir
    window.print();
  }

  exportar() {
    if (this.origen()) return this.exportarOrigen();
    const filas: (string | number)[][] = [
      [`Reporte financiero — ${this.periodoTexto()}${this.metodo() ? ` — Solo ${this.nombreMetodo(this.metodo())}` : ''}`],
      [],
      ['Concepto', 'Monto'],
      ['Ofrendas / diezmos / donaciones', this.t().ingresos],
      ['Ventas', this.t().ventas],
      ['Pagos y gastos', this.t().egresos],
      ['Balance', this.t().balance],
      [],
      ['Método', 'Ofrendas / diezmos', 'Ventas', 'Pagos y gastos', 'Balance'],
      ...this.porMetodo().map((f) => [f.etiqueta, f.ingresos, f.ventas, f.egresos, f.balance]),
    ];
    for (const b of this.bloques()) {
      filas.push([], [b.titulo, 'Monto', 'Presupuesto']);
      for (const f of b.filas) filas.push([f.etiqueta, f.monto, f.presupuesto ?? '']);
    }
    filas.push([], ['Detalle de ofrendas, diezmos e ingresos'], ['Fecha', 'N.º recibo', 'Tipo', 'Origen', 'Método', 'Contó', 'Testigo', 'Monto']);
    for (const r of this.ingresos()) {
      filas.push([r['fecha'], r['numeroRecibo'] ?? '', this.tipoDe(r), this.origenDe(r), this.nombreMetodo(metodoDe(r)), r['contador'] ?? '', r['testigo'] ?? '', r['monto']]);
    }
    filas.push([], ['Detalle de pagos y gastos'], ['Fecha', 'Concepto', 'Pagado a', 'Método', 'Monto']);
    for (const p of this.pagos()) filas.push([p['fecha'], p['concepto'], p['beneficiario'] ?? '', this.nombreMetodo(metodoDe(p)), p['monto']]);
    descargarCSV(`reporte_${this.periodoTexto().replace(/[\s/]+/g, '_')}.csv`, filas);
  }

  /** CSV solo con los ingresos del origen elegido. */
  private exportarOrigen() {
    const nombre = this.nombreOrigen(this.origen());
    const filas: (string | number)[][] = [
      [`Ofrendas, diezmos e ingresos — ${nombre} — ${this.periodoTexto()}${this.metodo() ? ` — Solo ${this.nombreMetodo(this.metodo())}` : ''}`],
      [],
      ['Método', 'Monto'],
      ...this.detallePorMetodo().map((f) => [f.etiqueta, f.monto]),
      ['Total', this.totalDetalle()],
      [],
      ['Fecha', 'N.º recibo', 'Tipo', 'Origen', 'Método', 'Contó', 'Testigo', 'Monto'],
      ...this.ingresosDetalle().map((r) => [r['fecha'], r['numeroRecibo'] ?? '', this.tipoDe(r), this.origenDe(r), this.nombreMetodo(metodoDe(r)), r['contador'] ?? '', r['testigo'] ?? '', r['monto']]),
    ];
    descargarCSV(`ingresos_${nombre}_${this.periodoTexto()}`.replace(/[\s/]+/g, '_') + '.csv', filas);
  }
}
