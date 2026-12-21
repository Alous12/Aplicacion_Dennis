import { Injectable, effect, signal } from '@angular/core';

export type Tema = 'claro' | 'oscuro';

const CLAVE = 'tema';

/** Tema claro/oscuro: se guarda en el navegador y se aplica con data-tema en <html>. */
@Injectable({ providedIn: 'root' })
export class TemaService {
  readonly tema = signal<Tema>(this.inicial());

  constructor() {
    effect(() => this.aplicar(this.tema()));
  }

  alternar() {
    this.tema.update((t) => (t === 'oscuro' ? 'claro' : 'oscuro'));
    this.aplicar(this.tema()); // al instante, sin esperar a la detección de cambios
  }

  private aplicar(t: Tema) {
    document.documentElement.dataset['tema'] = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'oscuro' ? '#120E1C' : '#7B2EA6');
    try {
      localStorage.setItem(CLAVE, t);
    } catch {
      /* modo privado: no se guarda, pero funciona */
    }
  }

  /** Texto del botón: indica a qué tema se cambia. */
  etiqueta() {
    return this.tema() === 'oscuro' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  }

  private inicial(): Tema {
    try {
      const guardado = localStorage.getItem(CLAVE);
      if (guardado === 'claro' || guardado === 'oscuro') return guardado;
    } catch {
      /* sin acceso a localStorage */
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro';
  }
}
