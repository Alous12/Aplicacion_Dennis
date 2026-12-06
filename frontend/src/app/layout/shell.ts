import { Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { ConfigService } from '../core/config.service';

interface ItemMenu {
  ruta: string;
  etiqueta: string;
  icono: string;
  color: string;
  /** Quién ve el enlace (por defecto, todos). */
  visible?: (auth: AuthService) => boolean;
  /** Marcar activo solo con la ruta exacta (cuando otra opción del menú cuelga de esta). */
  exacto?: boolean;
  /** Número a mostrar junto al enlace (p. ej. tareas pendientes). */
  contador?: (auth: AuthService) => number;
}

interface SeccionMenu {
  titulo: string;
  items: ItemMenu[];
}

const MENU: SeccionMenu[] = [
  {
    titulo: '',
    items: [{ ruta: '/inicio', etiqueta: 'Inicio', icono: 'home', color: 'var(--primario)' }],
  },
  {
    titulo: 'Gestión de iglesia',
    items: [
      {
        ruta: '/tareas',
        etiqueta: 'Tareas y reportes',
        icono: 'task_alt',
        color: 'var(--c-admin)',
        contador: (a) => a.tareas()?.pendientes ?? 0,
      },
    ],
  },
  {
    titulo: 'Miembros & Visitantes',
    items: [
      { ruta: '/personas', etiqueta: 'Personas', icono: 'groups', color: 'var(--c-miembros)' },
      { ruta: '/cumpleanos', etiqueta: 'Cumpleaños', icono: 'cake', color: 'var(--c-miembros)' },
      { ruta: '/hogares', etiqueta: 'Iglesias en el hogar', icono: 'cottage', color: 'var(--c-miembros)', exacto: true },
      {
        ruta: '/hogares/asistencia',
        etiqueta: 'Asistencia',
        icono: 'fact_check',
        color: 'var(--c-miembros)',
        visible: (a) => a.puede('miembros') || a.tieneHogar(),
      },
    ],
  },
  {
    titulo: 'Eventos & Cultos',
    items: [{ ruta: '/eventos', etiqueta: 'Calendario', icono: 'event', color: 'var(--c-eventos)' }],
  },
  {
    titulo: 'Ministerios & Voluntarios',
    items: [
      { ruta: '/ministerios', etiqueta: 'Ministerios', icono: 'volunteer_activism', color: 'var(--c-ministerios)' },
      { ruta: '/voluntarios', etiqueta: 'Voluntarios', icono: 'handshake', color: 'var(--c-ministerios)' },
    ],
  },
  {
    titulo: 'Gestión de Recursos',
    items: [{ ruta: '/recursos', etiqueta: 'Recursos', icono: 'inventory_2', color: 'var(--c-recursos)' }],
  },
  {
    titulo: 'Tesorería',
    items: [
      { ruta: '/tesoreria', etiqueta: 'Tesorería', icono: 'account_balance', color: 'var(--c-tesoreria)', visible: (a) => a.puede('tesoreria') },
      // Quien ve toda la Tesorería no necesita esta vista reducida.
      {
        ruta: '/mi-hogar',
        etiqueta: 'Ingresos de mi iglesia en el hogar',
        icono: 'savings',
        color: 'var(--c-tesoreria)',
        visible: (a) => a.tieneHogar() && !a.puede('tesoreria'),
      },
      {
        ruta: '/proveedores',
        etiqueta: 'Proveedores',
        icono: 'local_shipping',
        color: 'var(--c-tesoreria)',
        visible: (a) => a.puede(['tesoreria', 'ventas']),
      },
    ],
  },
  {
    titulo: 'Ventas',
    items: [
      { ruta: '/ventas', etiqueta: 'Ventas', icono: 'point_of_sale', color: 'var(--c-ventas)', exacto: true },
      { ruta: '/ventas/pedidos', etiqueta: 'Pedidos anticipados', icono: 'assignment', color: 'var(--c-ventas)' },
      { ruta: '/ventas/productos', etiqueta: 'Productos', icono: 'sell', color: 'var(--c-ventas)', visible: (a) => a.puede('ventas') },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      { ruta: '/usuarios', etiqueta: 'Usuarios', icono: 'manage_accounts', color: 'var(--c-admin)', visible: (a) => a.puede('usuarios') },
      { ruta: '/configuracion', etiqueta: 'Configuración', icono: 'settings', color: 'var(--c-admin)', visible: (a) => a.esAdmin() },
      { ruta: '/actividad', etiqueta: 'Registro de actividad', icono: 'history', color: 'var(--c-admin)', visible: (a) => a.esAdmin() },
    ],
  },
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header class="barra-superior">
      <button class="btn btn-icono" type="button" (click)="menuAbierto.set(true)" aria-label="Abrir menú">
        <span class="icono">menu</span>
      </button>
      <span class="marca-texto">{{ config.nombre() }}</span>
      @if (pendientes()) {
        <a class="campana" routerLink="/tareas" [attr.aria-label]="textoPendientes()" [title]="textoPendientes()">
          <span class="icono">notifications</span>
          <span class="burbuja">{{ pendientes() }}</span>
        </a>
      }
      <a class="avatar" routerLink="/perfil" [attr.aria-label]="'Perfil de ' + usuario()?.nombre">{{ iniciales() }}</a>
    </header>

    @if (menuAbierto()) {
      <div class="fondo-menu" (click)="menuAbierto.set(false)"></div>
    }

    <nav class="barra-lateral" [class.abierta]="menuAbierto()" aria-label="Menú principal">
      <div class="marca">
        @if (config.logo()) {
          <img class="logo" [src]="config.logo()" alt="" />
        } @else {
          <span class="icono">church</span>
        }
        <div>
          <strong>{{ config.nombre() }}</strong>
          <small>Gestión integral</small>
        </div>
      </div>

      <div class="secciones">
        @for (s of menu(); track s.titulo) {
          @if (s.titulo) {
            <div class="seccion-titulo">{{ s.titulo }}</div>
          }
          @for (i of s.items; track i.ruta) {
            <a
              [routerLink]="i.ruta"
              routerLinkActive="activo"
              [routerLinkActiveOptions]="{ exact: !!i.exacto }"
              [style.--color]="i.color"
              (click)="menuAbierto.set(false)"
            >
              <span class="icono">{{ i.icono }}</span>
              {{ i.etiqueta }}
              @if (i.contador && i.contador(auth)) {
                <span class="contador">{{ i.contador(auth) }}</span>
              }
            </a>
          }
        }
      </div>

      <div class="usuario">
        <a routerLink="/perfil" class="usuario-info" (click)="menuAbierto.set(false)">
          <span class="avatar">{{ iniciales() }}</span>
          <span>
            <strong>{{ usuario()?.nombre }}</strong>
            <small>{{ auth.rolTexto() }}</small>
          </span>
        </a>
        <button class="btn btn-icono" type="button" (click)="auth.logout()" title="Cerrar sesión" aria-label="Cerrar sesión">
          <span class="icono">logout</span>
        </button>
      </div>
      @if (pendientes()) {
        <a class="aviso-tareas" routerLink="/tareas" (click)="menuAbierto.set(false)" [class.urgente]="vencidas() > 0">
          <span class="icono">notifications_active</span>
          <span>
            {{ textoPendientes() }}
            @if (vencidas()) {
              <small>{{ vencidas() }} vencida(s)</small>
            }
          </span>
        </a>
      }
    </nav>

    <main class="contenido">
      <router-outlet />
    </main>
  `,
  styles: `
    :host {
      display: block;
      min-height: 100dvh;
    }
    .barra-superior {
      position: sticky;
      top: 0;
      z-index: 30;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      padding-top: max(8px, env(safe-area-inset-top));
      background: var(--primario);
      color: #fff;
      .btn-icono {
        color: #fff;
        &:hover {
          background: rgba(255, 255, 255, 0.12);
        }
      }
      .marca-texto {
        flex: 1;
        font-weight: 700;
        font-size: 1.05rem;
      }
    }
    .avatar {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      display: inline-grid;
      place-items: center;
      background: #fff;
      color: var(--primario);
      font-weight: 700;
      font-size: 0.85rem;
      text-decoration: none;
      flex-shrink: 0;
    }
    .fondo-menu {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      z-index: 39;
    }
    .barra-lateral {
      position: fixed;
      inset: 0 auto 0 0;
      width: min(290px, 86vw);
      z-index: 40;
      background: var(--superficie);
      border-right: 1px solid var(--borde);
      display: flex;
      flex-direction: column;
      transform: translateX(-100%);
      transition: transform 0.22s ease;
      padding-top: env(safe-area-inset-top);
      &.abierta {
        transform: none;
        box-shadow: var(--sombra-alta);
      }
    }
    .marca {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 16px;
      border-bottom: 1px solid var(--borde);
      .icono {
        font-size: 32px;
        color: var(--primario);
      }
      .logo {
        width: 40px;
        height: 40px;
        object-fit: contain;
        border-radius: 8px;
        flex-shrink: 0;
      }
      strong {
        display: block;
      }
      small {
        color: var(--texto-2);
      }
    }
    .secciones {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
    }
    .seccion-titulo {
      font-size: 0.7rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      font-weight: 700;
      color: var(--texto-2);
      padding: 14px 12px 4px;
    }
    .secciones a {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      color: var(--texto);
      text-decoration: none;
      font-weight: 500;
      min-height: 44px;
      .icono {
        color: var(--color);
      }
      &:hover {
        background: var(--superficie-2);
      }
      &.activo {
        background: color-mix(in srgb, var(--color) 12%, transparent);
        color: var(--color);
        font-weight: 700;
      }
    }
    .aviso-tareas {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 12px max(12px, env(safe-area-inset-bottom));
      padding: 8px 10px;
      border-radius: 10px;
      background: #fff7e6;
      color: #8a5300;
      font-size: 0.85rem;
      font-weight: 600;
      text-decoration: none;
      .icono {
        font-size: 20px;
      }
      small {
        display: block;
        font-weight: 500;
      }
      &.urgente {
        background: #fdecec;
        color: #a32020;
      }
    }
    .secciones a .contador {
      margin-left: auto;
      min-width: 22px;
      height: 22px;
      padding: 0 6px;
      border-radius: 11px;
      background: #d97706;
      color: #fff;
      font-size: 0.75rem;
      font-weight: 700;
      display: inline-grid;
      place-items: center;
    }
    .campana {
      position: relative;
      color: #fff;
      display: inline-grid;
      place-items: center;
      width: 40px;
      height: 40px;
      .burbuja {
        position: absolute;
        top: 2px;
        right: 0;
        min-width: 18px;
        height: 18px;
        padding: 0 4px;
        border-radius: 9px;
        background: #f59e0b;
        color: #1b2533;
        font-size: 0.7rem;
        font-weight: 700;
        display: grid;
        place-items: center;
      }
    }
    .usuario {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px;
      padding-bottom: max(12px, env(safe-area-inset-bottom));
      border-top: 1px solid var(--borde);
      .avatar {
        background: var(--primario);
        color: #fff;
      }
    }
    .usuario-info {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      color: inherit;
      text-decoration: none;
      strong,
      small {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      small {
        color: var(--texto-2);
      }
    }
    @media (min-width: 1024px) {
      .barra-superior,
      .fondo-menu {
        display: none;
      }
      .barra-lateral {
        transform: none;
        width: 260px;
      }
      .contenido {
        margin-left: 260px;
      }
    }
  `,
})
export class Shell {
  readonly auth = inject(AuthService);
  readonly usuario = this.auth.usuario;
  readonly menuAbierto = signal(false);
  readonly config = inject(ConfigService);

  readonly menu = computed(() => {
    this.auth.usuario(); // se recalcula cuando cambian los permisos
    const ve = (i: ItemMenu) => !i.visible || i.visible(this.auth);
    return MENU.map((s) => ({ ...s, items: s.items.filter(ve) })).filter((s) => s.items.length);
  });

  readonly pendientes = computed(() => this.auth.tareas()?.pendientes ?? 0);
  readonly vencidas = computed(() => this.auth.tareas()?.vencidas ?? 0);
  /** "Tienes 2 tareas pendientes" (aviso debajo del nombre). */
  readonly textoPendientes = computed(() => {
    const n = this.pendientes();
    return n === 1 ? 'Tienes 1 tarea pendiente' : `Tienes ${n} tareas pendientes`;
  });
  private ultimaCarga = 0;

  readonly iniciales = computed(() =>
    (this.usuario()?.nombre ?? '?')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join(''),
  );

  constructor() {
    // Trae categoría, permisos e iglesia en el hogar actualizados (si el admin los cambió, el menú se ajusta).
    this.auth.refrescar();
    this.cargarTareas();
    // Cierra el menú al navegar (por ejemplo con el botón atrás del teléfono) y actualiza el aviso de tareas.
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        this.menuAbierto.set(false);
        this.cargarTareas();
      });
  }

  /** Como mucho una vez por minuto. */
  private cargarTareas() {
    if (Date.now() - this.ultimaCarga < 60_000) return;
    this.ultimaCarga = Date.now();
    this.auth.cargarTareas();
  }
}
