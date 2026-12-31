import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { fechaCorta } from '../core/utilidades';
import { Modal } from '../shared/modal';
import { NIVELES, nivelNecesidades, SemaforoNecesidades } from '../shared/semaforo-necesidades';
import { Deslizable } from '../shared/deslizable';

const PRIORIDADES: Record<string, { etiqueta: string; color: string }> = {
  alta: { etiqueta: 'Urgente', color: 'rojo' },
  media: { etiqueta: 'Media', color: 'ambar' },
  baja: { etiqueta: 'Baja', color: 'gris' },
};

interface Borrador {
  id?: string;
  ministerioId: string;
  titulo: string;
  descripcion: string;
  prioridad: 'baja' | 'media' | 'alta';
}

/**
 * Necesidades de los ministerios, una por una. Cualquiera puede anotar una necesidad;
 * marcarla como resuelta, editarla o eliminarla requiere el permiso "ministerios".
 */
@Component({
  selector: 'app-necesidades',
  imports: [Deslizable, FormsModule, Modal, SemaforoNecesidades],
  host: { style: '--modulo: var(--c-ministerios)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">priority_high</span>Necesidades{{ ministerioActual() ? ' · ' + ministerioActual() : '' }}</h1>
          <p>Anota cada necesidad por separado. Los indicadores muestran qué ministerio necesita más prioridad.</p>
        </div>
        <div class="acciones">
          <button class="btn btn-primario fab-movil" type="button" (click)="nuevo()" [disabled]="!ministerios().length">
            <span class="icono">add</span> Nueva necesidad
          </button>
        </div>
      </div>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else {
        @if (!ministerio()) {
          <section class="tarjeta semaforo">
            <h2 class="tarjeta-titulo"><span class="icono">traffic</span> Prioridad por ministerio</h2>
            <app-semaforo-necesidades [ministerios]="ministerios()" [necesidades]="necesidades()" />
          </section>
        } @else {
          @let nivel = nivelActual();
          <p class="estado-ministerio" [attr.data-nivel]="nivel">
            <span class="icono">{{ niveles[nivel].icono }}</span>
            <strong>{{ niveles[nivel].etiqueta }}</strong>
            <span class="texto-2">· {{ pendientesActual() }} pendiente{{ pendientesActual() === 1 ? '' : 's' }}</span>
          </p>
        }

        <div class="barra-filtros">
          <select class="control" [ngModel]="ministerio()" (ngModelChange)="irA($event)" aria-label="Ministerio">
            <option value="">Todos los ministerios</option>
            @for (m of ministerios(); track m.id) {
              <option [value]="m.id">{{ m['nombre'] }}</option>
            }
          </select>
          <app-deslizable>
            <div class="chips">
              <button type="button" class="chip" [class.activo]="vista() === 'pendiente'" (click)="vista.set('pendiente')">Pendientes</button>
              <button type="button" class="chip" [class.activo]="vista() === 'resuelta'" (click)="vista.set('resuelta')">Resueltas</button>
              <button type="button" class="chip" [class.activo]="vista() === 'todas'" (click)="vista.set('todas')">Todas</button>
            </div>
          </app-deslizable>
        </div>

        <div class="lista">
          @for (n of visibles(); track n.id) {
            @let resuelta = n['estado'] === 'resuelta';
            <article class="tarjeta necesidad" [class.resuelta]="resuelta">
              <div class="cuerpo">
                <div class="insignias">
                  @if (resuelta) {
                    <span class="insignia verde"><span class="icono">check</span> Resuelta</span>
                  } @else {
                    <span class="insignia" [class]="prioridad(n['prioridad']).color">{{ prioridad(n['prioridad']).etiqueta }}</span>
                  }
                  @if (!ministerio()) {
                    <span class="insignia gris">{{ nombreMinisterio(n['ministerioId']) }}</span>
                  }
                </div>
                <strong class="titulo">{{ n['titulo'] }}</strong>
                @if (n['descripcion']) {
                  <p class="descripcion">{{ n['descripcion'] }}</p>
                }
                <p class="pequeno texto-2 meta">
                  Anotada por {{ n['creadoPorNombre'] || '—' }}{{ n['creadoEn'] ? ' el ' + fechaCorta(n['creadoEn']) : '' }}
                  @if (resuelta) {
                    <span> · Resuelta por {{ n['resueltaPor'] || '—' }}{{ n['resueltaEn'] ? ' el ' + fechaCorta(n['resueltaEn']) : '' }}</span>
                  }
                </p>
              </div>
              @if (gestor()) {
                <footer>
                  @if (resuelta) {
                    <button class="btn" type="button" (click)="cambiarEstado(n, 'pendiente')"><span class="icono">undo</span> Reabrir</button>
                  } @else {
                    <button class="btn btn-exito" type="button" (click)="cambiarEstado(n, 'resuelta')"><span class="icono">task_alt</span> Marcar resuelta</button>
                  }
                  <button class="btn btn-icono" type="button" (click)="editar(n)" title="Editar" aria-label="Editar"><span class="icono">edit</span></button>
                  <button class="btn btn-icono" type="button" (click)="eliminar(n)" title="Eliminar" aria-label="Eliminar"><span class="icono rojo-texto">delete</span></button>
                </footer>
              }
            </article>
          } @empty {
            <div class="vacio-estado">
              <span class="icono">inbox</span>
              <p>{{ vista() === 'resuelta' ? 'No hay necesidades resueltas.' : vista() === 'pendiente' ? 'No hay necesidades pendientes.' : 'No hay necesidades registradas.' }}</p>
            </div>
          }
        </div>
        @if (!gestor()) {
          <p class="pequeno texto-2 nota">Solo quien tiene permiso de Ministerios puede marcar una necesidad como resuelta, editarla o eliminarla.</p>
        }
      }
    </div>

    <app-modal [abierto]="modal()" [titulo]="borrador.id ? 'Editar necesidad' : 'Nueva necesidad'" (cerrar)="modal.set(false)">
      <form id="form-necesidad" #f="ngForm" class="formulario" (ngSubmit)="guardar(f.invalid)">
        <div class="campo completo">
          <label for="n-ministerio" class="requerido">Ministerio</label>
          <select id="n-ministerio" name="ministerioId" [(ngModel)]="borrador.ministerioId" required>
            <option value="" disabled>— Elige —</option>
            @for (m of ministerios(); track m.id) {
              <option [value]="m.id">{{ m['nombre'] }}</option>
            }
          </select>
        </div>
        <div class="campo completo">
          <label for="n-titulo" class="requerido">¿Qué se necesita?</label>
          <input id="n-titulo" name="titulo" [(ngModel)]="borrador.titulo" required minlength="2" maxlength="150" placeholder="Ej.: 2 cables para micrófono" />
        </div>
        <div class="campo completo">
          <label for="n-desc">Detalle</label>
          <textarea id="n-desc" name="descripcion" [(ngModel)]="borrador.descripcion" maxlength="1000"></textarea>
        </div>
        <div class="campo">
          <label for="n-prioridad">Prioridad</label>
          <select id="n-prioridad" name="prioridad" [(ngModel)]="borrador.prioridad">
            <option value="alta">Urgente</option>
            <option value="media">Media</option>
            <option value="baja">Baja</option>
          </select>
        </div>
      </form>
      <ng-container pie>
        <button class="btn" type="button" (click)="modal.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-necesidad" [disabled]="guardando()"><span class="icono">save</span> Guardar</button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .semaforo { margin-bottom: 14px; }
    .estado-ministerio {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 12px;
      padding: 10px 12px;
      border-radius: 10px;
      border-left: 5px solid var(--nivel);
      background: var(--superficie);
      .icono { color: var(--nivel); }
      &[data-nivel='rojo'] { --nivel: var(--nivel-rojo); }
      &[data-nivel='ambar'] { --nivel: var(--nivel-ambar); }
      &[data-nivel='verde'] { --nivel: var(--nivel-verde); }
    }
    .lista {
      display: grid;
      gap: 8px;
    }
    .necesidad {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      align-items: center;
      padding: 12px 14px;
      &.resuelta { opacity: 0.75; }
      &.resuelta .titulo { text-decoration: line-through; }
      .cuerpo {
        flex: 1 1 300px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }
      .insignias { display: flex; flex-wrap: wrap; gap: 4px; }
      .insignia .icono { font-size: 14px; vertical-align: -2px; }
      .descripcion { margin: 0; white-space: pre-line; }
      .meta { margin: 0; }
      footer { display: flex; gap: 4px; align-items: center; }
    }
    .nota { margin-top: 12px; }
  `,
})
export class Necesidades {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  private auth = inject(AuthService);
  private router = inject(Router);
  readonly fechaCorta = fechaCorta;
  readonly niveles = NIVELES;

  /** Id del ministerio (parámetro de la ruta), opcional. */
  readonly id = input<string>('');
  readonly gestor = computed(() => this.auth.puede('ministerios'));
  readonly ministerios = signal<Registro[]>([]);
  readonly necesidades = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly modal = signal(false);
  readonly vista = signal<'pendiente' | 'resuelta' | 'todas'>('pendiente');
  borrador: Borrador = this.vacio();

  readonly ministerio = computed(() => this.id() ?? '');
  readonly ministerioActual = computed(() => (this.ministerio() ? this.nombreMinisterio(this.ministerio()) : ''));
  readonly pendientesActual = computed(
    () => this.necesidades().filter((n) => n['ministerioId'] === this.ministerio() && n['estado'] !== 'resuelta').length,
  );
  readonly nivelActual = computed(() => nivelNecesidades(this.pendientesActual()));

  readonly visibles = computed(() => {
    const m = this.ministerio();
    const v = this.vista();
    const peso = (n: Registro) => ({ alta: 0, media: 1, baja: 2 })[String(n['prioridad'])] ?? 1;
    return this.necesidades()
      .filter((n) => (!m || n['ministerioId'] === m) && (v === 'todas' || (n['estado'] ?? 'pendiente') === v))
      .sort(
        (a, b) =>
          Number(a['estado'] === 'resuelta') - Number(b['estado'] === 'resuelta') ||
          peso(a) - peso(b) ||
          String(b['creadoEn'] ?? '').localeCompare(String(a['creadoEn'] ?? '')),
      );
  });

  constructor() {
    this.cargar();
    // Al cambiar de ministerio se vuelve a ver lo pendiente.
    effect(() => {
      this.id();
      untracked(() => this.vista.set('pendiente'));
    });
  }

  prioridad(p: unknown) {
    return PRIORIDADES[String(p)] ?? PRIORIDADES['media'];
  }

  nombreMinisterio(id: string) {
    return String(this.ministerios().find((m) => m.id === id)?.['nombre'] ?? 'Ministerio eliminado');
  }

  irA(id: string) {
    this.router.navigate(id ? ['/ministerios/necesidades', id] : ['/ministerios/necesidades']);
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const [ministerios, necesidades] = await Promise.all([this.api.listar('ministerios'), this.api.listar('necesidades')]);
      this.ministerios.set([...ministerios].sort((a, b) => String(a['nombre']).localeCompare(String(b['nombre']))));
      this.necesidades.set(necesidades);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private vacio(): Borrador {
    return { ministerioId: this.ministerio?.() ?? '', titulo: '', descripcion: '', prioridad: 'media' };
  }

  nuevo() {
    this.borrador = this.vacio();
    this.modal.set(true);
  }

  editar(n: Registro) {
    this.borrador = {
      id: n.id,
      ministerioId: String(n['ministerioId'] ?? ''),
      titulo: String(n['titulo'] ?? ''),
      descripcion: String(n['descripcion'] ?? ''),
      prioridad: (n['prioridad'] as Borrador['prioridad']) ?? 'media',
    };
    this.modal.set(true);
  }

  async guardar(invalido: boolean | null) {
    if (invalido) {
      this.notif.error('Elige el ministerio y describe la necesidad');
      return;
    }
    const { id, ...datos } = this.borrador;
    this.guardando.set(true);
    try {
      if (id) await this.api.actualizar('necesidades', id, datos);
      else await this.api.crear('necesidades', datos);
      this.notif.exito(id ? 'Necesidad actualizada' : 'Necesidad registrada');
      this.modal.set(false);
      if (!id && this.vista() === 'resuelta') this.vista.set('pendiente');
      await this.cargar();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstado(n: Registro, estado: 'pendiente' | 'resuelta') {
    try {
      const r = await this.api.patch<Registro>(`necesidades/${n.id}/estado`, { estado });
      this.necesidades.update((l) => l.map((x) => (x.id === n.id ? { ...x, ...r } : x)));
      this.api.invalidar('necesidades');
      this.notif.exito(estado === 'resuelta' ? '¡Necesidad resuelta!' : 'Necesidad reabierta');
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  async eliminar(n: Registro) {
    if (!this.notif.confirmar(`¿Eliminar la necesidad "${n['titulo']}"? Esta acción no se puede deshacer.`)) return;
    try {
      await this.api.eliminar('necesidades', n.id);
      this.necesidades.update((l) => l.filter((x) => x.id !== n.id));
      this.notif.exito('Eliminada');
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }
}
