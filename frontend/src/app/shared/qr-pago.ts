import { Component, computed, inject, input } from '@angular/core';
import { AuthService } from '../core/auth.service';
import { moneda } from '../core/utilidades';

export interface ConfigVentas {
  qrImagen: string;
  qrDescripcion: string;
}

/** QR de cobro (el que se sube en Ventas → Configurar QR). Al tocarlo se amplía con el total para mostrarlo al comprador. */
@Component({
  selector: 'app-qr-pago',
  template: `
    @if (config(); as c) {
      @if (c.qrImagen) {
        <button type="button" class="qr-boton" (click)="grande.showModal()" aria-label="Ampliar QR">
          <img [src]="c.qrImagen" alt="Código QR para pagar" />
        </button>
        <p class="pequeno texto-2">Toca el QR para ampliarlo y mostrarlo al comprador.</p>
        @if (c.qrDescripcion) {
          <p class="pequeno negrita">{{ c.qrDescripcion }}</p>
        }
      } @else {
        <p class="texto-2">Aún no se ha subido la imagen del QR.{{ ayuda() }}</p>
      }
    } @else {
      <p class="texto-2">Cargando el QR…</p>
    }

    <!-- <dialog> se dibuja encima de todo, aunque esté dentro de otra ventana. Escape cierra solo el QR. -->
    <dialog #grande class="qr-pantalla" aria-label="Código QR para pagar" (click)="grande.close()" (keydown.escape)="$event.stopPropagation()">
      @if (config()?.qrImagen; as imagen) {
        <img [src]="imagen" alt="Código QR para pagar" />
      }
      <strong>{{ moneda(total()) }}</strong>
      @if (config()?.qrDescripcion) {
        <span>{{ config()?.qrDescripcion }}</span>
      }
      <button type="button" class="cerrar">Toca para cerrar</button>
    </dialog>
  `,
  styles: `
    :host {
      display: block;
      text-align: center;
    }
    p {
      margin: 6px 0 0;
    }
    .qr-boton {
      border: 0;
      padding: 0;
      background: none;
      cursor: zoom-in;
      img {
        width: 100%;
        max-width: 240px;
        border-radius: 12px;
        border: 1px solid var(--borde);
        background: #fff;
      }
    }
    .qr-pantalla {
      width: 100vw;
      height: 100dvh;
      max-width: none;
      max-height: none;
      margin: 0;
      border: 0;
      background: #fff;
      color: #1E1730;
      padding: 24px;
      cursor: zoom-out;
      &[open] {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
      }
      img {
        width: min(88vw, 70vh);
        height: auto;
      }
      strong {
        font-size: 2rem;
      }
      .cerrar {
        border: 0;
        padding: 10px 16px;
        background: none;
        color: #5E5672;
        font: inherit;
        font-size: 0.85rem;
        cursor: inherit;
      }
    }
  `,
})
export class QrPago {
  private auth = inject(AuthService);
  readonly moneda = moneda;
  /** null mientras se carga. */
  readonly config = input.required<ConfigVentas | null>();
  readonly total = input.required<number>();
  readonly ayuda = computed(() =>
    this.auth.puede('ventas') ? ' Súbela en Ventas → “Configurar QR”.' : ' Pide a quien administra las ventas que la suba.',
  );
}
