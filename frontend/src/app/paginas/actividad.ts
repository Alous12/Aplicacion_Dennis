import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { NotificacionesService } from '../core/notificaciones.service';
import { descargarCSV } from '../core/utilidades';

/** Lo que envía el servidor: ya traducido, sin códigos ni datos internos (ver backend/src/lib/actividad.ts). */
interface ActividadVisible {
  id: string;
  fecha: string | null;
  accion: string;
  usuario: string;
  correo: string;
  donde: string;
  resumen: string;
  detalles: { etiqueta: string; valor: string }[];
}

const ACCIONES: Record<string, { etiqueta: string; color: string }> = {
  eliminar: { etiqueta: 'Eliminó un registro', color: 'rojo' },
  'confirmar-conteo': { etiqueta: 'Confirmó un conteo', color: 'verde' },
  'reabrir-conteo': { etiqueta: 'Reabrió un conteo', color: 'ambar' },
  permisos_usuario: { etiqueta: 'Cambió permisos', color: 'morado' },
  crear_usuario: { etiqueta: 'Creó una cuenta', color: 'azul' },
  estado_usuario: { etiqueta: 'Cambió estado de cuenta', color: 'ambar' },
  restablecer_password: { etiqueta: 'Restableció contraseña', color: 'ambar' },
  cambiar_password: { etiqueta: 'Cambió su contraseña', color: 'gris' },
  cerrar_sesiones: { etiqueta: 'Cerró sus sesiones', color: 'gris' },
  cuenta_bloqueada: { etiqueta: 'Cuenta bloqueada (intentos fallidos)', color: 'rojo' },
};

/** Registro de actividad sensible (solo administrador): quién eliminó o cambió qué y cuándo. */
@Component({
  selector: 'app-actividad',
  imports: [FormsModule],
  host: { style: '--modulo: var(--c-admin)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">history</span>Registro de actividad</h1>
          <p>Quién eliminó o cambió algo importante, y cuándo: registros eliminados, conteos confirmados, permisos y cuentas.</p>
        </div>
        <div class="acciones">
          <button class="btn" type="button" (click)="exportar()" [disabled]="!filtrados().length"><span class="icono">download</span> CSV</button>
          <button class="btn" type="button" (click)="cargar()"><span class="icono">refresh</span> Actualizar</button>
        </div>
      </div>

      <div class="barra-filtros">
        <div class="buscador campo">
          <span class="icono">search</span>
          <input type="search" placeholder="Buscar usuario, registro…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
        <select class="control" [ngModel]="filtroAccion()" (ngModelChange)="filtroAccion.set($event)" aria-label="Acción">
          <option value="">Todas las acciones</option>
          @for (a of acciones; track a.valor) {
            <option [value]="a.valor">{{ a.etiqueta }}</option>
          }
        </select>
      </div>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else if (!filtrados().length) {
        <div class="tarjeta vacio-estado"><span class="icono">history</span>No hay actividad registrada.</div>
      } @else {
        <div class="tabla-contenedor">
          <table class="tabla">
            <thead>
              <tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Dónde</th><th>Detalle</th></tr>
            </thead>
            <tbody>
              @for (a of filtrados(); track a.id) {
                <tr>
                  <td data-label="Fecha">{{ fechaHora(a.fecha) }}</td>
                  <td class="principal" data-label="Usuario" [title]="a.correo">{{ a.usuario }}</td>
                  <td data-label="Acción"><span class="insignia" [class]="accion(a.accion).color">{{ accion(a.accion).etiqueta }}</span></td>
                  <td data-label="Dónde">{{ a.donde }}</td>
                  <td class="detalle" data-label="Detalle">
                    {{ a.resumen }}
                    @if (a.detalles.length) {
                      <details>
                        <summary>Ver detalle</summary>
                        <dl>
                          @for (d of a.detalles; track d.etiqueta) {
                            <div><dt>{{ d.etiqueta }}</dt><dd>{{ d.valor }}</dd></div>
                          }
                        </dl>
                      </details>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
  styles: `
    .detalle { min-width: 260px; }
    summary {
      width: fit-content;
      padding: 6px 0;
      color: var(--primario);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
    }
    dl {
      max-width: 460px;
      margin: 4px 0;
      padding: 4px 12px;
      background: var(--superficie-2);
      border: 1px solid var(--borde);
      border-radius: 10px;
      text-align: left;
    }
    dl div {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      gap: 10px;
      padding: 7px 0;
      font-size: 0.85rem;
    }
    dl div + div { border-top: 1px solid var(--borde); }
    dt { color: var(--texto-2); }
    dd { margin: 0; font-weight: 600; white-space: pre-line; overflow-wrap: anywhere; }
    @media (max-width: 760px) {
      td.detalle { display: block; min-width: 0; text-align: left; }
      td.detalle::before { display: block; margin-bottom: 4px; }
      dl { max-width: none; }
    }
  `,
})
export class Actividad {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly acciones = Object.entries(ACCIONES).map(([valor, a]) => ({ valor, etiqueta: a.etiqueta }));

  readonly registros = signal<ActividadVisible[]>([]);
  readonly cargando = signal(true);
  readonly busqueda = signal('');
  readonly filtroAccion = signal('');

  readonly filtrados = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return this.registros().filter(
      (a) =>
        (!this.filtroAccion() || a.accion === this.filtroAccion()) &&
        (!q || [a.usuario, a.correo, a.donde, a.resumen, ...a.detalles.map((d) => d.valor)].join(' ').toLowerCase().includes(q)),
    );
  });

  constructor() {
    this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    try {
      this.registros.set(await this.api.get<ActividadVisible[]>('auditoria?limite=300'));
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  accion(a: string) {
    return ACCIONES[a] ?? { etiqueta: 'Otra acción', color: 'gris' };
  }

  fechaHora(iso: unknown) {
    return iso ? new Date(String(iso)).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '';
  }

  exportar() {
    descargarCSV('actividad.csv', [
      ['Fecha', 'Usuario', 'Correo', 'Acción', 'Dónde', 'Resumen', 'Detalle'],
      ...this.filtrados().map((a) => [
        this.fechaHora(a.fecha),
        a.usuario,
        a.correo,
        this.accion(a.accion).etiqueta,
        a.donde,
        a.resumen,
        a.detalles.map((d) => `${d.etiqueta}: ${d.valor.replaceAll('\n', ', ')}`).join('; '),
      ]),
    ]);
  }
}
