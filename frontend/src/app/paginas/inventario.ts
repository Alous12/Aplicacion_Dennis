import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { hoy, moneda, nombreCompleto } from '../core/utilidades';
import { INVENTARIO, stockBajo } from '../modulos.config';
import { CrudPagina } from '../shared/crud-pagina';
import { Modal } from '../shared/modal';

type TipoMovimiento = 'ingreso' | 'entrega' | 'ajuste';

/**
 * Inventario: la lista de artículos (CRUD) más el aviso de stock bajo y las ventanas de Entrega
 * (quién entrega y quién recibe, elegidos de Personas) e Ingreso. Cada movimiento queda en "Reportes".
 */
@Component({
  selector: 'app-inventario',
  imports: [FormsModule, RouterLink, CrudPagina, Modal],
  host: { style: '--modulo: var(--c-recursos)' },
  template: `
    <app-crud-pagina [config]="config" (accionar)="abrir($event.registro, $event.clave === 'entrega' ? 'entrega' : 'ingreso')">
      @if (bajos().length) {
        <section class="tarjeta mb bajos">
          <div class="tarjeta-titulo"><span class="icono">production_quantity_limits</span> Stock bajo ({{ bajos().length }})</div>
          <ul class="lista-simple">
            @for (a of bajos(); track a.id) {
              <li>
                <span>
                  <strong>{{ a['nombre'] }}</strong><br />
                  <span class="texto-2 pequeno">{{ a['stockMinimo'] ? 'Mínimo: ' + a['stockMinimo'] : 'Sin stock mínimo' }}</span>
                </span>
                <span class="derecha">
                  <span class="insignia" [class]="+a['cantidad'] > 0 ? 'ambar' : 'rojo'">{{ +a['cantidad'] > 0 ? 'Quedan ' + conUnidad(a, a['cantidad']) : 'Agotado' }}</span>
                  @if (gestor()) {
                    <button class="btn" type="button" (click)="abrir(a, 'ingreso')"><span class="icono">move_to_inbox</span> Ingreso</button>
                  }
                </span>
              </li>
            }
          </ul>
        </section>
      }
    </app-crud-pagina>

    <app-modal [abierto]="!!articulo()" [titulo]="tituloModal()" (cerrar)="articulo.set(null)">
      @if (articulo(); as a) {
        <p class="disponible">
          Hay <strong>{{ conUnidad(a, a['cantidad'] || 0) }}</strong> en el inventario
          @if (a['precio']) {
            <span class="texto-2">· {{ moneda(a['precio']) }} por unidad</span>
          }
        </p>
        <form id="form-movimiento" #f="ngForm" class="formulario" (ngSubmit)="guardar(a, f.invalid)">
          @if (tipo() !== 'entrega') {
            <div class="campo completo">
              <div class="segmentado">
                <button type="button" [class.activo]="tipo() === 'ingreso'" (click)="tipo.set('ingreso')"><span class="icono">move_to_inbox</span> Ingresar productos</button>
                <button type="button" [class.activo]="tipo() === 'ajuste'" (click)="tipo.set('ajuste')"><span class="icono">rule</span> Corregir cantidad</button>
              </div>
            </div>
          }
          <div class="campo">
            <label for="m-cantidad" class="requerido">{{ etiquetaCantidad() }}</label>
            <input id="m-cantidad" name="cantidad" type="number" inputmode="decimal" step="any" min="0" [(ngModel)]="cantidad" required />
            @if (aviso(a); as texto) {
              <span class="ayuda" [class.rojo-texto]="excede(a)">{{ texto }}</span>
            }
          </div>
          <div class="campo">
            <label for="m-fecha" class="requerido">Fecha</label>
            <input id="m-fecha" name="fecha" type="date" [(ngModel)]="fecha" required />
          </div>
          @if (tipo() === 'entrega') {
            <div class="campo">
              <label for="m-entrega" class="requerido">Quién entrega</label>
              <select id="m-entrega" name="entregaId" [(ngModel)]="entregaId" required>
                <option value="" disabled>— Elige una persona —</option>
                @for (p of personas(); track p.id) {
                  <option [value]="p.id">{{ p.nombre }}</option>
                }
              </select>
            </div>
            <div class="campo">
              <label for="m-recibe" class="requerido">Quién recibe</label>
              <select id="m-recibe" name="recibeId" [(ngModel)]="recibeId" required>
                <option value="" disabled>— Elige una persona —</option>
                @for (p of personas(); track p.id) {
                  <option [value]="p.id">{{ p.nombre }}</option>
                }
              </select>
            </div>
            <p class="completo texto-2 pequeno" style="margin: 0">¿No está en la lista? Regístrala primero en <a routerLink="/personas">Personas</a>.</p>
          }
          <div class="campo completo">
            <label for="m-notas">Nota</label>
            <input id="m-notas" name="notas" [(ngModel)]="notas" maxlength="500" [placeholder]="tipo() === 'entrega' ? 'Ej.: Para el campamento' : 'Ej.: Compra de diciembre'" />
          </div>
        </form>
      }
      <ng-container pie>
        <button class="btn" type="button" (click)="articulo.set(null)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-movimiento" [disabled]="guardando()">
          <span class="icono">save</span> {{ guardando() ? 'Guardando…' : tipo() === 'entrega' ? 'Registrar entrega' : 'Guardar' }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .bajos .derecha {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: 8px;
    }
    .disponible {
      margin: 0 0 14px;
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--superficie-2);
    }
  `,
})
export class Inventario {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private notif = inject(NotificacionesService);
  private readonly lista = viewChild(CrudPagina);

