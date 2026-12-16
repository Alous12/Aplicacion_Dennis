import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { descargarCSV } from '../core/utilidades';

const ACCIONES: Record<string, { etiqueta: string; color: string }> = {
  eliminar: { etiqueta: 'Eliminó un registro', color: 'rojo' },
  permisos_usuario: { etiqueta: 'Cambió permisos', color: 'morado' },
  crear_usuario: { etiqueta: 'Creó una cuenta', color: 'azul' },
  estado_usuario: { etiqueta: 'Cambió estado de cuenta', color: 'ambar' },
  restablecer_password: { etiqueta: 'Restableció contraseña', color: 'ambar' },
  cambiar_password: { etiqueta: 'Cambió su contraseña', color: 'gris' },
  cerrar_sesiones: { etiqueta: 'Cerró sus sesiones', color: 'gris' },
  cuenta_bloqueada: { etiqueta: 'Cuenta bloqueada (intentos fallidos)', color: 'rojo' },
};

const COLECCIONES: Record<string, string> = {
  usuarios: 'Usuarios',
  personas: 'Personas',
  celulas: 'Iglesias en el hogar',
  ingresos: 'Ingresos',
  egresos: 'Pagos',
  ventas: 'Ventas',
  pedidos: 'Pedidos',
  productos: 'Productos',
  presupuestos: 'Presupuesto',
  pagosRecurrentes: 'Pagos recurrentes',
  tareas: 'Tareas',
  proveedores: 'Proveedores',
  origenesIngreso: 'Orígenes de ingreso',
  tiposIngreso: 'Tipos de ingreso',
  necesidades: 'Necesidades',
  movimientosInventario: 'Movimientos de inventario',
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
          <p>Eliminaciones, cambios de permisos y cuentas, y bloqueos por contraseñas incorrectas. Los registros eliminados guardan una copia de sus datos.</p>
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
                  <td data-label="Fecha">{{ fechaHora(a['fecha']) }}</td>
                  <td class="principal" data-label="Usuario">{{ a['usuario'] }}</td>
                  <td data-label="Acción"><span class="insignia" [class]="accion(a['accion']).color">{{ accion(a['accion']).etiqueta }}</span></td>
                  <td data-label="Dónde">{{ coleccion(a['coleccion']) }}</td>
                  <td data-label="Detalle">
                    {{ a['descripcion'] || resumen(a) }}
                    @if (a['datos']) {
                      <details>
                        <summary class="pequeno">Ver datos</summary>
                        <pre>{{ json(a['datos']) }}</pre>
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
    pre {
      max-width: 420px;
      max-height: 240px;
      overflow: auto;
      font-size: 0.75rem;
      background: var(--superficie-2);
      border: 1px solid var(--borde);
      border-radius: 8px;
      padding: 8px;
      white-space: pre-wrap;
    }
  `,
})
export class Actividad {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly acciones = Object.entries(ACCIONES).map(([valor, a]) => ({ valor, etiqueta: a.etiqueta }));

  readonly registros = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly busqueda = signal('');
  readonly filtroAccion = signal('');

  readonly filtrados = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return this.registros().filter(
      (a) =>
        (!this.filtroAccion() || a['accion'] === this.filtroAccion()) &&
        (!q || `${a['usuario']} ${a['descripcion']} ${a['docId']} ${this.resumen(a)}`.toLowerCase().includes(q)),
    );
  });

  constructor() {
    this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    try {
      this.registros.set(await this.api.get<Registro[]>('auditoria?limite=300'));
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  accion(a: unknown) {
    return ACCIONES[String(a)] ?? { etiqueta: String(a), color: 'gris' };
  }

  coleccion(c: unknown) {
    return COLECCIONES[String(c)] ?? String(c ?? '');
  }

  /** Lo más reconocible del registro afectado (nombre, concepto, monto…). */
  resumen(a: Registro): string {
    const d = (a['datos'] ?? {}) as Record<string, unknown>;
    const nombre = d['nombre'] ?? d['titulo'] ?? d['concepto'] ?? d['cliente'] ?? d['producto'] ?? d['empresa'] ?? d['email'] ?? a['docId'];
    const monto = d['monto'] ?? d['total'];
    return [nombre, monto !== undefined ? `(${monto})` : '', d['fecha'] ?? ''].filter(Boolean).join(' ');
  }

  fechaHora(iso: unknown) {
    return iso ? new Date(String(iso)).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '';
  }

  json(v: unknown) {
    return JSON.stringify(v, null, 2);
  }

  exportar() {
    descargarCSV('actividad.csv', [
      ['Fecha', 'Usuario', 'Acción', 'Dónde', 'Detalle', 'IP'],
      ...this.filtrados().map((a) => [
        this.fechaHora(a['fecha']),
        String(a['usuario'] ?? ''),
        this.accion(a['accion']).etiqueta,
        this.coleccion(a['coleccion']),
        String(a['descripcion'] || this.resumen(a)),
        String(a['ip'] ?? ''),
      ]),
    ]);
  }
}
