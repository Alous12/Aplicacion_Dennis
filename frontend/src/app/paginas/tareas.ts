import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { diasHasta, fechaCorta } from '../core/utilidades';
import { Modal } from '../shared/modal';
import { Deslizable } from '../shared/deslizable';

type Estado = 'por_hacer' | 'en_progreso' | 'concluido';

const COLUMNAS: { estado: Estado; titulo: string; icono: string }[] = [
  { estado: 'por_hacer', titulo: 'Por hacer', icono: 'radio_button_unchecked' },
  { estado: 'en_progreso', titulo: 'En progreso', icono: 'pending' },
  { estado: 'concluido', titulo: 'Concluido', icono: 'check_circle' },
];

const PRIORIDADES: Record<string, { etiqueta: string; color: string }> = {
  alta: { etiqueta: 'Alta', color: 'rojo' },
  media: { etiqueta: 'Media', color: 'ambar' },
  baja: { etiqueta: 'Baja', color: 'gris' },
};

interface Borrador {
  id?: string;
  titulo: string;
  descripcion: string;
  tipo: 'tarea' | 'reporte';
  prioridad: 'baja' | 'media' | 'alta';
  asignadoA: string;
  fechaLimite: string;
  estado: Estado;
}

/**
 * Gestión de iglesia: cualquiera puede reportar algo o anotarse una tarea;
 * con el permiso "tareas" se asignan a otras personas, se ven todas y se eliminan.
 */
