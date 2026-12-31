import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { ConfigService } from '../core/config.service';
import { TemaService } from '../core/tema.service';
import { Logo } from '../shared/logo';

interface ItemMenu {
  ruta: string;
  etiqueta: string;
  /** Nombre corto para el riel de la tableta. */
  corto: string;
  icono: string;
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
    items: [{ ruta: '/inicio', etiqueta: 'Inicio', corto: 'Inicio', icono: 'home' }],
  },
  {
    titulo: 'Gestión de iglesia',
    items: [
      {
        ruta: '/tareas',
        etiqueta: 'Tareas y reportes',
        corto: 'Tareas',
        icono: 'task_alt',
        contador: (a) => a.tareas()?.pendientes ?? 0,
      },
    ],
  },
  {
    titulo: 'Miembros & Visitantes',
    items: [
      { ruta: '/personas', etiqueta: 'Personas', corto: 'Personas', icono: 'group' },
      { ruta: '/cumpleanos', etiqueta: 'Cumpleaños', corto: 'Cumple', icono: 'cake' },
      { ruta: '/hogares', etiqueta: 'Iglesias en el hogar', corto: 'Hogares', icono: 'cottage', exacto: true },
      {
        ruta: '/hogares/asistencia',
        etiqueta: 'Asistencia',
        corto: 'Asistencia',
        icono: 'how_to_reg',
        visible: (a) => a.puede('miembros') || a.tieneHogar(),
      },
    ],
  },
  {
    titulo: 'Eventos & Cultos',
    items: [{ ruta: '/eventos', etiqueta: 'Calendario', corto: 'Eventos', icono: 'event' }],
  },
  {
    titulo: 'Ministerios',
    items: [{ ruta: '/ministerios', etiqueta: 'Ministerios', corto: 'Ministerio', icono: 'volunteer_activism' }],
  },
  {
    titulo: 'Gestión de Recursos',
    items: [{ ruta: '/recursos', etiqueta: 'Recursos', corto: 'Recursos', icono: 'inventory_2' }],
  },
  {
    titulo: 'Tesorería',
    items: [
      { ruta: '/tesoreria', etiqueta: 'Tesorería', corto: 'Tesorería', icono: 'account_balance', visible: (a) => a.puede('tesoreria') },
      // Quien ve toda la Tesorería no necesita esta vista reducida.
      {
        ruta: '/mi-hogar',
        etiqueta: 'Ingresos de mi iglesia en el hogar',
        corto: 'Mi hogar',
        icono: 'savings',
        visible: (a) => a.tieneHogar() && !a.puede('tesoreria'),
      },
      {
        ruta: '/proveedores',
        etiqueta: 'Proveedores',
        corto: 'Proveed.',
        icono: 'local_shipping',
        visible: (a) => a.puede(['tesoreria', 'ventas']),
      },
    ],
  },
  {
    titulo: 'Ventas',
    items: [
      { ruta: '/ventas', etiqueta: 'Ventas', corto: 'Ventas', icono: 'point_of_sale', exacto: true },
      { ruta: '/ventas/pedidos', etiqueta: 'Pedidos anticipados', corto: 'Pedidos', icono: 'receipt_long' },
      { ruta: '/ventas/productos', etiqueta: 'Productos', corto: 'Productos', icono: 'sell', visible: (a) => a.puede('ventas') },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      { ruta: '/usuarios', etiqueta: 'Usuarios', corto: 'Usuarios', icono: 'manage_accounts', visible: (a) => a.puede('usuarios') },
      { ruta: '/configuracion', etiqueta: 'Configuración', corto: 'Ajustes', icono: 'settings', visible: (a) => a.esAdmin() },
      { ruta: '/actividad', etiqueta: 'Registro de actividad', corto: 'Actividad', icono: 'history', visible: (a) => a.esAdmin() },
    ],
  },
];

