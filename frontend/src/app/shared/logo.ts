import { Component, inject, input } from '@angular/core';
import { ConfigService } from '../core/config.service';

/** Logo de la iglesia: el que subió el administrador o, si no hay, el emblema del diseño. */
@Component({
  selector: 'app-logo',
  host: { '[style.--tam.px]': 'tam()' },
  template: `
    @if (config.logo()) {
      <img [src]="config.logo()" alt="" />
    } @else {
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <circle cx="21" cy="27" r="15" stroke="currentColor" stroke-width="2.6" />
        <ellipse cx="21" cy="27" rx="6.5" ry="15" stroke="currentColor" stroke-width="2.2" />
        <path d="M6 27h30" stroke="currentColor" stroke-width="2.2" />
        <path d="M22 20c5-1 9-4 12-9 1 4 0 7-2 9 4-1 8-1 12 1-5 1-8 3-10 6-3 4-8 5-12 4z" fill="currentColor" />
      </svg>
    }
  `,
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: var(--tam);
      height: var(--tam);
    }
    svg {
      width: 100%;
      height: 100%;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      border-radius: 8px;
    }
  `,
})
export class Logo {
  readonly tam = input(32);
  readonly config = inject(ConfigService);
}
