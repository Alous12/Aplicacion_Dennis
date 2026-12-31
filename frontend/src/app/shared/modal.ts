import { Component, HostListener, input, output } from '@angular/core';

/** Modal accesible: en escritorio es un diálogo centrado, en teléfono una hoja que sube desde abajo. */
@Component({
  selector: 'app-modal',
  template: `
    @if (abierto()) {
      <div class="fondo" (click)="cerrar.emit()"></div>
      <section class="dialogo" [class.angosto]="angosto()" role="dialog" aria-modal="true" [attr.aria-label]="titulo()">
        <span class="asa" aria-hidden="true"></span>
        <header>
          <h2>{{ titulo() }}</h2>
          <button type="button" class="btn btn-icono" (click)="cerrar.emit()" aria-label="Cerrar">
            <span class="icono">close</span>
          </button>
        </header>
        <div class="cuerpo"><ng-content /></div>
        <footer><ng-content select="[pie]" /></footer>
      </section>
    }
  `,
  styles: `
    .fondo {
      position: fixed;
      inset: 0;
      background: var(--scrim);
      z-index: 50;
      animation: aparecer 0.15s ease-out;
    }
    .dialogo {
      position: fixed;
      z-index: 51;
      left: 0;
      right: 0;
      bottom: 0;
      max-height: 92dvh;
      background: var(--superficie);
      border-radius: 16px 16px 0 0;
      box-shadow: var(--sombra-alta);
      display: flex;
      flex-direction: column;
      animation: subir 0.22s ease-out;
    }
    .asa {
      flex: none;
      align-self: center;
      width: 36px;
      height: 4px;
      margin: 8px 0 4px;
      border-radius: 999px;
      background: var(--borde-fuerte);
    }
    @media (min-width: 768px) {
      .dialogo {
        inset: auto;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: min(720px, calc(100vw - 48px));
        max-height: calc(100dvh - 48px);
        border-radius: 16px;
        animation: aparecer 0.15s ease-out;
      }
      .dialogo.angosto {
        width: min(460px, calc(100vw - 48px));
      }
      .asa {
        display: none;
      }
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 8px 8px 20px;
      border-bottom: 1px solid var(--borde);
      h2 {
        font-size: 20px;
        font-weight: 800;
      }
      @media (min-width: 768px) {
        padding: 12px 12px 12px 24px;
      }
    }
    .cuerpo {
      padding: 20px;
      overflow-y: auto;
      flex: 1;
      overscroll-behavior: contain;
      @media (min-width: 768px) {
        padding: 24px;
      }
    }
    footer {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: flex-end;
      padding: 12px 20px;
      border-top: 1px solid var(--borde);
      padding-bottom: max(12px, env(safe-area-inset-bottom));
      &:empty {
        display: none;
      }
      @media (min-width: 768px) {
        padding: 16px 24px;
      }
    }
    @keyframes aparecer {
      from { opacity: 0; }
    }
    @keyframes subir {
      from { transform: translateY(40px); opacity: 0; }
    }
  `,
})
export class Modal {
  readonly abierto = input(false);
  readonly titulo = input('');
  /** Diálogo más angosto en escritorio (confirmaciones y formularios cortos). */
  readonly angosto = input(false);
  readonly cerrar = output<void>();

  @HostListener('document:keydown.escape')
  alEscape() {
    if (this.abierto()) this.cerrar.emit();
  }
}
