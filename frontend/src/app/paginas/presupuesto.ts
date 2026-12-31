import { Component, computed, inject, signal } from '@angular/core';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { legible, MESES, moneda } from '../core/utilidades';
import { CATEGORIA_EGRESO, PRESUPUESTOS } from '../modulos.config';
import { CrudPagina } from '../shared/crud-pagina';
import { mesActual, type ResumenFinanzas } from '../shared/resumen-finanzas';

/**
 * Presupuesto conectado con las finanzas: cada partida indica si el dinero SALE DE LOS FONDOS actuales
 * (se aparta del saldo) o si es SOLO PRESUPUESTO (una meta). Muestra cuánto queda disponible.
 */
@Component({
  selector: 'app-presupuesto',
  imports: [CrudPagina],
  host: { style: '--modulo: var(--c-tesoreria)' },
  template: `
    <div class="pagina" style="padding-bottom: 0">
      <div class="estadisticas">
        <div class="estadistica">
          <div class="etiqueta">Saldo actual</div>
          <div class="valor">{{ moneda(resumen()?.saldo ?? 0) }}</div>
        </div>
        <div class="estadistica">
          <div class="etiqueta">Apartado en presupuestos</div>
          <div class="valor">{{ moneda(resumen()?.reservado ?? 0) }}</div>
        </div>
        <div class="estadistica" [class.negativo]="(resumen()?.disponible ?? 0) < 0">
          <div class="etiqueta">Disponible para gastar</div>
          <div class="valor">{{ moneda(resumen()?.disponible ?? 0) }}</div>
        </div>
      </div>
      <p class="texto-2 pequeno" style="margin-top: -4px">
        Saldo = todas las ofrendas, diezmos, ingresos y ventas menos todos los pagos. Las partidas “De los fondos actuales” apartan dinero del saldo;
        las de “Solo presupuesto” son metas y no lo tocan. Al registrar un pago, elige “Sale del presupuesto” para descontarlo de la partida.
      </p>

      @if (partidas().length) {
        <section class="tarjeta mb">
          <div class="tarjeta-titulo">
            <span class="icono">donut_large</span> Ejecución de partidas de gasto
            <button class="btn btn-texto" type="button" style="margin-left: auto" (click)="cargar()"><span class="icono">refresh</span> Actualizar</button>
          </div>
          <div class="tabla-contenedor">
            <table class="tabla">
              <thead>
                <tr>
                  <th>Partida</th>
                  <th>Periodo</th>
                  <th>Origen del dinero</th>
                  <th class="num">Planificado</th>
                  <th class="num">Gastado</th>
                  <th class="num">Queda</th>
                  <th>Avance</th>
                </tr>
              </thead>
              <tbody>
                @for (p of partidas(); track p.id) {
                  <tr>
                    <td class="principal" data-label="Partida">{{ p.nombre }}</td>
                    <td data-label="Periodo">{{ p.periodo }}</td>
                    <td data-label="Origen del dinero">
                      <span class="insignia" [class]="p.fondos ? 'azul' : 'gris'">{{ p.fondos ? 'De los fondos' : 'Solo presupuesto' }}</span>
                    </td>
                    <td class="num" data-label="Planificado">{{ moneda(p.planificado) }}</td>
                    <td class="num" data-label="Gastado">{{ moneda(p.gastado) }}</td>
                    <td class="num negrita" data-label="Queda" [class.rojo-texto]="p.queda < 0">{{ moneda(p.queda) }}</td>
                    <td data-label="Avance">
                      <div class="barra" [attr.aria-label]="p.avance + '% gastado'">
                        <div [style.width.%]="p.avance > 100 ? 100 : p.avance" [class.excedido]="p.avance > 100"></div>
                      </div>
                      <span class="pequeno texto-2">{{ p.avance }} %</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>

    <app-crud-pagina [config]="config" />
  `,
  styles: `
    .barra {
      height: 8px;
      border-radius: 4px;
      background: var(--superficie-2);
      border: 1px solid var(--borde);
      overflow: hidden;
      min-width: 80px;
      div {
        height: 100%;
        background: var(--grafico-1);
        &.excedido {
          background: var(--peligro);
        }
      }
    }
  `,
})
export class Presupuesto {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly moneda = moneda;
  readonly config = PRESUPUESTOS;

  readonly resumen = signal<ResumenFinanzas | null>(null);
  readonly presupuestos = signal<Registro[]>([]);

  readonly partidas = computed(() => {
    const ejecutado = this.resumen()?.ejecutado ?? {};
    return this.presupuestos()
      .filter((p) => p['tipo'] !== 'ingreso' && !p['cerrado'])
      .map((p) => {
        const planificado = Number(p['montoPlanificado']) || 0;
        const gastado = ejecutado[p.id] ?? 0;
        const categoria = CATEGORIA_EGRESO.find((o) => o.valor === p['categoria'])?.etiqueta ?? legible(p['categoria']);
        return {
          id: p.id,
          nombre: String(p['concepto'] || categoria),
          periodo: Number(p['mes']) ? `${MESES[Number(p['mes']) - 1]} ${p['anio']}` : `Año ${p['anio']}`,
          fondos: p['fuente'] === 'fondos',
          planificado,
          gastado,
          queda: planificado - gastado,
          avance: planificado > 0 ? Math.round((gastado / planificado) * 100) : 0,
        };
      })
      .sort((a, b) => Number(b.fondos) - Number(a.fondos) || b.planificado - a.planificado);
  });

  constructor() {
    this.cargar();
  }

  async cargar() {
    try {
      const [r, p] = await Promise.all([
        this.api.get<ResumenFinanzas>(`finanzas/resumen?mes=${mesActual()}&meses=2`),
        this.api.listar('presupuestos'),
      ]);
      this.resumen.set(r);
      this.presupuestos.set(p);
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }
}
