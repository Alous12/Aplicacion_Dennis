import { Component, DOCUMENT, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { activarOndas } from './core/onda';
import { TemaService } from './core/tema.service';
import { Avisos } from './shared/avisos';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Avisos],
  template: `<router-outlet /><app-avisos />`,
})
export class App {
  // Aplica el tema guardado (claro/oscuro) desde el arranque.
  private readonly tema = inject(TemaService);

  constructor() {
    activarOndas(inject(DOCUMENT));
  }
}
