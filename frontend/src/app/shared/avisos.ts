import { Component, inject } from '@angular/core';
import { NotificacionesService } from '../core/notificaciones.service';

@Component({
  selector: 'app-avisos',
  template: `
    <div class="avisos no-imprimir" aria-live="polite">
      @for (a of notif.avisos(); track a.id) {
        <div class="aviso" [class]="a.tipo" [attr.role]="a.tipo === 'error' ? 'alert' : 'status'" (click)="notif.cerrar(a.id)">
          <span class="icono">{{ a.tipo === 'exito' ? 'check_circle' : a.tipo === 'error' ? 'error' : 'info' }}</span>
          {{ a.texto }}
        </div>
      }
    </div>
  `,
  styles: `
    .avisos {
      position: fixed;
      z-index: 100;
      left: 50%;
      /* En el teléfono sube sobre la navegación inferior */
      bottom: calc(max(16px, env(safe-area-inset-bottom)) + var(--alto-nav, 0px));
      transform: translateX(-50%);
      display: grid;
      gap: 8px;
      width: min(420px, calc(100vw - 32px));
    }
    .aviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: 12px;
      background: var(--toast-f);
      color: var(--toast-t);
      box-shadow: var(--sombra-alta);
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      animation: entrar 0.2s ease-out;
      .icono { color: var(--toast-accion); }
      &.exito .icono { color: var(--toast-exito); }
      &.error .icono { color: var(--toast-error); }
    }
    @keyframes entrar {
      from { transform: translateY(12px); opacity: 0; }
    }
  `,
})
export class Avisos {
  readonly notif = inject(NotificacionesService);
}
