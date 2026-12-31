import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { descargarCSV, fechaCorta, moneda, primerDiaMes, ultimoDiaMes } from '../core/utilidades';
import { Deslizable } from '../shared/deslizable';

const TIPOS: Record<string, { etiqueta: string; color: string }> = {
  entrega: { etiqueta: 'Entrega', color: 'ambar' },
  ingreso: { etiqueta: 'Ingreso', color: 'verde' },
  ajuste: { etiqueta: 'Corrección', color: 'gris' },
};

/** Detalle de cada movimiento del inventario: producto, precio, quién entregó, quién recibió y fecha. */
@Component({
  selector: 'app-reportes-inventario',
  imports: [Deslizable, FormsModule],
  host: { style: '--modulo: var(--c-recursos)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">receipt_long</span>Reportes de inventario</h1>
          <p>Del {{ fechaCorta(desde()) || 'inicio' }} al {{ fechaCorta(hasta()) || 'día de hoy' }}.</p>
        </div>
        <div class="acciones no-imprimir">
          <button class="btn" type="button" (click)="imprimir()"><span class="icono">print</span> Imprimir / PDF</button>
          <button class="btn" type="button" (click)="exportar()" [disabled]="!filtrados().length"><span class="icono">download</span> CSV</button>
        </div>
      </div>

      <div class="barra-filtros no-imprimir">
        <app-deslizable>
          <div class="chips" style="margin: 0">
            @for (o of vistas; track o.valor) {
              <button type="button" class="chip" [class.activo]="vista() === o.valor" (click)="vista.set(o.valor)">{{ o.etiqueta }}</button>
            }
          </div>
        </app-deslizable>
        <select class="control" [ngModel]="producto()" (ngModelChange)="producto.set($event)" aria-label="Producto">
          <option value="">Producto: todos</option>
          @for (p of productos(); track p.id) {
            <option [value]="p.id">{{ p.nombre }}</option>
          }
        </select>
        <input class="control" type="date" aria-label="Desde" [ngModel]="desde()" (ngModelChange)="desde.set($event); cargar()" />
        <input class="control" type="date" aria-label="Hasta" [ngModel]="hasta()" (ngModelChange)="hasta.set($event); cargar()" />
        <div class="buscador campo">
          <span class="icono">search</span>
          <input type="search" placeholder="Buscar persona, producto o nota…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
      </div>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else {
        <div class="estadisticas">
          <div class="estadistica"><div class="etiqueta">Entregas</div><div class="valor">{{ resumen().entregas }}</div></div>
          <div class="estadistica"><div class="etiqueta">Valor entregado</div><div class="valor">{{ moneda(resumen().valorEntregado) }}</div></div>
          <div class="estadistica"><div class="etiqueta">Ingresos</div><div class="valor">{{ resumen().ingresos }}</div></div>
          <div class="estadistica"><div class="etiqueta">Valor ingresado</div><div class="valor">{{ moneda(resumen().valorIngresado) }}</div></div>
        </div>

        @if (!filtrados().length) {
          <div class="tarjeta vacio-estado"><span class="icono">receipt_long</span>No hay movimientos en el periodo con esos filtros.</div>
        } @else {
          <div class="tabla-contenedor">
            <table class="tabla">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Producto</th>
                  <th>Movimiento</th>
                  <th class="num">Cantidad</th>
                  <th>Unidad</th>
                  <th class="num">Precio</th>
                  <th class="num">Total</th>
                  <th>Entregó</th>
                  <th>Recibió</th>
                  <th class="num">Quedó</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (m of filtrados(); track m.id) {
                  <tr>
                    <td data-label="Fecha">{{ fechaCorta(m['fecha']) }}</td>
                    <td data-label="Producto" class="principal">
                      {{ m['articulo'] }}
                      <div class="texto-2 pequeno detalle">{{ m['notas'] ? m['notas'] + ' · ' : '' }}Registró {{ m['creadoPorNombre'] }}</div>
                    </td>
                    <td data-label="Movimiento"><span class="insignia" [class]="tipo(m).color">{{ tipo(m).etiqueta }}</span></td>
                    <td data-label="Cantidad" class="num">{{ m['cambio'] > 0 ? '+' : '−' }}{{ m['cantidad'] }}</td>
                    <td data-label="Unidad">{{ m['unidad'] || '—' }}</td>
                    <td data-label="Precio" class="num">{{ m['precioUnitario'] ? moneda(m['precioUnitario']) : '—' }}</td>
                    <td data-label="Total" class="num">{{ m['precioUnitario'] ? moneda(m['total']) : '—' }}</td>
                    <td data-label="Entregó">{{ m['entrega'] || '—' }}</td>
                    <td data-label="Recibió">{{ m['recibe'] || '—' }}</td>
                    <td data-label="Quedó" class="num">{{ m['cantidadDespues'] }}</td>
                    <td class="acciones-celda no-imprimir">
                      <button class="btn btn-icono" type="button" (click)="anular(m)" title="Anular (devuelve la cantidad)" [attr.aria-label]="'Anular ' + tipo(m).etiqueta + ' de ' + m['articulo']">
                        <span class="icono rojo-texto">undo</span>
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </div>
  `,
  styles: `
    .detalle {
      font-weight: 400;
    }
  `,
})
export class ReportesInventario {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly fechaCorta = fechaCorta;
  readonly moneda = moneda;
  readonly vistas = [
    { valor: 'entrega', etiqueta: 'Entregas' },
    { valor: 'ingreso', etiqueta: 'Ingresos' },
    { valor: 'ajuste', etiqueta: 'Correcciones' },
    { valor: '', etiqueta: 'Todo' },
  ];

  readonly movimientos = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly vista = signal('entrega');
  readonly producto = signal('');
  readonly busqueda = signal('');
  readonly desde = signal(primerDiaMes());
  readonly hasta = signal(ultimoDiaMes());

  readonly productos = computed(() =>
    [...new Map(this.movimientos().map((m) => [String(m['articuloId']), String(m['articulo'])])).entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre)),
  );

  /** Producto y búsqueda (sin el tipo): base del resumen de arriba. */
  private readonly delPeriodo = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    const p = this.producto();
    return this.movimientos().filter(
      (m) =>
        (!p || m['articuloId'] === p) &&
        (!q || `${m['articulo']} ${m['entrega']} ${m['recibe']} ${m['notas']} ${m['creadoPorNombre']}`.toLowerCase().includes(q)),
    );
  });
  readonly filtrados = computed(() => this.delPeriodo().filter((m) => !this.vista() || m['tipo'] === this.vista()));
  readonly resumen = computed(() => {
    const de = (tipo: string) => this.delPeriodo().filter((m) => m['tipo'] === tipo);
    const valor = (l: Registro[]) => l.reduce((s, m) => s + (Number(m['total']) || 0), 0);
    const entregas = de('entrega');
    const ingresos = de('ingreso');
    return { entregas: entregas.length, ingresos: ingresos.length, valorEntregado: valor(entregas), valorIngresado: valor(ingresos) };
  });

  constructor() {
    this.cargar();
  }

  tipo(m: Registro) {
    return TIPOS[String(m['tipo'])] ?? TIPOS['ajuste'];
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const lista = await this.api.listar('movimientos-inventario', { desde: this.desde(), hasta: this.hasta() });
      this.movimientos.set(lista);
      if (!lista.some((m) => m['articuloId'] === this.producto())) this.producto.set('');
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  async anular(m: Registro) {
    if (!this.notif.confirmar(`¿Anular este movimiento de "${m['articulo']}"? Se deshace el cambio en la cantidad del inventario.`)) return;
    try {
      await this.api.eliminar('movimientos-inventario', m.id);
      this.api.invalidar('inventario');
      this.movimientos.update((l) => l.filter((x) => x.id !== m.id));
      this.notif.exito('Movimiento anulado');
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  imprimir() {
    window.print();
  }

  exportar() {
    descargarCSV(`inventario_${this.desde()}_${this.hasta()}.csv`, [
      ['Fecha', 'Producto', 'Movimiento', 'Cantidad', 'Unidad', 'Precio', 'Total', 'Entregó', 'Recibió', 'Quedó', 'Nota', 'Registró'],
      ...this.filtrados().map((m) => [
        m['fecha'], m['articulo'], this.tipo(m).etiqueta, m['cambio'], m['unidad'], m['precioUnitario'], m['total'],
        m['entrega'], m['recibe'], m['cantidadDespues'], m['notas'], m['creadoPorNombre'],
      ]),
    ]);
  }
}
