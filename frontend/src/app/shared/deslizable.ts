import { afterNextRender, Component, DestroyRef, ElementRef, inject, signal } from '@angular/core';

/** Lo que se movió el mouse para considerarlo arrastre y no un clic. */
const UMBRAL_ARRASTRE = 6;

/**
 * Fila que no cabe en la pantalla (chips, pestañas): se mueve con las flechas, la barra, el dedo o arrastrando.
 * Los bordes difuminados indican que hay más, y el elemento activo siempre queda a la vista.
 * Uso: <app-deslizable><div class="chips">…</div></app-deslizable>
 */
@Component({
  selector: 'app-deslizable',
  host: {
    '[class.hay-antes]': 'antes()',
    '[class.hay-despues]': 'despues()',
    '[style.--alto-fila.px]': 'alto()',
  },
  template: `
    <ng-content />
    <!-- Con el teclado se recorren los propios elementos: las flechas son solo para mouse y dedo. -->
    @if (antes()) {
      <button class="flecha izq" type="button" tabindex="-1" aria-hidden="true" title="Ver anteriores" (click)="mover(-1)"><span class="icono">chevron_left</span></button>
    }
    @if (despues()) {
      <button class="flecha der" type="button" tabindex="-1" aria-hidden="true" title="Ver más" (click)="mover(1)"><span class="icono">chevron_right</span></button>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      min-width: 0;
      max-width: 100%;
    }
    .flecha {
      position: absolute;
      top: calc(var(--alto-fila) / 2 - 18px);
      z-index: 2;
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      padding: 0;
      border: 1px solid var(--borde-fuerte);
      border-radius: 50%;
      background: var(--superficie);
      color: var(--primario);
      box-shadow: var(--sombra);
      cursor: pointer;
      animation: asomar 0.18s ease-out;
      transition: background 0.15s, transform 0.12s ease-out;
      &:hover {
        background: var(--primario-claro);
      }
      &:active {
        transform: scale(0.9);
      }
    }
    .izq {
      left: 0;
    }
    .der {
      right: 0;
    }
    @keyframes asomar {
      from { opacity: 0; }
    }
    @media print {
      .flecha {
        display: none;
      }
    }
  `,
})
export class Deslizable {
  private host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly antes = signal(false);
  readonly despues = signal(false);
  readonly alto = signal(36);
  private fila: HTMLElement | null = null;

  constructor() {
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      const fila = this.host.firstElementChild as HTMLElement | null;
      if (!fila) return;
      this.fila = fila;
      fila.classList.add('fila-deslizable');

      let activo: Element | null = null;
      const revisar = () => {
        this.medir();
        const nuevo = fila.querySelector('.activo, .activa, [aria-pressed="true"]');
        if (nuevo && nuevo !== activo) this.mostrar(nuevo as HTMLElement, activo !== null);
        activo = nuevo;
      };
      const tamano = new ResizeObserver(() => {
        this.medir();
        if (activo) this.mostrar(activo as HTMLElement, false);
      });
      tamano.observe(fila);
      // Cambió el elemento activo, un contador o la lista de elementos.
      const cambios = new MutationObserver(revisar);
      cambios.observe(fila, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });
      const alDeslizar = () => this.medir();
      fila.addEventListener('scroll', alDeslizar, { passive: true });
      const soltar = this.permitirArrastre(fila);
      // Las fuentes cambian el ancho de los textos al terminar de cargar.
      document.fonts?.ready.then(revisar);
      revisar();
      destruir.onDestroy(() => {
        tamano.disconnect();
        cambios.disconnect();
        fila.removeEventListener('scroll', alDeslizar);
        soltar();
      });
    });
  }

  mover(sentido: 1 | -1) {
    this.fila?.scrollBy({ left: sentido * Math.max(140, this.fila.clientWidth * 0.7), behavior: this.suave() });
  }

  private suave(): ScrollBehavior {
    return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  }

  private medir() {
    const f = this.fila;
    if (!f) return;
    const resto = f.scrollWidth - f.clientWidth;
    this.antes.set(resto > 2 && f.scrollLeft > 2);
    this.despues.set(resto > 2 && f.scrollLeft < resto - 2);
    // Alto de los elementos, sin contar la barra de desplazamiento.
    this.alto.set((f.firstElementChild as HTMLElement | null)?.offsetHeight || 36);
  }

  /** Centra el elemento sin mover la página (scrollIntoView también movería el alto). */
  private mostrar(el: HTMLElement, animado: boolean) {
    const f = this.fila!;
    const [a, b] = [el.getBoundingClientRect(), f.getBoundingClientRect()];
    if (a.left >= b.left + 40 && a.right <= b.right - 40) return;
    f.scrollBy({ left: a.left - b.left - (b.width - a.width) / 2, behavior: animado ? this.suave() : 'auto' });
  }

  /** Arrastrar con el mouse (con el dedo ya lo hace el navegador). */
  private permitirArrastre(f: HTMLElement) {
    let inicio: { x: number; izquierda: number } | null = null;
    let arrastrado = false;
    const bajar = (e: PointerEvent) => {
      arrastrado = false;
      // En la barra de desplazamiento (debajo de los elementos) manda el navegador.
      const enBarra = e.clientY > f.getBoundingClientRect().top + f.clientHeight;
      if (e.pointerType === 'mouse' && e.button === 0 && !enBarra && f.scrollWidth > f.clientWidth) inicio = { x: e.clientX, izquierda: f.scrollLeft };
    };
    const mover = (e: PointerEvent) => {
      if (!inicio) return;
      const d = e.clientX - inicio.x;
      if (Math.abs(d) > UMBRAL_ARRASTRE) arrastrado = true;
      if (arrastrado) f.scrollLeft = inicio.izquierda - d;
    };
    const subir = () => (inicio = null);
    // Al soltar después de arrastrar no se debe elegir el elemento que quedó debajo.
    const clic = (e: MouseEvent) => {
      if (!arrastrado) return;
      e.preventDefault();
      e.stopPropagation();
      arrastrado = false;
    };
    // Sin esto el navegador intenta arrastrar el enlace de la pestaña.
    const nativo = (e: DragEvent) => e.preventDefault();
    f.addEventListener('pointerdown', bajar);
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', subir);
    window.addEventListener('pointercancel', subir);
    f.addEventListener('click', clic, true);
    f.addEventListener('dragstart', nativo);
    return () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', subir);
      window.removeEventListener('pointercancel', subir);
    };
  }
}