/** Navegación inferior del teléfono (mismos nombres y orden que el menú). */
const NAV_INFERIOR = [
  { ruta: '/inicio', etiqueta: 'Inicio', icono: 'home', exacto: false },
  { ruta: '/personas', etiqueta: 'Personas', icono: 'group', exacto: false },
  { ruta: '/eventos', etiqueta: 'Eventos', icono: 'event', exacto: false },
  { ruta: '/ventas', etiqueta: 'Vender', icono: 'point_of_sale', exacto: true },
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Logo],
  template: `
    @if (menuAbierto()) {
      <div class="fondo-menu" (click)="menuAbierto.set(false)"></div>
    }

    <nav class="barra-lateral" [class.abierta]="menuAbierto()" aria-label="Menú principal">
      <div class="marca">
        <button class="btn-riel" type="button" (click)="menuAbierto.set(true)" aria-label="Abrir menú" title="Abrir menú">
          <span class="icono">menu</span>
        </button>
        <app-logo [tam]="30" />
        <div class="marca-texto" aria-hidden="true">
          <strong class="h">{{ config.nombre() }}</strong>
          <small>Gestión integral</small>
        </div>
        <button class="cerrar-menu" type="button" (click)="menuAbierto.set(false)" aria-label="Cerrar menú">
          <span class="icono">close</span>
        </button>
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
              #rla="routerLinkActive"
              [attr.aria-current]="rla.isActive ? 'page' : null"
              [routerLinkActiveOptions]="{ exact: !!i.exacto }"
              [title]="i.etiqueta"
              (click)="menuAbierto.set(false)"
            >
              <span class="icono">{{ i.icono }}</span>
              <span class="etiqueta">{{ i.etiqueta }}</span>
              <span class="corto" aria-hidden="true">{{ i.corto }}</span>
              @if (i.contador && i.contador(auth)) {
                <span class="contador">{{ i.contador(auth) }}</span>
              }
            </a>
          }
        }
      </div>

      <div class="usuario">
        <a routerLink="/perfil" class="usuario-info" (click)="menuAbierto.set(false)" title="Mi perfil">
          <span class="avatar-iniciales grande">{{ iniciales() }}</span>
          <span class="usuario-texto">
            <strong>{{ usuario()?.nombre }}</strong>
            <small>{{ auth.rolTexto() }}</small>
          </span>
        </a>
        <button class="btn btn-icono tema-menu" type="button" (click)="tema.alternar()" [attr.aria-label]="tema.etiqueta()" [title]="tema.etiqueta()">
          <span class="icono">{{ tema.tema() === 'oscuro' ? 'light_mode' : 'dark_mode' }}</span>
        </button>
        <button class="btn btn-icono" type="button" (click)="auth.logout()" title="Cerrar sesión" aria-label="Cerrar sesión">
          <span class="icono">logout</span>
        </button>
      </div>
    </nav>

    <div class="columna">
      <header class="barra-superior">
        <button class="btn btn-icono hamburguesa" type="button" (click)="menuAbierto.set(true)" aria-label="Abrir menú">
          <span class="icono">menu</span>
        </button>
        <app-logo class="logo-movil" [tam]="26" />
        <span class="titulo-ruta">{{ titulo() }}</span>
        <button class="btn btn-icono tema-barra" type="button" (click)="tema.alternar()" [attr.aria-label]="tema.etiqueta()" [title]="tema.etiqueta()">
          <span class="icono">{{ tema.tema() === 'oscuro' ? 'light_mode' : 'dark_mode' }}</span>
        </button>
        <a class="btn btn-icono campana" routerLink="/tareas" [attr.aria-label]="textoCampana()" [title]="textoCampana()">
          <span class="icono">notifications</span>
          @if (pendientes()) {
            <span class="burbuja">{{ pendientes() }}</span>
          }
        </a>
        <a class="avatar-iniciales avatar" routerLink="/perfil" [attr.aria-label]="'Perfil de ' + usuario()?.nombre" title="Mi perfil">{{ iniciales() }}</a>
      </header>

      <main class="contenido">
        <router-outlet />
      </main>
    </div>

    <nav class="nav-inferior" aria-label="Navegación principal">
      @for (n of navInferior; track n.ruta) {
        <a
          [routerLink]="n.ruta"
          routerLinkActive="activo"
          #rlaInf="routerLinkActive"
          [attr.aria-current]="rlaInf.isActive ? 'page' : null"
          [routerLinkActiveOptions]="{ exact: n.exacto }"
        >
          <span class="pastilla"><span class="icono">{{ n.icono }}</span></span>
          {{ n.etiqueta }}
        </a>
      }
      <button type="button" [class.activo]="menuAbierto()" (click)="menuAbierto.set(true)" aria-label="Más opciones del menú">
        <span class="pastilla"><span class="icono">menu</span></span>
        Más
      </button>
    </nav>
  `,
  styles: `
    :host {
      display: block;
      min-height: 100dvh;
    }

    /* ───────── Barra lateral (teléfono: panel que se abre; tableta: riel; escritorio: fija) ───────── */
    .fondo-menu {
      position: fixed;
      inset: 0;
      background: var(--scrim);
      z-index: 39;
      animation: aparecer 0.15s ease-out;
    }
    .barra-lateral {
      position: fixed;
      inset: 0 auto 0 0;
      width: min(312px, 88vw);
      z-index: 40;
      background: var(--superficie);
      display: flex;
      flex-direction: column;
      transform: translateX(-105%);
      transition: transform 0.22s ease;
      border-radius: 0 16px 16px 0;
      overflow: hidden;
      padding-top: env(safe-area-inset-top);
      &.abierta {
        transform: none;
        box-shadow: var(--sombra-alta);
      }
    }
    .marca {
      flex: none;
      margin: 12px;
      min-height: 64px;
      border-radius: 12px;
      background: var(--degradado);
      color: #fff;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 4px 0 16px;
      app-logo {
        color: #fff;
      }
    }
    .marca-texto {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      line-height: 1.1;
      strong {
        /* Hasta dos líneas: el nombre de la iglesia se lee completo */
        font-size: 15px;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        overflow: hidden;
        overflow-wrap: anywhere;
      }
      small {
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.24em;
        text-transform: uppercase;
        margin-top: 4px;
        opacity: 0.92;
      }
    }
    .cerrar-menu,
    .btn-riel {
      flex: none;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: #fff;
      display: grid;
      place-items: center;
      cursor: pointer;
      &:hover {
        background: rgba(255, 255, 255, 0.14);
      }
    }
    .btn-riel {
      display: none;
    }
    .secciones {
      flex: 1;
      overflow-y: auto;
      padding: 0 12px 12px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      scrollbar-width: thin;
    }
    .seccion-titulo {
      font-size: 13px;
      font-weight: 600;
      color: var(--texto-2);
      padding: 14px 12px 6px;
    }
    .secciones a {
      position: relative;
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 44px;
      padding: 6px 12px;
      border-radius: 8px;
      color: var(--texto);
      text-decoration: none;
      font-size: 15px;
      line-height: 1.3;
      font-weight: 500;
      .icono {
        color: var(--texto-2);
        font-size: 20px;
      }
      .etiqueta {
        flex: 1;
      }
      .corto {
        display: none;
      }
      &:hover {
        background: var(--superficie-2);
      }
      &.activo {
        background: var(--primario-claro);
        color: var(--primario);
        font-weight: 600;
        .icono {
          color: var(--primario);
        }
        &::before {
          content: '';
          position: absolute;
          left: 0;
          top: 10px;
          bottom: 10px;
          width: 3px;
          border-radius: 0 3px 3px 0;
          background: var(--primario);
        }
      }
    }
    .contador {
      min-width: 22px;
      height: 20px;
      padding: 0 6px;
      border-radius: 999px;
      background: var(--primario);
      color: var(--sobre-primario);
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      display: inline-grid;
      place-items: center;
    }
    .usuario {
      flex: none;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 12px 12px 12px 16px;
      padding-bottom: max(12px, env(safe-area-inset-bottom));
      border-top: 1px solid var(--borde);
    }
    .usuario-info {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
      color: inherit;
      text-decoration: none;
      border-radius: 8px;
      strong,
      small {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      strong {
        font-size: 14px;
        font-weight: 600;
      }
      small {
        font-size: 12px;
        color: var(--texto-2);
      }
    }
    .usuario-texto {
      min-width: 0;
    }
    .avatar-iniciales.grande {
      width: 36px;
      height: 36px;
      font-size: 13px;
    }

    /* ───────── Barra superior ───────── */
    .barra-superior {
      position: sticky;
      top: 0;
      z-index: 30;
      display: flex;
      align-items: center;
      gap: 2px;
      height: calc(56px + env(safe-area-inset-top));
      padding: env(safe-area-inset-top) 8px 0 4px;
      background: var(--superficie);
      border-bottom: 1px solid var(--borde);
    }
    .hamburguesa {
      color: var(--texto);
    }
    .logo-movil {
      color: var(--primario);
      margin-left: 2px;
    }
    .titulo-ruta {
      flex: 1;
      min-width: 0;
      margin-left: 10px;
      font-size: 17px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tema-barra {
      display: none;
    }
    .campana {
      position: relative;
      .burbuja {
        position: absolute;
        top: 5px;
        right: 4px;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--peligro);
        color: var(--superficie);
        border: 2px solid var(--superficie);
        font-size: 11px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        display: grid;
        place-items: center;
        line-height: 1;
      }
    }
    .avatar {
      margin-left: 4px;
      text-decoration: none;
    }

    /* ───────── Navegación inferior (teléfono) ───────── */
    .contenido {
      padding-bottom: calc(64px + env(safe-area-inset-bottom));
    }
    .nav-inferior {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 35;
      height: calc(64px + env(safe-area-inset-bottom));
      padding: 0 4px env(safe-area-inset-bottom);
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      background: var(--superficie);
      border-top: 1px solid var(--borde);
      a,
      button {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-width: 0;
        border: 0;
        background: transparent;
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        color: var(--texto-2);
        text-decoration: none;
        cursor: pointer;
      }
      .pastilla {
        width: 56px;
        height: 28px;
        border-radius: 999px;
        display: grid;
        place-items: center;
        transition: background 0.15s;
      }
      .activo {
        color: var(--primario);
        font-weight: 600;
        .pastilla {
          background: var(--primario-claro);
        }
      }
    }

    /* ───────── Tableta (768–1023): riel de 72 px que se expande ───────── */
    @media (min-width: 768px) {
      .nav-inferior,
      .hamburguesa,
      .logo-movil {
        display: none;
      }
      .contenido {
        padding-bottom: 0;
      }
      .tema-barra {
        display: inline-flex;
      }
      .tema-menu {
        display: none;
      }
      .barra-superior {
        padding: 0 24px;
        gap: 4px;
        background: color-mix(in srgb, var(--fondo) 88%, transparent);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
      }
      .titulo-ruta {
        margin-left: 0;
        font-size: 15px;
      }
      .campana .burbuja {
        border-color: var(--fondo);
      }
      .avatar {
        margin-left: 8px;
      }
      .barra-lateral {
        border-radius: 0;
        border-right: 1px solid var(--borde);
      }
    }
    @media (min-width: 768px) and (max-width: 1023px) {
      .columna {
        margin-left: 72px;
      }
      .barra-lateral:not(.abierta) {
        transform: none;
        width: 72px;
        .marca {
          margin: 8px;
          padding: 0;
          min-height: 56px;
          justify-content: center;
          app-logo,
          .marca-texto,
          .cerrar-menu {
            display: none;
          }
        }
        .btn-riel {
          display: grid;
        }
        .secciones {
          padding: 0 6px 8px;
        }
        .seccion-titulo {
          height: 1px;
          padding: 0;
          margin: 6px 10px;
          background: var(--borde);
          font-size: 0;
        }
        .secciones a {
          flex-direction: column;
          justify-content: center;
          gap: 2px;
          min-height: 56px;
          padding: 6px 2px;
          font-size: 11px;
          text-align: center;
          .etiqueta {
            display: none;
          }
          .corto {
            display: block;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          &.activo::before {
            top: 14px;
            bottom: 14px;
          }
        }
        .contador {
          position: absolute;
          top: 4px;
          right: 8px;
          min-width: 18px;
          height: 18px;
          font-size: 11px;
          padding: 0 4px;
        }
        .usuario {
          justify-content: center;
          padding: 8px 0 max(8px, env(safe-area-inset-bottom));
          flex-direction: column;
          .usuario-info {
            flex: none;
          }
          .usuario-texto,
          .tema-menu {
            display: none;
          }
        }
      }
      .barra-lateral.abierta {
        width: 312px;
        box-shadow: var(--sombra-alta);
      }
    }

    /* ───────── Escritorio (≥1024): barra lateral fija de 256 px ───────── */
    @media (min-width: 1024px) {
      .fondo-menu,
      .cerrar-menu {
        display: none;
      }
      .barra-lateral {
        transform: none;
        width: 256px;
        box-shadow: none !important;
      }
      .secciones a {
        min-height: 40px;
        font-size: 14px;
      }
      .marca {
        padding-right: 16px;
      }
      .columna {
        margin-left: 256px;
      }
    }

    @keyframes aparecer {
      from {
        opacity: 0;
      }
    }
  `,
})
export class Shell {
  readonly auth = inject(AuthService);
  readonly usuario = this.auth.usuario;
  readonly menuAbierto = signal(false);
  readonly config = inject(ConfigService);
  readonly tema = inject(TemaService);
  readonly navInferior = NAV_INFERIOR;
  private readonly router = inject(Router);