  readonly config = INVENTARIO;
  readonly moneda = moneda;
  readonly gestor = computed(() => this.auth.puede('recursos'));
  /** Artículos que se están acabando: primero los que menos tienen. */
  readonly bajos = computed(() =>
    (this.lista()?.items() ?? []).filter(stockBajo).sort((a, b) => Number(a['cantidad']) - Number(b['cantidad'])),
  );

  private readonly registradas = signal<Registro[]>([]);
  readonly personas = computed(() =>
    this.registradas()
      .map((p) => ({ id: p.id, nombre: nombreCompleto(p) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre)),
  );

  readonly articulo = signal<Registro | null>(null);
  readonly tipo = signal<TipoMovimiento>('entrega');
  readonly guardando = signal(false);
  cantidad: number | null = null;
  fecha = hoy();
  entregaId = '';
  recibeId = '';
  notas = '';

  readonly tituloModal = computed(() => {
    const nombre = this.articulo()?.['nombre'] ?? '';
    return { entrega: `Entrega de ${nombre}`, ingreso: `Ingreso de ${nombre}`, ajuste: `Corregir cantidad de ${nombre}` }[this.tipo()];
  });
  readonly etiquetaCantidad = computed(
    () => ({ entrega: 'Cantidad que se entrega', ingreso: 'Cantidad que ingresa', ajuste: 'Cantidad real que hay' })[this.tipo()],
  );

  conUnidad(a: Registro, cantidad: unknown) {
    return [cantidad, a['unidad']].filter((x) => x !== '' && x !== undefined).join(' ');
  }

  async abrir(a: Registro, tipo: TipoMovimiento) {
    this.cantidad = null;
    this.fecha = hoy();
    this.entregaId = '';
    this.recibeId = '';
    this.notas = '';
    if (tipo === 'entrega') {
      try {
        const personas = await this.api.listar('personas', {}, true);
        // Normalmente entrega quien está registrando (si su correo está en Personas).
        const correo = this.auth.usuario()?.email.toLowerCase();
        this.entregaId = personas.find((p) => correo && String(p['email'] ?? '').toLowerCase() === correo)?.id ?? '';
        this.registradas.set(personas);
      } catch (e) {
        this.notif.error(mensajeError(e));
        return;
      }
    }
    this.tipo.set(tipo);
    this.articulo.set(a);
  }

  excede(a: Registro) {
    return this.tipo() === 'entrega' && Number(this.cantidad) > Number(a['cantidad']);
  }

  /** Cuánto quedará después de guardar (y el valor de la entrega). */
  aviso(a: Registro): string {
    if (this.cantidad === null || this.cantidad === undefined || this.tipo() === 'ajuste') return '';
    const hay = Number(a['cantidad']) || 0;
    const n = Number(this.cantidad);
    if (this.excede(a)) return `Solo hay ${hay}`;
    const queda = Math.round((hay + (this.tipo() === 'entrega' ? -n : n)) * 100) / 100;
    const valor = this.tipo() === 'entrega' && a['precio'] ? ` · Valor: ${moneda(n * Number(a['precio']))}` : '';
    return `Quedarán ${this.conUnidad(a, queda)}${valor}`;
  }

  async guardar(a: Registro, invalido: boolean | null) {
    const tipo = this.tipo();
    const n = Number(this.cantidad);
    if (invalido || n < 0 || (tipo !== 'ajuste' && n === 0)) {
      this.notif.error(tipo === 'entrega' ? 'Escribe la cantidad y elige quién entrega y quién recibe' : 'Escribe la cantidad y la fecha');
      return;
    }
    if (this.excede(a)) {
      this.notif.error(`Solo hay ${a['cantidad']} de "${a['nombre']}"`);
      return;
    }
    const comun = { tipo, fecha: this.fecha, notas: this.notas };
    const datos =
      tipo === 'ajuste'
        ? { ...comun, cantidadReal: n }
        : tipo === 'entrega'
          ? { ...comun, cantidad: n, entregaId: this.entregaId, recibeId: this.recibeId }
          : { ...comun, cantidad: n };
    const hecho = { entrega: 'Entrega registrada', ingreso: 'Ingreso registrado', ajuste: 'Cantidad corregida' }[tipo];
    this.guardando.set(true);
    try {
      const r = await this.api.post<{ cantidad: number }>(`inventario/${a.id}/movimientos`, datos);
      this.api.invalidar('inventario');
      this.notif.exito(`${hecho}. Quedan ${this.conUnidad(a, r.cantidad)} de ${a['nombre']}.`);
      this.articulo.set(null);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
    // También si falló: puede que otra persona haya movido el mismo producto.
    await this.lista()?.cargar();
  }
}
