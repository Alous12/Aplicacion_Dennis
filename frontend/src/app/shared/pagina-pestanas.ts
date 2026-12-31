import { Component, computed, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import type { Acceso } from '../core/permisos';
import type { Modulo } from './crud.config';
import { Deslizable } from './deslizable';

export interface Pestana {
  ruta: string;
  etiqueta: string;
  icono: string;
  /** Quién ve la pestaña (por defecto, todos). */
  acceso?: Acceso;
}

/** Contenedor con pestañas (rutas hijas). Se configura desde los datos de la ruta. */
@Component({
  selector: 'app-pagina-pestanas',
  imports: [Deslizable, RouterOutlet, RouterLink, RouterLinkActive],
  host: { '[style.--modulo]': 'color()' },
  template: `
    <div class="pagina" style="padding-bottom: 0">
      <app-deslizable class="no-imprimir">
        <nav class="pestanas no-imprimir">
          @for (p of visibles(); track p.ruta) {
            <a [routerLink]="p.ruta" routerLinkActive="activa">
              <span class="icono">{{ p.icono }}</span>{{ p.etiqueta }}
            </a>
          }
        </nav>
      </app-deslizable>
    </div>
    <router-outlet />
  `,
  styles: `
    :host { display: block; }
    .pagina { padding-bottom: 0; }
    .pestanas { margin-bottom: 0; }
  `,
})
export class PaginaPestanas {
  readonly pestanas = input<Pestana[]>([]);
  readonly modulo = input<Modulo>('admin');
  private auth = inject(AuthService);
  readonly visibles = computed(() => this.pestanas().filter((p) => !p.acceso || this.auth.puede(p.acceso)));
  readonly color = computed(() => `var(--c-${this.modulo()})`);
}
