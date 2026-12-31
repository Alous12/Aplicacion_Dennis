import { Component, input, output } from '@angular/core';
import type { Opcion } from '../core/modelos';

/** Tarjeta que se abre y se cierra: título, detalle, total y estado en la cabecera; el contenido va dentro. */
@Component({
  selector: 'app-tarjeta-desplegable',
  template: `
    <article class="servicio">
      <button class="cabecera" type="button" [attr.aria-expanded]="abierta()" (click)="alternar.emit()">
        <span class="icono flecha" [class.abierta]="abierta()">chevron_right</span>
        <span class="datos">
          <strong>{{ titulo() }}</strong>
          <small>{{ detalle() }}</small>
        </span>
        <span class="resumen">
          <strong class="tnum">{{ total() }}</strong>
          @if (estado(); as e) {
            <span class="insignia" [class]="e.color ?? 'gris'">{{ e.texto }}</span>
          }
        </span>
      </button>
      <ng-content />
    </article>
  `,
  styles: `
    :host {
      display: block;
    }
    .servicio {
      border: 1px solid var(--borde);
      border-radius: 14px;
      overflow: hidden;
      background: var(--superficie);
    }
    .cabecera {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 14px 16px 14px 10px;
      border: 0;
      background: var(--superficie-2);
      color: var(--texto);
      font: inherit;
      text-align: left;
      cursor: pointer;
      &:focus-visible {
        outline: 2px solid var(--primario);
        outline-offset: -2px;
      }
    }
    .flecha {
      transition: transform 0.15s;
      &.abierta {
        transform: rotate(90deg);
      }
    }
    .datos {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 2px;
      strong {
        overflow-wrap: anywhere;
      }
      small {
        font-size: 13px;
        color: var(--texto-2);
      }
    }
    .resumen {
      display: grid;
      justify-items: end;
      gap: 4px;
      strong {
        font-size: 18px;
        white-space: nowrap;
      }
      @media (max-width: 767px) {
        .insignia {
          white-space: normal;
          text-align: center;
        }
      }
    }
  `,
})
export class TarjetaDesplegable {
  readonly titulo = input.required<string>();
  readonly detalle = input('');
  readonly total = input('');
  readonly estado = input<{ texto: string; color?: Opcion['color'] } | null>(null);
  readonly abierta = input(false);
  readonly alternar = output<void>();
}