@Component({
  selector: 'app-tareas',
  imports: [Deslizable, FormsModule, Modal],
  host: { style: '--modulo: var(--c-admin)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">task_alt</span>Tareas y reportes</h1>
          <p>Reporta lo que haga falta (algo dañado, una necesidad…) o da seguimiento a las tareas asignadas: Por hacer → En progreso → Concluido.</p>
        </div>
        <div class="acciones">
          <button class="btn" type="button" (click)="nuevo('reporte')"><span class="icono">campaign</span> Reportar algo</button>
          <button class="btn btn-primario fab-movil" type="button" (click)="nuevo('tarea')"><span class="icono">add_task</span> Nueva tarea</button>
        </div>
      </div>

      <div class="barra-filtros">
        <div class="buscador campo">
          <span class="icono">search</span>
          <input type="search" placeholder="Buscar…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
        <app-deslizable>
          <div class="chips">
            <button type="button" class="chip" [class.activo]="vista() === 'mias'" (click)="vista.set('mias')">Asignadas a mí</button>
            <button type="button" class="chip" [class.activo]="vista() === 'creadas'" (click)="vista.set('creadas')">Reportadas / creadas por mí</button>
            <button type="button" class="chip" [class.activo]="vista() === 'todas'" (click)="vista.set('todas')">{{ gestor() ? 'Todas' : 'Todas las mías' }}</button>
          </div>
        </app-deslizable>
        @if (gestor()) {
          <select class="control" [ngModel]="filtroPersona()" (ngModelChange)="filtroPersona.set($event)" aria-label="Persona asignada">
            <option value="">Cualquier persona</option>
            <option value="-">Sin asignar</option>
            @for (u of asignables(); track u.id) {
              <option [value]="u.id">{{ u.nombre }}</option>
            }
          </select>
        }
      </div>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else {
        <div class="tablero">
          @for (col of columnas; track col.estado) {
            @let lista = porEstado()[col.estado];
            <section class="columna" [attr.data-estado]="col.estado">
              <h2><span class="icono">{{ col.icono }}</span>{{ col.titulo }} <span class="cuenta">{{ lista.length }}</span></h2>
              @for (t of lista; track t.id) {
                @let dias = t['fechaLimite'] ? diasHasta(t['fechaLimite']) : null;
                <article class="tarjeta tarea">
                  <div class="insignias">
                    <span class="insignia" [class]="t['tipo'] === 'reporte' ? 'morado' : 'azul'">{{ t['tipo'] === 'reporte' ? 'Reporte' : 'Tarea' }}</span>
                    <span class="insignia" [class]="prioridad(t['prioridad']).color">{{ prioridad(t['prioridad']).etiqueta }}</span>
                  </div>
                  <strong class="titulo">{{ t['titulo'] }}</strong>
                  @if (t['descripcion']) {
                    <p class="descripcion">{{ t['descripcion'] }}</p>
                  }
                  <p class="pequeno texto-2 meta">
                    <span><span class="icono">person</span>{{ t['asignadoNombre'] || 'Sin asignar' }}</span>
                    @if (dias !== null) {
                      <span [class.rojo-texto]="dias < 0 && t['estado'] !== 'concluido'">
                        <span class="icono">event</span>{{ fechaCorta(t['fechaLimite']) }}{{ dias < 0 && t['estado'] !== 'concluido' ? ' (vencida)' : '' }}
                      </span>
                    }
                    <span><span class="icono">edit_note</span>{{ t['creadoPorNombre'] || t['creadoPor'] }}</span>
                  </p>
                  <footer>
                    <select class="control" [ngModel]="t['estado']" (ngModelChange)="cambiarEstado(t, $event)" aria-label="Estado">
                      @for (c of columnas; track c.estado) {
                        <option [value]="c.estado">{{ c.titulo }}</option>
                      }
                    </select>
                    @if (gestor() || t['creadoPor'] === yo()) {
                      <button class="btn btn-icono" type="button" (click)="editar(t)" title="Editar" aria-label="Editar"><span class="icono">edit</span></button>
                    }
                    @if (gestor()) {
                      <button class="btn btn-icono" type="button" (click)="eliminar(t)" title="Eliminar" aria-label="Eliminar"><span class="icono rojo-texto">delete</span></button>
                    }
                  </footer>
                </article>
              } @empty {
                <p class="vacia texto-2 pequeno">Nada aquí.</p>
              }
            </section>
          }
        </div>
      }
    </div>

    <app-modal [abierto]="modal()" [titulo]="titulo()" (cerrar)="modal.set(false)">
      <form id="form-tarea" #f="ngForm" class="formulario" (ngSubmit)="guardar(f.invalid)">
        <div class="campo completo">
          <label>Tipo</label>
          <div class="segmentado">
            <button type="button" [class.activo]="borrador.tipo === 'reporte'" (click)="borrador.tipo = 'reporte'"><span class="icono">campaign</span> Reporte</button>
            <button type="button" [class.activo]="borrador.tipo === 'tarea'" (click)="borrador.tipo = 'tarea'"><span class="icono">task_alt</span> Tarea</button>
          </div>
        </div>
        <div class="campo completo">
          <label for="t-titulo" class="requerido">{{ borrador.tipo === 'reporte' ? '¿Qué quieres reportar?' : 'Tarea' }}</label>
          <input id="t-titulo" name="titulo" [(ngModel)]="borrador.titulo" required minlength="2" maxlength="150"
            [placeholder]="borrador.tipo === 'reporte' ? 'Ej.: El micrófono 2 no funciona' : 'Ej.: Preparar el salón para el culto'" />
        </div>
        <div class="campo completo">
          <label for="t-desc">Detalle</label>
          <textarea id="t-desc" name="descripcion" [(ngModel)]="borrador.descripcion" maxlength="2000"></textarea>
        </div>
        <div class="campo">
          <label for="t-prioridad">Prioridad</label>
          <select id="t-prioridad" name="prioridad" [(ngModel)]="borrador.prioridad">
            <option value="alta">Alta</option>
            <option value="media">Media</option>
            <option value="baja">Baja</option>
          </select>
        </div>
        <div class="campo">
          <label for="t-fecha">Fecha límite</label>
          <input id="t-fecha" name="fechaLimite" type="date" [(ngModel)]="borrador.fechaLimite" />
        </div>
        <div class="campo">
          <label for="t-asignado">Asignar a</label>
          @if (gestor()) {
            <select id="t-asignado" name="asignadoA" [(ngModel)]="borrador.asignadoA">
              <option value="">— Sin asignar —</option>
              @for (u of asignables(); track u.id) {
                <option [value]="u.id">{{ u.nombre }}</option>
              }
            </select>
          } @else {
            <select id="t-asignado" name="asignadoA" [(ngModel)]="borrador.asignadoA">
              <option value="">— Sin asignar (lo verá quien gestiona las tareas) —</option>
              <option [value]="yo()">A mí</option>
            </select>
          }
        </div>
        <div class="campo">
          <label for="t-estado">Estado</label>
          <select id="t-estado" name="estado" [(ngModel)]="borrador.estado">
            @for (c of columnas; track c.estado) {
              <option [value]="c.estado">{{ c.titulo }}</option>
            }
          </select>
        </div>
      </form>
      <ng-container pie>
        <button class="btn" type="button" (click)="modal.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-tarea" [disabled]="guardando()"><span class="icono">save</span> Guardar</button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .tablero {
      display: grid;
      gap: 12px;
      align-items: start;
      @media (min-width: 900px) {
        grid-template-columns: repeat(3, 1fr);
      }
    }
    .columna {
      background: var(--superficie-2);
      border: 1px solid var(--borde);
      border-radius: 14px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-height: 120px;
      h2 {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: 2px 4px 4px;
        font-size: 0.95rem;
      }
      .cuenta {
        margin-left: auto;
        font-size: 0.8rem;
        color: var(--texto-2);
        font-weight: 600;
      }
      &[data-estado='en_progreso'] h2 .icono {
        color: var(--aviso);
      }
      &[data-estado='concluido'] h2 .icono {
        color: var(--exito);
      }
    }
    .tarea {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 12px;
      .insignias {
        display: flex;
        gap: 4px;
      }
      .titulo {
        line-height: 1.3;
      }
      .descripcion {
        margin: 0;
        white-space: pre-line;
        display: -webkit-box;
        -webkit-line-clamp: 4;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .meta {
        margin: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
        .icono {
          font-size: 15px;
          vertical-align: -3px;
          margin-right: 2px;
        }
      }
      footer {
        display: flex;
        gap: 4px;
        align-items: center;
        select {
          flex: 1;
        }
      }
    }
    .vacia {
      text-align: center;
      margin: 12px 0;
    }
  `,
})
export class Tareas {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  private auth = inject(AuthService);
  readonly fechaCorta = fechaCorta;
  readonly diasHasta = diasHasta;
  readonly columnas = COLUMNAS;

  readonly gestor = computed(() => this.auth.puede('tareas'));
  readonly yo = computed(() => this.auth.usuario()?.email ?? '');
  readonly tareas = signal<Registro[]>([]);
  readonly asignables = signal<{ id: string; nombre: string }[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly modal = signal(false);
  readonly busqueda = signal('');
  readonly vista = signal<'mias' | 'creadas' | 'todas'>(this.auth.puede('tareas') ? 'todas' : 'mias');
  readonly filtroPersona = signal('');
  borrador: Borrador = this.vacio('tarea');

  readonly titulo = computed(() => (this.modal() ? (this.borrador.id ? 'Editar' : this.borrador.tipo === 'reporte' ? 'Nuevo reporte' : 'Nueva tarea') : ''));

  readonly porEstado = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    const yo = this.yo();
    const persona = this.filtroPersona();
    const r: Record<Estado, Registro[]> = { por_hacer: [], en_progreso: [], concluido: [] };
    for (const t of this.tareas()) {
      if (this.vista() === 'mias' && t['asignadoA'] !== yo) continue;
      if (this.vista() === 'creadas' && t['creadoPor'] !== yo) continue;
      if (persona && (persona === '-' ? !!t['asignadoA'] : t['asignadoA'] !== persona)) continue;
      if (q && !`${t['titulo']} ${t['descripcion']} ${t['asignadoNombre']}`.toLowerCase().includes(q)) continue;
      (r[t['estado'] as Estado] ?? r.por_hacer).push(t);
    }
    // Primero las de prioridad alta y las que vencen antes.
    const peso = (t: Registro) => ({ alta: 0, media: 1, baja: 2 })[String(t['prioridad'])] ?? 1;
    for (const k of Object.keys(r) as Estado[]) {
      r[k].sort((a, b) => peso(a) - peso(b) || String(a['fechaLimite'] || '9999').localeCompare(String(b['fechaLimite'] || '9999')));
    }
    return r;
  });

  constructor() {
    this.cargar();
    if (this.gestor()) {
      this.api
        .get<{ id: string; nombre: string }[]>('tareas/asignables')
        .then((l) => this.asignables.set(l))
        .catch(() => {});
    }
  }

  prioridad(p: unknown) {
    return PRIORIDADES[String(p)] ?? PRIORIDADES['media'];
  }

  async cargar() {
    this.cargando.set(true);
    try {
      this.tareas.set(await this.api.get<Registro[]>('tareas'));
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private vacio(tipo: 'tarea' | 'reporte'): Borrador {
    return { titulo: '', descripcion: '', tipo, prioridad: 'media', asignadoA: '', fechaLimite: '', estado: 'por_hacer' };
  }

  nuevo(tipo: 'tarea' | 'reporte') {
    this.borrador = this.vacio(tipo);
    // Sin permiso de gestión, una tarea propia se asigna a uno mismo; un reporte queda sin asignar.
    if (tipo === 'tarea' && !this.gestor()) this.borrador.asignadoA = this.yo();
    this.modal.set(true);
  }

  editar(t: Registro) {
    this.borrador = {
      id: t.id,
      titulo: String(t['titulo'] ?? ''),
      descripcion: String(t['descripcion'] ?? ''),
      tipo: t['tipo'] === 'reporte' ? 'reporte' : 'tarea',
      prioridad: (t['prioridad'] as Borrador['prioridad']) ?? 'media',
      asignadoA: String(t['asignadoA'] ?? ''),
      fechaLimite: String(t['fechaLimite'] ?? ''),
      estado: (t['estado'] as Estado) ?? 'por_hacer',
    };
    this.modal.set(true);
  }

  async guardar(invalido: boolean | null) {
    if (invalido) {
      this.notif.error('Escribe un título');
      return;
    }
    const { id, ...datos } = this.borrador;
    this.guardando.set(true);
    try {
      if (id) await this.api.put(`tareas/${id}`, datos);
      else await this.api.post('tareas', datos);
      this.notif.exito(datos.tipo === 'reporte' && !id ? 'Reporte enviado' : 'Tarea guardada');
      this.modal.set(false);
      await Promise.all([this.cargar(), this.auth.cargarTareas()]);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstado(t: Registro, estado: Estado) {
    try {
      const r = await this.api.patch<Registro>(`tareas/${t.id}/estado`, { estado });
      this.tareas.update((l) => l.map((x) => (x.id === t.id ? r : x)));
      if (estado === 'concluido') this.notif.exito('¡Tarea concluida!');
      this.auth.cargarTareas();
    } catch (e) {
      this.notif.error(mensajeError(e));
      await this.cargar();
    }
  }

  async eliminar(t: Registro) {
    if (!this.notif.confirmar(`¿Eliminar "${t['titulo']}"? Esta acción no se puede deshacer.`)) return;
    try {
      await this.api.borrar(`tareas/${t.id}`);
      this.tareas.update((l) => l.filter((x) => x.id !== t.id));
      this.notif.exito('Eliminada');
      this.auth.cargarTareas();
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }
}
