import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { nombreCompleto } from '../core/utilidades';
import { Modal } from '../shared/modal';

interface Borrador {
  ministerioId: string;
  personaId: string;
  funcion: string;
  /** Registrar a una persona nueva en lugar de elegir una existente. */
  nueva: boolean;
  nombre: string;
  apellido: string;
  telefono: string;
}

/**
 * Personas que sirven en cada ministerio (voluntarios activos).
 * Añadir o quitar servidores requiere el permiso "ministerios".
 */
@Component({
  selector: 'app-servidores',
  imports: [FormsModule, Modal],
  host: { style: '--modulo: var(--c-ministerios)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">groups</span>Servidores{{ ministerioActual() ? ' · ' + ministerioActual() : '' }}</h1>
          <p>Personas que sirven en cada ministerio de la iglesia.</p>
        </div>
        @if (gestor()) {
          <div class="acciones">
            <button class="btn btn-primario fab-movil" type="button" (click)="nuevo()" [disabled]="!ministerios().length">
              <span class="icono">person_add</span> Añadir servidor
            </button>
          </div>
        }
      </div>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else {
        <div class="barra-filtros">
          <select class="control" [ngModel]="ministerio()" (ngModelChange)="irA($event)" aria-label="Ministerio">
            <option value="">Todos los ministerios</option>
            @for (m of ministerios(); track m.id) {
              <option [value]="m.id">{{ m['nombre'] }}</option>
            }
          </select>
          <div class="buscador campo">
            <span class="icono">search</span>
            <input type="search" placeholder="Buscar persona o función…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
          </div>
        </div>

        @for (g of grupos(); track g.id) {
          <section class="tarjeta grupo">
            <h2 class="tarjeta-titulo">
              <span class="icono">volunteer_activism</span> {{ g.nombre }}
              <span class="cuenta texto-2">{{ g.servidores.length }} servidor{{ g.servidores.length === 1 ? '' : 'es' }}{{ g.requeridos ? ' de ' + g.requeridos + ' requeridos' : '' }}</span>
            </h2>
            <ul class="servidores">
              @for (s of g.servidores; track s.id) {
                <li>
                  <span class="avatar">{{ inicial(s.nombre) }}</span>
                  <span class="datos">
                    <strong>{{ s.nombre }}</strong>
                    <span class="pequeno texto-2">{{ s.funcion || 'Servidor' }}{{ s.telefono ? ' · ' + s.telefono : '' }}</span>
                  </span>
                  @if (gestor()) {
                    <button class="btn btn-icono" type="button" (click)="quitar(s.id, s.nombre, g.nombre)" title="Quitar del ministerio" aria-label="Quitar del ministerio">
                      <span class="icono rojo-texto">person_remove</span>
                    </button>
                  }
                </li>
              } @empty {
                <li class="texto-2 pequeno vacia">Nadie sirve aquí todavía.</li>
              }
            </ul>
            @if (gestor()) {
              <button class="btn btn-texto" type="button" (click)="nuevo(g.id)"><span class="icono">person_add</span> Añadir a {{ g.nombre }}</button>
            }
          </section>
        } @empty {
          <div class="vacio-estado">
            <span class="icono">groups</span>
            <p>Aún no hay ministerios registrados.</p>
          </div>
        }
      }
    </div>

    <app-modal [abierto]="modal()" titulo="Añadir servidor" (cerrar)="modal.set(false)">
      <form id="form-servidor" #f="ngForm" class="formulario" (ngSubmit)="guardar(f.invalid)">
        <div class="campo completo">
          <label for="s-ministerio" class="requerido">Ministerio</label>
          <select id="s-ministerio" name="ministerioId" [(ngModel)]="borrador.ministerioId" required>
            <option value="" disabled>— Elige —</option>
            @for (m of ministerios(); track m.id) {
              <option [value]="m.id">{{ m['nombre'] }}</option>
            }
          </select>
        </div>
        <div class="campo completo">
          <label>Persona</label>
          <div class="segmentado">
            <button type="button" [class.activo]="!borrador.nueva" (click)="borrador.nueva = false"><span class="icono">person_search</span> Ya registrada</button>
            <button type="button" [class.activo]="borrador.nueva" (click)="borrador.nueva = true"><span class="icono">person_add</span> Registrar nueva</button>
          </div>
        </div>
        @if (!borrador.nueva) {
          <div class="campo completo">
            <label for="s-persona" class="requerido">¿Quién sirve?</label>
            <select id="s-persona" name="personaId" [(ngModel)]="borrador.personaId" required>
              <option value="" disabled>— Elige una persona —</option>
              @for (p of personasDisponibles(); track p.id) {
                <option [value]="p.id">{{ p.nombre }}</option>
              }
            </select>
          </div>
        } @else {
          <div class="campo">
            <label for="s-nombre" class="requerido">Nombre</label>
            <input id="s-nombre" name="nombre" [(ngModel)]="borrador.nombre" required maxlength="80" />
          </div>
          <div class="campo">
            <label for="s-apellido">Apellido</label>
            <input id="s-apellido" name="apellido" [(ngModel)]="borrador.apellido" maxlength="80" />
          </div>
          <div class="campo">
            <label for="s-telefono">Teléfono</label>
            <input id="s-telefono" name="telefono" [(ngModel)]="borrador.telefono" maxlength="30" />
          </div>
        }
        <div class="campo" [class.completo]="!borrador.nueva">
          <label for="s-funcion">Función / rol</label>
          <input id="s-funcion" name="funcion" [(ngModel)]="borrador.funcion" maxlength="100" placeholder="Ej.: Guitarrista, ujier, maestra" />
        </div>
      </form>
      <ng-container pie>
        <button class="btn" type="button" (click)="modal.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-servidor" [disabled]="guardando()"><span class="icono">save</span> Guardar</button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .grupo {
      margin-bottom: 12px;
      .tarjeta-titulo { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .cuenta { margin-left: auto; font-size: 0.85rem; font-weight: 500; }
    }
    .servidores {
      list-style: none;
      margin: 0 0 6px;
      padding: 0;
      display: grid;
      gap: 6px;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      li {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border: 1px solid var(--borde);
        border-radius: 10px;
        background: var(--superficie-2);
      }
      .vacia { border-style: dashed; background: none; }
    }
    .avatar {
      flex: none;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-weight: 700;
      color: var(--primario);
      background: var(--primario-claro);
    }
    .datos {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
  `,
})
export class Servidores {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  private auth = inject(AuthService);
  private router = inject(Router);

  /** Id del ministerio (parámetro de la ruta), opcional. */
  readonly id = input<string>('');
  readonly gestor = computed(() => this.auth.puede('ministerios'));
  readonly ministerios = signal<Registro[]>([]);
  readonly personas = signal<Registro[]>([]);
  readonly voluntarios = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly modal = signal(false);
  readonly busqueda = signal('');
  borrador: Borrador = this.vacio('');

  readonly ministerio = computed(() => this.id() ?? '');
  readonly ministerioActual = computed(() =>
    String(this.ministerios().find((m) => m.id === this.ministerio())?.['nombre'] ?? ''),
  );

  /** Servidores (voluntarios activos) agrupados por ministerio. */
  readonly grupos = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    const personas = new Map(this.personas().map((p) => [p.id, p]));
    return this.ministerios()
      .filter((m) => !this.ministerio() || m.id === this.ministerio())
      .map((m) => ({
        id: m.id,
        nombre: String(m['nombre'] ?? ''),
        requeridos: Number(m['voluntariosRequeridos'] ?? 0),
        servidores: this.voluntarios()
          .filter((v) => v['ministerioId'] === m.id && v['estado'] === 'activo')
          .map((v) => {
            const p = personas.get(v['personaId']);
            return {
              id: v.id,
              nombre: nombreCompleto(p) || 'Persona eliminada',
              telefono: String(p?.['telefono'] ?? ''),
              funcion: String(v['funcion'] ?? ''),
            };
          })
          .filter((s) => !q || `${s.nombre} ${s.funcion}`.toLowerCase().includes(q))
          .sort((a, b) => a.nombre.localeCompare(b.nombre)),
      }));
  });

  /** Personas que aún no sirven en el ministerio elegido en el formulario (el borrador no es una señal). */
  personasDisponibles() {
    const ya = new Set(
      this.voluntarios()
        .filter((v) => v['ministerioId'] === this.borrador.ministerioId && v['estado'] === 'activo')
        .map((v) => v['personaId']),
    );
    return this.personas()
      .filter((p) => !ya.has(p.id))
      .map((p) => ({ id: p.id, nombre: nombreCompleto(p) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  constructor() {
    this.cargar();
  }

  inicial(nombre: string) {
    return (nombre.trim()[0] ?? '?').toUpperCase();
  }

  irA(id: string) {
    this.router.navigate(id ? ['/ministerios/servidores', id] : ['/ministerios/servidores']);
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const [ministerios, personas, voluntarios] = await Promise.all([
        this.api.listar('ministerios'),
        this.api.listar('personas'),
        this.api.listar('voluntarios'),
      ]);
      this.ministerios.set([...ministerios].sort((a, b) => String(a['nombre']).localeCompare(String(b['nombre']))));
      this.personas.set(personas);
      this.voluntarios.set(voluntarios);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private vacio(ministerioId: string): Borrador {
    return { ministerioId, personaId: '', funcion: '', nueva: false, nombre: '', apellido: '', telefono: '' };
  }

  nuevo(ministerioId = this.ministerio()) {
    this.borrador = this.vacio(ministerioId);
    this.modal.set(true);
  }

  async guardar(invalido: boolean | null) {
    if (invalido) {
      this.notif.error(this.borrador.nueva ? 'Elige el ministerio y escribe el nombre' : 'Elige el ministerio y la persona');
      return;
    }
    const b = this.borrador;
    this.guardando.set(true);
    try {
      let personaId = b.personaId;
      if (b.nueva) {
        const p = await this.api.crear('personas', { nombre: b.nombre, apellido: b.apellido, telefono: b.telefono, tipo: 'miembro' });
        personaId = p.id;
      }
      // Si ya estaba anotada en ese ministerio (p. ej. como solicitud), se activa en lugar de duplicarla.
      const previo = this.voluntarios().find((v) => v['ministerioId'] === b.ministerioId && v['personaId'] === personaId);
      if (previo) {
        const { id, creadoEn, actualizadoEn, creadoPor, actualizadoPor, ...resto } = previo;
        await this.api.actualizar('voluntarios', id, { ...resto, estado: 'activo', funcion: b.funcion || resto['funcion'] || '' });
      } else {
        await this.api.crear('voluntarios', { ministerioId: b.ministerioId, personaId, estado: 'activo', funcion: b.funcion });
      }
      this.notif.exito('Servidor añadido');
      this.modal.set(false);
      await this.cargar();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async quitar(id: string, nombre: string, ministerio: string) {
    if (!this.notif.confirmar(`¿Quitar a ${nombre} de ${ministerio}?`)) return;
    try {
      await this.api.eliminar('voluntarios', id);
      this.voluntarios.update((l) => l.filter((v) => v.id !== id));
      this.notif.exito('Quitado del ministerio');
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }
}