  readonly menu = computed(() => {
    this.auth.usuario(); // se recalcula cuando cambian los permisos
    const ve = (i: ItemMenu) => !i.visible || i.visible(this.auth);
    return MENU.map((s) => ({ ...s, items: s.items.filter(ve) })).filter((s) => s.items.length);
  });

  /** Título de la barra superior: la sección del menú en la que se está. */
  readonly titulo = signal('');

  readonly pendientes = computed(() => this.auth.tareas()?.pendientes ?? 0);
  readonly vencidas = computed(() => this.auth.tareas()?.vencidas ?? 0);
  readonly textoCampana = computed(() => {
    const n = this.pendientes();
    if (!n) return 'Tareas: sin pendientes';
    const v = this.vencidas();
    return `Tareas: ${n} pendiente${n === 1 ? '' : 's'}${v ? `, ${v} vencida${v === 1 ? '' : 's'}` : ''}`;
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
    this.actualizarTitulo();
    // Cierra el menú al navegar (por ejemplo con el botón atrás del teléfono) y actualiza el aviso de tareas.
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.menuAbierto.set(false);
      this.actualizarTitulo();
      this.cargarTareas();
    });
  }

  @HostListener('document:keydown.escape')
  alEscape() {
    this.menuAbierto.set(false);
  }

  private actualizarTitulo() {
    const url = this.router.url.split(/[?#]/)[0];
    const items = MENU.flatMap((s) => s.items);
    const coincide = items
      .filter((i) => url === i.ruta || url.startsWith(i.ruta + '/'))
      .sort((a, b) => b.ruta.length - a.ruta.length)[0];
    if (coincide) {
      this.titulo.set(coincide.etiqueta);
      return;
    }
    // Rutas fuera del menú (perfil, recibos…): el título de la ruta.
    let r: ActivatedRouteSnapshot | null = this.router.routerState.snapshot.root;
    let titulo = '';
    while (r) {
      if (typeof r.title === 'string' && r.title) titulo = r.title;
      r = r.firstChild;
    }
    this.titulo.set(titulo || this.config.nombre());
  }

  /** Como mucho una vez por minuto. */
  private cargarTareas() {
    if (Date.now() - this.ultimaCarga < 60_000) return;
    this.ultimaCarga = Date.now();
    this.auth.cargarTareas();
  }
}
