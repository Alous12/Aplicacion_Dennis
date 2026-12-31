import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { deISO, MESES, nombreCompleto, proximoCumpleanos } from '../core/utilidades';
import { Deslizable } from '../shared/deslizable';

const normalizar = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Cumpleaños de los integrantes: todos a la vez (por defecto) o los de un mes. */
@Component({
  selector: 'app-cumpleanos',
  imports: [Deslizable, FormsModule, RouterLink],
  host: { style: '--modulo: var(--c-miembros)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">cake</span>Cumpleaños</h1>
          <p>Cumpleaños de los integrantes. Registra la fecha de nacimiento en <a routerLink="/personas">Personas</a>.</p>
        </div>
        <div class="acciones no-imprimir">
          <button class="btn" type="button" (click)="imprimir()"><span class="icono">print</span> Imprimir</button>
        </div>
      </div>

      <app-deslizable class="no-imprimir">
        <div class="chips no-imprimir">
          <button type="button" class="chip" [class.activo]="mes() === -1" [attr.aria-pressed]="mes() === -1" (click)="mes.set(-1)">
            Todos<span class="num">{{ conFecha().length || '' }}</span>
          </button>
          @for (m of meses; track $index) {
            <button type="button" class="chip" [class.activo]="mes() === $index" [attr.aria-pressed]="mes() === $index" (click)="mes.set($index)">
              {{ m }}<span class="num">{{ conteoPorMes()[$index] || '' }}</span>
            </button>
          }
        </div>
      </app-deslizable>

      <div class="barra-filtros no-imprimir">
        <div class="buscador campo">
          <span class="icono">search</span>
          <input type="search" placeholder="Buscar por nombre…" aria-label="Buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
      </div>

      <h2 class="solo-impresion mb">{{ mes() === -1 ? 'Cumpleaños de todo el año' : 'Cumpleaños de ' + meses[mes()] }}</h2>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else if (!delMes().length) {
        <div class="tarjeta vacio-estado">
          <span class="icono">cake</span>
          {{ busqueda() ? 'Nadie coincide con la búsqueda.' : mes() === -1 ? 'Aún no hay fechas de nacimiento registradas.' : 'No hay cumpleaños en ' + meses[mes()] + '.' }}
        </div>
      } @else {
        <div class="tabla-contenedor">
          <table class="tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Nombre</th>
                <th>Cumple</th>
                <th>Falta</th>
                <th>Teléfono</th>
                <th class="no-imprimir"></th>
              </tr>
            </thead>
            <tbody>
              @for (c of delMes(); track c.p.id) {
                <tr>
                  <td data-label="Fecha" class="fecha">{{ c.dia }} de {{ meses[c.mes].toLowerCase() }}</td>
                  <td data-label="Nombre" class="principal">{{ nombre(c.p) }}</td>
                  <td data-label="Cumple">{{ c.edad }} años</td>
                  <td data-label="Falta">
                    <span class="insignia" [class]="c.dias === 0 ? 'morado' : c.dias <= 7 ? 'ambar' : 'gris'">
                      {{ c.dias === 0 ? '¡Hoy!' : c.dias === 1 ? 'Mañana' : c.dias + ' días' }}
                    </span>
                  </td>
                  <td data-label="Teléfono">{{ c.p['telefono'] }}</td>
                  <td class="acciones-celda no-imprimir">
                    @if (c.p['telefono']) {
                      <a class="btn btn-icono" [href]="whatsapp(c.p)" target="_blank" rel="noopener" title="Felicitar por WhatsApp" aria-label="Felicitar por WhatsApp">
                        <span class="icono verde-texto">chat</span>
                      </a>
                      <a class="btn btn-icono" [href]="'tel:' + c.p['telefono']" title="Llamar" aria-label="Llamar"><span class="icono">call</span></a>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (sinFecha() > 0) {
        <p class="texto-2 pequeno mt no-imprimir">{{ sinFecha() }} persona(s) no tienen fecha de nacimiento registrada.</p>
      }
    </div>
  `,
  styles: `
    .fecha {
      font-weight: 600;
      white-space: nowrap;
    }
  `,
})
export class Cumpleanos {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);

  readonly meses = MESES;
  /** Mes elegido (0-11) o -1 = todos los cumpleaños. */
  readonly mes = signal(-1);
  readonly busqueda = signal('');
  readonly personas = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly nombre = nombreCompleto;

  readonly conFecha = computed(() => this.personas().filter((p) => p['fechaNacimiento']));
  readonly sinFecha = computed(() => this.personas().length - this.conFecha().length);
  readonly conteoPorMes = computed(() => {
    const c = Array(12).fill(0);
    for (const p of this.conFecha()) c[deISO(p['fechaNacimiento']).getMonth()]++;
    return c;
  });
  readonly delMes = computed(() => {
    const h = new Date();
    const q = normalizar(this.busqueda().trim());
    return this.conFecha()
      .map((p) => {
        const n = deISO(p['fechaNacimiento']);
        const prox = proximoCumpleanos(p['fechaNacimiento'])!;
        return {
          p,
          mes: n.getMonth(),
          dia: n.getDate(),
          // Si su cumpleaños de este año ya pasó (mes anterior), se muestra la edad que cumplirá el próximo.
          edad: h.getFullYear() - n.getFullYear() + (n.getMonth() < h.getMonth() ? 1 : 0),
          dias: prox.dias,
        };
      })
      .filter((c) => this.mes() === -1 || c.mes === this.mes())
      .filter((c) => !q || normalizar(nombreCompleto(c.p)).includes(q))
      .sort((a, b) => a.mes - b.mes || a.dia - b.dia);
  });

  constructor() {
    this.api
      .listar('personas', {}, true)
      .then((l) => this.personas.set(l))
      .catch((e) => this.notif.error(mensajeError(e)))
      .finally(() => this.cargando.set(false));
  }

  whatsapp(p: Registro) {
    const numero = String(p['telefono']).replace(/\D/g, '');
    const texto = encodeURIComponent(`¡Feliz cumpleaños, ${p['nombre']}! 🎉 Que Dios te bendiga grandemente en este nuevo año de vida.`);
    return `https://wa.me/${numero}?text=${texto}`;
  }

  imprimir() {
    window.print();
  }
}
