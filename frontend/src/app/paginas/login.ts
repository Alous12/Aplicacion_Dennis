import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ConfigService } from '../core/config.service';
import { AuthService } from '../core/auth.service';
import { TemaService } from '../core/tema.service';
import { Logo } from '../shared/logo';

@Component({
  selector: 'app-login',
  imports: [FormsModule, Logo],
  template: `
    <main class="fondo">
      <section class="presentacion">
        <span class="sistema">Sistema de gestión de la iglesia</span>
        <div class="centro">
          <app-logo [tam]="112" class="logo-grande" />
          <h1 class="h nombre">{{ config.nombre() }}</h1>
          <p class="h lema">Gestión de la iglesia, en un solo lugar.</p>
        </div>
        <span class="pie">© {{ anio }} {{ config.nombre() }}</span>
      </section>

      <section class="lado-form">
        <div class="arriba">
          <button class="btn btn-icono" type="button" (click)="tema.alternar()" [attr.aria-label]="tema.etiqueta()" [title]="tema.etiqueta()">
            <span class="icono">{{ tema.tema() === 'oscuro' ? 'light_mode' : 'dark_mode' }}</span>
          </button>
        </div>
        <div class="caja">
          <div class="bienvenida">
            <h2 class="h">{{ modo() === 'login' ? 'Te damos la bienvenida' : 'Crea tu cuenta' }}</h2>
            <p>{{ modo() === 'login' ? 'Ingresa con tu cuenta para continuar.' : 'Un administrador aprobará tu acceso.' }}</p>
          </div>

          <div class="segmentado" role="tablist" aria-label="Modo de acceso">
            <button type="button" role="tab" [attr.aria-selected]="modo() === 'login'" [class.activo]="modo() === 'login'" (click)="cambiar('login')">Ingresar</button>
            <button type="button" role="tab" [attr.aria-selected]="modo() === 'registro'" [class.activo]="modo() === 'registro'" (click)="cambiar('registro')">Crear cuenta</button>
          </div>

          @if (mensaje()) {
            <div class="mensaje" [class.error]="esError()" [attr.role]="esError() ? 'alert' : 'status'">
              <span class="icono">{{ esError() ? 'error' : 'check_circle' }}</span>
              <span>{{ mensaje() }}</span>
            </div>
          }

          <form #f="ngForm" (ngSubmit)="enviar(f.invalid)" class="form">
            @if (modo() === 'registro') {
              <div class="campo">
                <label for="nombre">Nombre completo</label>
                <input id="nombre" name="nombre" autocomplete="name" [(ngModel)]="nombre" required minlength="2" />
              </div>
            }
            <div class="campo">
              <label for="email">Correo electrónico</label>
              <input id="email" name="email" type="email" inputmode="email" autocomplete="email" [(ngModel)]="email" required email />
            </div>
            <div class="campo">
              <label for="password">Contraseña</label>
              <div class="con-boton">
                <input
                  id="password"
                  name="password"
                  placeholder="Tu contraseña"
                  [type]="verPassword() ? 'text' : 'password'"
                  [autocomplete]="modo() === 'login' ? 'current-password' : 'new-password'"
                  [(ngModel)]="password"
                  required
                  [minlength]="modo() === 'registro' ? 8 : 1"
                />
                <button type="button" class="btn btn-icono" (click)="verPassword.set(!verPassword())" [attr.aria-label]="verPassword() ? 'Ocultar contraseña' : 'Mostrar contraseña'" [title]="verPassword() ? 'Ocultar contraseña' : 'Mostrar contraseña'">
                  <span class="icono">{{ verPassword() ? 'visibility_off' : 'visibility' }}</span>
                </button>
              </div>
              @if (modo() === 'registro') {
                <span class="ayuda">Mínimo 8 caracteres. Tu cuenta quedará pendiente hasta que un administrador la apruebe.</span>
              }
            </div>

            <button class="btn btn-primario btn-bloque enviar" type="submit" [disabled]="cargando()">
              {{ cargando() ? 'Un momento…' : modo() === 'login' ? 'Ingresar' : 'Crear cuenta' }}
            </button>
          </form>

          <div class="separador"><span>o</span></div>

          <button class="btn btn-bloque google" type="button" (click)="google()" [disabled]="cargando()">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
              <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
            </svg>
            Continuar con Google
          </button>

          <p class="nota">¿Aún no tienes acceso? Crea una cuenta y un administrador la aprobará.</p>
        </div>
      </section>
    </main>
  `,
  styles: `
    .fondo {
      min-height: 100dvh;
      display: flex;
      flex-wrap: wrap;
    }
    .presentacion {
      flex: 1 1 520px;
      min-height: 300px;
      background: var(--degradado);
      color: #fff;
      padding: 56px 64px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 40px;
    }
    .sistema {
      font-size: 14px;
      font-weight: 600;
      opacity: 0.92;
    }
    .centro {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 16px;
    }
    .logo-grande {
      color: #fff;
    }
    .nombre {
      font-size: 40px;
      line-height: 1.1;
      letter-spacing: -0.01em;
      margin-top: 8px;
    }
    .lema {
      margin: 8px 0 0;
      font-size: 22px;
      line-height: 1.35;
      font-weight: 700;
      max-width: 360px;
    }
    .pie {
      font-size: 13px;
      opacity: 0.9;
    }
    .lado-form {
      flex: 1 1 520px;
      background: var(--superficie);
      padding: 32px;
      display: flex;
      flex-direction: column;
    }
    .arriba {
      display: flex;
      justify-content: flex-end;
    }
    .caja {
      flex: 1;
      width: 100%;
      max-width: 400px;
      margin: 0 auto;
      padding: 24px 0 48px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 20px;
    }
    .bienvenida {
      display: flex;
      flex-direction: column;
      gap: 6px;
      h2 {
        font-size: 30px;
        line-height: 1.15;
      }
      p {
        margin: 0;
        color: var(--texto-2);
      }
    }
    .segmentado button {
      min-height: 36px;
    }
    .form {
      display: grid;
      gap: 20px;
    }
    .campo input {
      min-height: 44px !important;
    }
    .con-boton {
      position: relative;
      input {
        padding-right: 48px !important;
      }
      .btn-icono {
        position: absolute;
        right: 2px;
        top: 50%;
        transform: translateY(-50%);
      }
    }
    .mensaje {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 10px;
      background: var(--i-verde-f);
      color: var(--i-verde-t);
      font-size: 14px;
      font-weight: 500;
      &.error {
        background: var(--i-rojo-f);
        color: var(--i-rojo-t);
      }
    }
    .enviar,
    .google {
      min-height: 44px;
      font-size: 15px;
    }
    .google {
      gap: 10px;
    }
    .separador {
      display: flex;
      align-items: center;
      gap: 12px;
      color: var(--texto-2);
      font-size: 13px;
      &::before,
      &::after {
        content: '';
        flex: 1;
        height: 1px;
        background: var(--borde);
      }
    }
    .nota {
      margin: 0;
      font-size: 13px;
      line-height: 1.5;
      color: var(--texto-2);
      text-align: center;
    }
    /* Teléfono: cabecera con degradado más baja y formulario debajo */
    @media (max-width: 767px) {
      .presentacion {
        flex-basis: 100%;
        min-height: 0;
        padding: max(24px, env(safe-area-inset-top)) 24px 28px;
        gap: 16px;
      }
      .sistema,
      .pie,
      .lema {
        display: none;
      }
      .centro {
        gap: 8px;
      }
      .logo-grande {
        --tam: 64px !important;
      }
      .nombre {
        font-size: 28px;
        margin-top: 4px;
      }
      .lado-form {
        flex-basis: 100%;
        padding: 8px 20px max(24px, env(safe-area-inset-bottom));
        border-radius: 16px 16px 0 0;
        margin-top: -16px;
      }
      .caja {
        padding: 0 0 16px;
        justify-content: flex-start;
      }
      .bienvenida h2 {
        font-size: 24px;
      }
    }
  `,
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly config = inject(ConfigService);
  readonly tema = inject(TemaService);
  readonly anio = new Date().getFullYear();
  readonly modo = signal<'login' | 'registro'>('login');
  readonly cargando = signal(false);
  readonly mensaje = signal('');
  readonly esError = signal(false);
  readonly verPassword = signal(false);

  nombre = '';
  email = '';
  password = '';

  cambiar(m: 'login' | 'registro') {
    this.modo.set(m);
    this.mensaje.set('');
  }

  async enviar(invalido: boolean | null) {
    if (invalido) {
      this.mostrar(this.modo() === 'registro' ? 'Completa todos los campos (contraseña de al menos 8 caracteres)' : 'Ingresa tu correo y contraseña', true);
      return;
    }
    this.cargando.set(true);
    this.mensaje.set('');
    try {
      if (this.modo() === 'login') {
        await this.auth.login(this.email, this.password);
        this.router.navigateByUrl('/');
      } else {
        const msg = await this.auth.registro(this.nombre, this.email, this.password);
        this.password = '';
        this.modo.set('login');
        this.mostrar(msg, false);
      }
    } catch (e) {
      this.mostrar(mensajeError(e), true);
    } finally {
      this.cargando.set(false);
    }
  }

  async google() {
    this.cargando.set(true);
    this.mensaje.set('');
    try {
      await this.auth.loginGoogle();
      this.router.navigateByUrl('/');
    } catch (e) {
      this.mostrar(mensajeError(e), true);
    } finally {
      this.cargando.set(false);
    }
  }

  private mostrar(texto: string, error: boolean) {
    this.mensaje.set(texto);
    this.esError.set(error);
  }
}
