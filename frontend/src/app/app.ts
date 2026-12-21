import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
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
}
