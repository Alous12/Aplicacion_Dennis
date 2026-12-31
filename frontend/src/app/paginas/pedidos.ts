import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { descargarCSV, fechaCorta, hoy, moneda } from '../core/utilidades';
import { Modal } from '../shared/modal';
import { QrPago, type ConfigVentas } from '../shared/qr-pago';
import { Deslizable } from '../shared/deslizable';

interface ItemPedido {
  productoId: string;
  producto: string;
  cantidad: number;
  precioUnitario: number;
  total: number;
}

const ESTADOS: Record<string, { etiqueta: string; color: string }> = {
  pendiente: { etiqueta: 'Pendiente', color: 'ambar' },
  listo: { etiqueta: 'Listo para entregar', color: 'azul' },
  entregado: { etiqueta: 'Entregado', color: 'verde' },
  cancelado: { etiqueta: 'Cancelado', color: 'gris' },
};

/** Pedidos anticipados para kermés: se anotan antes del evento y al cobrarlos pasan a ser ventas. */
@Component({
  selector: 'app-pedidos',
  imports: [Deslizable, FormsModule, Modal, QrPago, RouterLink],
  host: { style: '--modulo: var(--c-ventas)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">assignment</span>Pedidos anticipados</h1>
          <p>Anota los pedidos antes de la kermés. Al cobrarlos se registran como ventas con el precio del pedido.</p>
        </div>
        <div class="acciones">
          <a class="btn" routerLink="/ventas"><span class="icono">point_of_sale</span> Ventas</a>
          <button class="btn" type="button" (click)="exportar()" [disabled]="!filtrados().length"><span class="icono">download</span> CSV</button>
          <button class="btn btn-primario fab-movil" type="button" (click)="nuevo()"><span class="icono">add</span> Nuevo pedido</button>
        </div>
      </div>

      <div class="barra-filtros">
        <div class="buscador campo">
          <span class="icono">search</span>
          <input type="search" placeholder="Buscar cliente o teléfono…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
        <app-deslizable>
          <div class="chips">
            @for (e of filtrosEstado; track e.valor) {
              <button type="button" class="chip" [class.activo]="filtro() === e.valor" (click)="filtro.set(e.valor)">{{ e.etiqueta }}</button>
            }
          </div>
        </app-deslizable>
      </div>

      <div class="estadisticas">
        <div class="estadistica"><div class="etiqueta">Pedidos activos</div><div class="valor">{{ resumen().activos }}</div></div>
        <div class="estadistica"><div class="etiqueta">Por cobrar</div><div class="valor">{{ moneda(resumen().porCobrar) }}</div></div>
        <div class="estadistica"><div class="etiqueta">Cobrado</div><div class="valor">{{ moneda(resumen().cobrado) }}</div></div>
      </div>

      @if (porPreparar().length) {
        <div class="tarjeta mb">
          <div class="tarjeta-titulo"><span class="icono">soup_kitchen</span> Por preparar (pedidos pendientes y listos)</div>
          <ul class="lista-simple">
            @for (p of porPreparar(); track p.producto) {
              <li><span>{{ p.producto }}</span><strong>{{ p.cantidad }}</strong></li>
            }
          </ul>
        </div>
      }

      @if (cargando()) {
        <div class="cargando"></div>
      } @else if (!filtrados().length) {
        <div class="tarjeta vacio-estado"><span class="icono">assignment</span>No hay pedidos{{ pedidos().length ? ' con esos filtros' : ' todavía' }}.</div>
      } @else {
        <div class="lista-pedidos">
          @for (p of filtrados(); track p.id) {
            @let est = estado(p['estado']);
            <article class="tarjeta pedido">
              <header>
                <div>
                  <strong class="cliente">{{ p['cliente'] }}</strong>
                  @if (p['telefono']) {
                    <div class="pequeno">
                      <a [href]="'tel:' + p['telefono']">{{ p['telefono'] }}</a>
                      · <a [href]="whatsapp(p)" target="_blank" rel="noopener noreferrer">WhatsApp</a>
                    </div>
                  }
                </div>
                <div class="insignias">
                  <span class="insignia" [class]="est.color">{{ est.etiqueta }}</span>
                  <span class="insignia" [class]="p['pagado'] ? 'verde' : 'rojo'">{{ p['pagado'] ? 'Pagado' : 'Sin pagar' }}</span>
                </div>
              </header>
              <ul class="lista-simple">
                @for (it of items(p); track $index) {
                  <li><span>{{ it.cantidad }} × {{ it.producto }}</span><span>{{ moneda(it.total) }}</span></li>
                }
                <li class="negrita"><span>Total</span><span>{{ moneda(p['total']) }}</span></li>
              </ul>
              <p class="pequeno texto-2">
                @if (p['fechaEntrega']) {
                  Entrega: <strong>{{ fechaCorta(p['fechaEntrega']) }}</strong> ·
                }
                Anotado por {{ p['creadoPorNombre'] }}
                @if (p['notas']) {
                  <br />{{ p['notas'] }}
                }
              </p>
              @if (puedeGestionar(p)) {
                <footer>
                  <select class="control" [ngModel]="p['estado']" (ngModelChange)="cambiarEstado(p, $event)" aria-label="Estado del pedido">
                    @for (e of estadosLista; track e.valor) {
                      <option [value]="e.valor" [disabled]="e.valor === 'cancelado' && p['pagado']">{{ e.etiqueta }}</option>
                    }
                  </select>
                  @if (!p['pagado'] && p['estado'] !== 'cancelado') {
                    <button class="btn btn-primario" type="button" (click)="abrirCobro(p)"><span class="icono">payments</span> Cobrar</button>
                  }
                  <button class="btn btn-icono" type="button" (click)="editar(p)" title="Editar" aria-label="Editar"><span class="icono">edit</span></button>
                  @if (auth.puede('ventas')) {
                    <button class="btn btn-icono" type="button" (click)="eliminar(p)" title="Eliminar" aria-label="Eliminar"><span class="icono rojo-texto">delete</span></button>
                  }
                </footer>
              }
            </article>
          }
        </div>
      }
    </div>

    <!-- Nuevo / editar pedido -->
    <app-modal [abierto]="modal()" [titulo]="borrador.id ? 'Editar pedido' : 'Nuevo pedido'" (cerrar)="modal.set(false)">
      <form id="form-pedido" #f="ngForm" class="formulario" (ngSubmit)="guardar(f.invalid)">
        <div class="campo">
          <label for="p-cliente" class="requerido">Cliente</label>
          <input id="p-cliente" name="cliente" [(ngModel)]="borrador.cliente" required minlength="2" />
        </div>
        <div class="campo">
          <label for="p-tel">Celular</label>
          <input id="p-tel" name="telefono" type="tel" inputmode="tel" [(ngModel)]="borrador.telefono" />
        </div>
        <div class="campo">
          <label for="p-fecha">Fecha de entrega</label>
          <input id="p-fecha" name="fechaEntrega" type="date" [(ngModel)]="borrador.fechaEntrega" />
        </div>
        <div class="campo completo">
          <label>Productos @if (borrador.pagado) {<span class="texto-2 pequeno">(ya cobrado: no se pueden cambiar)</span>}</label>
          <ul class="lista-simple">
            @for (p of productos(); track p.id) {
              <li>
                <span>{{ p['nombre'] }} <span class="texto-2 pequeno">{{ moneda(p['precio']) }}</span></span>
                <span class="cantidad">
                  <button type="button" class="btn btn-icono" [disabled]="borrador.pagado || !cantidad(p.id)" (click)="sumar(p.id, -1)" aria-label="Quitar uno"><span class="icono">remove</span></button>
                  <strong>{{ cantidad(p.id) }}</strong>
                  <button type="button" class="btn btn-icono" [disabled]="borrador.pagado" (click)="sumar(p.id, 1)" aria-label="Agregar uno"><span class="icono">add</span></button>
                </span>
              </li>
            } @empty {
              <li class="texto-2">No hay productos disponibles.</li>
            }
          </ul>
          <div class="total-pedido"><span>Total</span><strong>{{ moneda(totalBorrador()) }}</strong></div>
        </div>
        <div class="campo completo">
          <label for="p-notas">Notas</label>
          <textarea id="p-notas" name="notas" [(ngModel)]="borrador.notas" placeholder="Sin picante, para llevar…"></textarea>
        </div>
      </form>
      <ng-container pie>
        <button class="btn" type="button" (click)="modal.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-pedido" [disabled]="guardando()"><span class="icono">save</span> Guardar</button>
      </ng-container>
    </app-modal>

    <!-- Cobrar -->
    <app-modal [abierto]="!!cobrando()" titulo="Cobrar pedido" (cerrar)="cobrando.set(null)">
      @if (cobrando(); as p) {
        <p>
          <strong>{{ p['cliente'] }}</strong> — total <strong>{{ moneda(p['total']) }}</strong>
        </p>
        <div class="formulario">
          <div class="campo completo">
            <label>Método de pago</label>
            <div class="segmentado">
              <button type="button" [class.activo]="cobro.metodoPago === 'qr'" (click)="cobro.metodoPago = 'qr'"><span class="icono">qr_code_2</span> QR</button>
              <button type="button" [class.activo]="cobro.metodoPago === 'efectivo'" (click)="cobro.metodoPago = 'efectivo'"><span class="icono">payments</span> Efectivo</button>
            </div>
          </div>
          @if (cobro.metodoPago === 'qr') {
            <app-qr-pago class="completo" [config]="qr()" [total]="p['total']" />
            <div class="campo">
              <label for="c-ref">N.º de transacción (opcional)</label>
              <input id="c-ref" [(ngModel)]="cobro.referencia" />
            </div>
          }
          <div class="campo">
            <label for="c-fecha">Fecha</label>
            <input id="c-fecha" type="date" [(ngModel)]="cobro.fecha" />
          </div>
        </div>
      }
      <ng-container pie>
        <button class="btn" type="button" (click)="cobrando.set(null)">Cancelar</button>
        <button class="btn btn-primario" type="button" (click)="cobrar()" [disabled]="guardando()"><span class="icono">check</span> Registrar cobro</button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .lista-pedidos {
      display: grid;
      gap: 12px;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    }
    .pedido {
      display: flex;
      flex-direction: column;
      gap: 8px;
      header {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        align-items: flex-start;
      }
      .cliente {
        font-size: 1.05rem;
      }
      .insignias {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        justify-content: flex-end;
      }
      p {
        margin: 0;
      }
      footer {
        display: flex;
        gap: 6px;
        align-items: center;
        flex-wrap: wrap;
        margin-top: auto;
        select {
          flex: 1;
          min-width: 140px;
        }
      }
    }
    .cantidad {
      display: flex;
      align-items: center;
      gap: 6px;
      strong {
        min-width: 24px;
        text-align: center;
      }
    }
    .total-pedido {
      display: flex;
      justify-content: space-between;
      padding: 10px 12px;
      margin-top: 8px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--modulo) 10%, transparent);
      strong {
        color: var(--modulo);
        font-size: 1.2rem;
      }
    }
  `,
})
export class Pedidos {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly auth = inject(AuthService);
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;

  readonly estadosLista = Object.entries(ESTADOS).map(([valor, e]) => ({ valor, etiqueta: e.etiqueta }));
  readonly filtrosEstado = [
    { valor: 'activos', etiqueta: 'Activos' },
    { valor: 'sin_pagar', etiqueta: 'Sin pagar' },
    { valor: 'entregado', etiqueta: 'Entregados' },
    { valor: 'cancelado', etiqueta: 'Cancelados' },
    { valor: '', etiqueta: 'Todos' },
  ];

  readonly pedidos = signal<Registro[]>([]);
  readonly productos = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly modal = signal(false);
  readonly cobrando = signal<Registro | null>(null);
  /** QR de cobro (se sube en Ventas); null hasta que se carga. */
  readonly qr = signal<ConfigVentas | null>(null);
  readonly busqueda = signal('');
  readonly filtro = signal('activos');
  readonly cantidades = signal<Record<string, number>>({});

  borrador: { id?: string; cliente: string; telefono: string; fechaEntrega: string; notas: string; pagado?: boolean } = this.vacio();
  cobro = { metodoPago: 'efectivo' as 'qr' | 'efectivo', referencia: '', fecha: hoy() };

  readonly filtrados = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    const f = this.filtro();
    return this.pedidos().filter((p) => {
      if (f === 'activos' && ['entregado', 'cancelado'].includes(String(p['estado']))) return false;
      if (f === 'sin_pagar' && (p['pagado'] || p['estado'] === 'cancelado')) return false;
      if ((f === 'entregado' || f === 'cancelado') && p['estado'] !== f) return false;
      return !q || `${p['cliente']} ${p['telefono']}`.toLowerCase().includes(q);
    });
  });

  readonly resumen = computed(() => {
    let activos = 0;
    let porCobrar = 0;
    let cobrado = 0;
    for (const p of this.pedidos()) {
      if (p['estado'] === 'cancelado') continue;
      if (p['estado'] !== 'entregado') activos++;
      if (p['pagado']) cobrado += Number(p['total']) || 0;
      else porCobrar += Number(p['total']) || 0;
    }
    return { activos, porCobrar, cobrado };
  });

  /** Cuánto hay que preparar de cada producto para los pedidos que aún no se entregan. */
  readonly porPreparar = computed(() => {
    const m = new Map<string, number>();
    for (const p of this.pedidos()) {
      if (!['pendiente', 'listo'].includes(String(p['estado']))) continue;
      for (const it of this.items(p)) m.set(it.producto, (m.get(it.producto) ?? 0) + it.cantidad);
    }
    return [...m.entries()].map(([producto, cantidad]) => ({ producto, cantidad })).sort((a, b) => b.cantidad - a.cantidad);
  });

  readonly totalBorrador = computed(() => {
    const c = this.cantidades();
    return this.productos().reduce((s, p) => s + (c[p.id] ?? 0) * Number(p['precio']), 0);
  });

  constructor() {
    this.cargar();
    this.api
      .listar('productos')
      .then((l) => this.productos.set(l.filter((p) => p['activo'] !== false).sort((a, b) => String(a['nombre']).localeCompare(String(b['nombre'])))))
      .catch((e) => this.notif.error(mensajeError(e)));
  }

  async cargar() {
    this.cargando.set(true);
    try {
      this.pedidos.set(await this.api.get<Registro[]>('pedidos'));
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  estado(e: unknown) {
    return ESTADOS[String(e)] ?? ESTADOS['pendiente'];
  }

  items(p: Registro): ItemPedido[] {
    return (p['items'] as ItemPedido[]) ?? [];
  }

  puedeGestionar(p: Registro) {
    return this.auth.puede('ventas') || p['creadoPor'] === this.auth.usuario()?.email;
  }

  /** Abre WhatsApp con el detalle del pedido: productos, precios, total, si falta pagar y la entrega. */
  whatsapp(p: Registro) {
    const digitos = String(p['telefono'] ?? '').replace(/\D/g, '');
    // WhatsApp necesita el código del país: los celulares de Bolivia se anotan con 8 dígitos.
    const numero = digitos.length === 8 ? `591${digitos}` : digitos;
    return `https://wa.me/${numero}?text=${encodeURIComponent(this.mensajePedido(p))}`;
  }

  private mensajePedido(p: Registro): string {
    const total = moneda(p['total']);
    const cancelado = p['estado'] === 'cancelado';
    const productos = this.items(p).map((it) =>
      it.cantidad > 1
        ? `• ${it.cantidad} × ${it.producto} (${moneda(it.precioUnitario)} c/u): ${moneda(it.total)}`
        : `• 1 × ${it.producto}: ${moneda(it.total)}`,
    );
    const lineas = [
      `Hola ${p['cliente']}, este es el detalle de tu pedido:`,
      '',
      ...productos,
      '',
      cancelado || p['pagado'] ? `*Total: ${total}*` : `*Total a pagar: ${total}*`,
      ...(cancelado ? [] : [`Pago: ${p['pagado'] ? 'ya está pagado' : 'pendiente'}`]),
      `Estado: ${this.estado(p['estado']).etiqueta}`,
      ...(p['fechaEntrega'] && !cancelado ? [`Fecha de entrega: ${fechaCorta(p['fechaEntrega'])}`] : []),
      '',
      '¡Gracias!',
    ];
    return lineas.join('\n').replace(/\u00a0/g, ' ');
  }

  cantidad(id: string) {
    return this.cantidades()[id] ?? 0;
  }

  sumar(id: string, delta: number) {
    this.cantidades.update((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + delta) }));
  }

  private vacio() {
    return { cliente: '', telefono: '', fechaEntrega: '', notas: '' };
  }

  nuevo() {
    this.borrador = this.vacio();
    this.cantidades.set({});
    this.modal.set(true);
  }

  editar(p: Registro) {
    this.borrador = {
      id: p.id,
      cliente: String(p['cliente'] ?? ''),
      telefono: String(p['telefono'] ?? ''),
      fechaEntrega: String(p['fechaEntrega'] ?? ''),
      notas: String(p['notas'] ?? ''),
      pagado: !!p['pagado'],
    };
    const c: Record<string, number> = {};
    for (const it of this.items(p)) c[it.productoId] = (c[it.productoId] ?? 0) + it.cantidad;
    this.cantidades.set(c);
    this.modal.set(true);
  }

  async guardar(invalido: boolean | null) {
    const items = Object.entries(this.cantidades())
      .filter(([, n]) => n > 0)
      .map(([productoId, cantidad]) => ({ productoId, cantidad }));
    if (invalido || (!items.length && !this.borrador.pagado)) {
      this.notif.error('Escribe el nombre del cliente y agrega al menos un producto');
      return;
    }
    const { id, pagado: _p, ...datos } = this.borrador;
    // Un pedido cobrado conserva sus productos (el servidor los ignora); se envían los originales.
    const enviar = { ...datos, items: items.length ? items : this.items(this.pedidos().find((x) => x.id === id)!).map((i) => ({ productoId: i.productoId, cantidad: i.cantidad })) };
    this.guardando.set(true);
    try {
      if (id) await this.api.put(`pedidos/${id}`, enviar);
      else await this.api.post('pedidos', enviar);
      this.notif.exito('Pedido guardado');
      this.modal.set(false);
      await this.cargar();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstado(p: Registro, estado: string) {
    try {
      const r = await this.api.patch<Registro>(`pedidos/${p.id}/estado`, { estado });
      this.pedidos.update((l) => l.map((x) => (x.id === p.id ? r : x)));
    } catch (e) {
      this.notif.error(mensajeError(e));
      await this.cargar();
    }
  }

  abrirCobro(p: Registro) {
    this.cobro = { metodoPago: 'efectivo', referencia: '', fecha: hoy() };
    this.cobrando.set(p);
    if (!this.qr()) this.cargarQR();
  }

  private async cargarQR() {
    try {
      this.qr.set(await this.api.get<ConfigVentas>('configuracion/ventas'));
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  async cobrar() {
    const p = this.cobrando();
    if (!p) return;
    this.guardando.set(true);
    try {
      await this.api.post(`pedidos/${p.id}/cobrar`, {
        ...this.cobro,
        referencia: this.cobro.metodoPago === 'qr' ? this.cobro.referencia : '',
      });
      this.api.invalidar('ventas');
      this.api.invalidar('productos');
      this.notif.exito(`Cobrado: ${moneda(p['total'])}. Ya aparece en el cuadre de ventas.`);
      this.cobrando.set(null);
      await this.cargar();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminar(p: Registro) {
    const aviso = p['pagado'] ? ' Ya fue cobrado: sus ventas se mantienen en el cuadre.' : '';
    if (!this.notif.confirmar(`¿Eliminar el pedido de "${p['cliente']}"?${aviso}`)) return;
    try {
      await this.api.borrar(`pedidos/${p.id}`);
      this.pedidos.update((l) => l.filter((x) => x.id !== p.id));
      this.notif.exito('Pedido eliminado');
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  exportar() {
    const filas: (string | number)[][] = [
      ['Cliente', 'Celular', 'Entrega', 'Productos', 'Total', 'Estado', 'Pagado', 'Notas'],
      ...this.filtrados().map((p) => [
        String(p['cliente']),
        String(p['telefono'] ?? ''),
        String(p['fechaEntrega'] ?? ''),
        this.items(p).map((i) => `${i.cantidad} x ${i.producto}`).join(', '),
        Number(p['total']),
        this.estado(p['estado']).etiqueta,
        p['pagado'] ? 'Sí' : 'No',
        String(p['notas'] ?? ''),
      ]),
    ];
    descargarCSV('pedidos.csv', filas);
  }
}
