import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { diasHasta, fechaLarga, hoy, moneda, nombreCompleto, primerDiaMes, proximoCumpleanos, textoDias, ultimoDiaMes } from '../core/utilidades';
import { TIPO_EVENTO } from '../modulos.config';
import { ResumenFinanzasTarjeta } from '../shared/resumen-finanzas';
import { SemaforoNecesidades } from '../shared/semaforo-necesidades';

@Component({
  selector: 'app-inicio',
  imports: [RouterLink, ResumenFinanzasTarjeta, SemaforoNecesidades],
  styles: `
    .saludo {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 28px;
      h1 {
        font-size: 24px;
        line-height: 1.15;
        @media (min-width: 768px) {
          font-size: 30px;
        }
      }
      p {
        margin: 4px 0 0;
        color: var(--texto-2);
      }
    }
    .aviso-tareas {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px 10px 10px;
      border-radius: 12px;
      border: 1px solid var(--borde);
      background: var(--superficie);
      color: var(--texto);
      text-decoration: none;
      transition: border-color 0.15s;
      &:hover {
        border-color: var(--borde-fuerte);
      }
      .pastilla {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        background: var(--primario-claro);
        color: var(--primario);
      }
      &.urgente .pastilla {
        background: var(--i-rojo-f);
        color: var(--peligro);
      }
      strong {
        display: block;
        font-size: 14px;
        font-weight: 600;
      }
      small {
        font-size: 13px;
        color: var(--texto-2);
      }
      > .icono {
        color: var(--texto-2);
      }
    }
    .seccion-titulo {
      font-size: 17px;
      margin: 0 0 12px;
    }
    .accesos {
      display: grid;
      gap: 12px;
      grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
      margin-bottom: 28px;
      @media (max-width: 767px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      a {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 16px;
        border-radius: 12px;
        border: 1px solid var(--borde);
        background: var(--superficie);
        box-shadow: var(--sombra);
        color: var(--texto);
        text-decoration: none;
        font-size: 14px;
        font-weight: 600;
        transition: border-color 0.15s, transform 0.15s ease-out, box-shadow 0.15s;
        @media (hover: hover) and (pointer: fine) {
          &:not(:active):hover {
            transform: translateY(-2px);
            box-shadow: var(--sombra-alta);
          }
        }
        &:hover {
          border-color: var(--borde-fuerte);
        }
        &:active {
          transform: scale(0.98);
        }
      }
      .pastilla {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        background: var(--primario-claro);
        color: var(--primario);
      }
    }
    .estadistica .detalle {
      font-size: 12px;
      color: var(--texto-2);
      display: flex;
      align-items: center;
      gap: 2px;
      .icono {
        font-size: 16px;
      }
    }
    .estadistica.positivo .detalle {
      color: var(--exito);
    }
    .estadistica.negativo .detalle {
      color: var(--peligro);
    }
    .tarjeta-cabecera {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
      h2 {
        font-size: 17px;
      }
      a {
        font-size: 14px;
        font-weight: 600;
        text-decoration: none;
        white-space: nowrap;
        padding: 8px 0;
        &:hover {
          text-decoration: underline;
        }
      }
    }
    .bloques {
      display: grid;
      gap: 24px;
      margin-bottom: 24px;
    }
  `,
  template: `
    <div class="pagina">
      <div class="saludo">
        <div>
          <h1>Hola, {{ primerNombre() }}</h1>
          <p>{{ fechaHoy }}</p>
        </div>
        @if (tareasPendientes()) {
          <a class="aviso-tareas" [class.urgente]="tareasVencidas() > 0" routerLink="/tareas">
            <span class="pastilla"><span class="icono">task_alt</span></span>
            <span>
              <strong>{{ tareasPendientes() === 1 ? 'Tienes 1 tarea pendiente' : 'Tienes ' + tareasPendientes() + ' tareas pendientes' }}</strong>
              <small>{{ tareasVencidas() ? tareasVencidas() + ' vencida(s) · ' : '' }}Ver tareas</small>
            </span>
            <span class="icono">chevron_right</span>
          </a>
        }
      </div>

      <section aria-labelledby="t-accesos">
        <h2 id="t-accesos" class="seccion-titulo">Accesos rápidos</h2>
        <div class="accesos">
          <a routerLink="/personas"><span class="pastilla"><span class="icono">person_add</span></span>Nueva persona</a>
          <a routerLink="/ventas"><span class="pastilla"><span class="icono">point_of_sale</span></span>Nueva venta</a>
          <a routerLink="/tareas"><span class="pastilla"><span class="icono">flag</span></span>Reportar algo</a>
          @if (auth.puede('miembros') || auth.tieneHogar()) {
            <a routerLink="/hogares/asistencia"><span class="pastilla"><span class="icono">how_to_reg</span></span>Registrar asistencia</a>
          }
          @if (auth.puede('tesoreria')) {
            <a routerLink="/tesoreria"><span class="pastilla"><span class="icono">payments</span></span>Ingresos</a>
          }
        </div>
      </section>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else {
        <div class="estadisticas" aria-label="Resumen">
          <div class="estadistica">
            <div class="etiqueta">Miembros</div>
            <div class="valor">{{ miembros() }}</div>
            <div class="detalle">registrados</div>
          </div>
          <div class="estadistica">
            <div class="etiqueta">Visitantes</div>
            <div class="valor">{{ visitantes() }}</div>
            <div class="detalle">{{ enSeguimiento().length }} en seguimiento</div>
          </div>
          <div class="estadistica">
            <div class="etiqueta">Eventos próximos</div>
            <div class="valor">{{ proximosEventos().length }}</div>
            <div class="detalle">programados</div>
          </div>
          @if (auth.puede('tesoreria')) {
            <div class="estadistica">
              <div class="etiqueta">Ingresos del mes</div>
              <div class="valor">{{ moneda(ingresosMes()) }}</div>
              <div class="detalle">entradas</div>
            </div>
            <div class="estadistica">
              <div class="etiqueta">Pagos del mes</div>
              <div class="valor">{{ moneda(egresosMes()) }}</div>
              <div class="detalle">egresos</div>
            </div>
            <div class="estadistica" [class.positivo]="saldoMes() >= 0" [class.negativo]="saldoMes() < 0">
              <div class="etiqueta">Saldo del mes</div>
              <div class="valor">{{ moneda(saldoMes()) }}</div>
              <div class="detalle">
                <span class="icono">{{ saldoMes() >= 0 ? 'arrow_upward' : 'arrow_downward' }}</span>{{ saldoMes() >= 0 ? 'positivo' : 'negativo' }}
              </div>
            </div>
          }
          @if (auth.puede('cuadre') || auth.puede('ventas')) {
            <div class="estadistica">
              <div class="etiqueta">Ventas del mes</div>
              <div class="valor">{{ moneda(ventasMes()) }}</div>
              <div class="detalle">vendido</div>
            </div>
          }
        </div>

        <div class="bloques">
          @if (auth.puede('tesoreria')) {
            <app-resumen-finanzas />
          }

          @if (ministerios().length) {
            <section class="tarjeta" style="--modulo: var(--c-ministerios)" aria-labelledby="t-nec">
              <div class="tarjeta-cabecera">
                <h2 id="t-nec">Necesidades por ministerio</h2>
                <a routerLink="/ministerios/necesidades">Ver necesidades</a>
              </div>
              <app-semaforo-necesidades [ministerios]="ministerios()" [necesidades]="necesidades()" />
            </section>
          }

          @if (avisosPago().length) {
            <section class="tarjeta avisos" style="--modulo: var(--c-tesoreria)" aria-labelledby="t-pagos">
              <div class="tarjeta-cabecera">
                <h2 id="t-pagos">Pagos por vencer</h2>
                <a routerLink="/tesoreria/recurrentes">Pagos recurrentes</a>
              </div>
              <ul class="lista-simple">
                @for (p of avisosPago(); track p.id) {
                  <li>
                    <span>
                      <strong>{{ p['concepto'] }}</strong><br />
                      <span class="texto-2 pequeno">{{ moneda(p['monto']) }} · {{ fecha(p['proximaFecha']) }}</span>
                    </span>
                    <span class="insignia" [class]="p.dias < 0 ? 'rojo' : p.dias <= 2 ? 'ambar' : 'azul'">{{ textoDias(p.dias) }}</span>
                  </li>
                }
              </ul>
            </section>
          }
        </div>

        <div class="rejilla">
          <section class="tarjeta" style="--modulo: var(--c-miembros)" aria-labelledby="t-cumple">
            <div class="tarjeta-cabecera">
              <h2 id="t-cumple">Cumpleaños (30 días)</h2>
              <a routerLink="/cumpleanos">Ver todos</a>
            </div>
            @if (!cumpleanos().length) {
              <p class="texto-2">No hay cumpleaños próximos.</p>
            } @else {
              <ul class="lista-simple">
                @for (c of cumpleanos(); track c.persona.id) {
                  <li>
                    <span style="display: flex; align-items: center; gap: 12px">
                      <span class="avatar-iniciales">{{ iniciales(c.persona) }}</span>
                      <span>
                        <strong>{{ nombre(c.persona) }}</strong><br />
                        <span class="texto-2 pequeno">Cumple {{ c.edad }} años</span>
                      </span>
                    </span>
                    <span class="insignia" [class]="c.dias === 0 ? 'morado' : c.dias <= 7 ? 'ambar' : 'azul'">
                      @if (c.dias === 0) {
                        <span class="icono">cake</span>
                      }
                      {{ c.dias === 0 ? '¡Hoy!' : c.dias === 1 ? 'Mañana' : 'en ' + c.dias + ' días' }}
                    </span>
                  </li>
                }
              </ul>
            }
          </section>

          <section class="tarjeta" style="--modulo: var(--c-eventos)" aria-labelledby="t-eventos">
            <div class="tarjeta-cabecera">
              <h2 id="t-eventos">Próximos eventos y cultos</h2>
              <a routerLink="/eventos">Ver calendario</a>
            </div>
            @if (!proximosEventos().length) {
              <p class="texto-2">No hay eventos programados.</p>
            } @else {
              <ul class="lista-simple">
                @for (e of proximosEventos().slice(0, 6); track e.id) {
                  <li>
                    <a [routerLink]="['/eventos', e.id]" style="color: inherit; text-decoration: none">
                      <strong>{{ e['titulo'] }}</strong><br />
                      <span class="texto-2 pequeno">{{ fecha(e['fecha']) }} {{ e['hora'] ? '· ' + e['hora'] : '' }}</span>
                    </a>
                    <span class="insignia" [class]="tipoEvento(e['tipo'])?.color ?? 'gris'">{{ tipoEvento(e['tipo'])?.etiqueta }}</span>
                  </li>
                }
              </ul>
            }
          </section>

          <section class="tarjeta" style="--modulo: var(--c-miembros)" aria-labelledby="t-seg">
            <div class="tarjeta-cabecera">
              <h2 id="t-seg">Visitantes en seguimiento</h2>
              <a routerLink="/personas">Ver personas</a>
            </div>
            @if (!enSeguimiento().length) {
              <p class="texto-2">No hay visitantes en seguimiento.</p>
            } @else {
              <ul class="lista-simple">
                @for (p of enSeguimiento().slice(0, 6); track p.id) {
                  <li>
                    <span style="display: flex; align-items: center; gap: 12px">
                      <span class="avatar-iniciales">{{ iniciales(p) }}</span>
                      <strong>{{ nombre(p) }}</strong>
                    </span>
                    @if (p['telefono']) {
                      <a class="btn btn-icono" [href]="'tel:' + p['telefono']" aria-label="Llamar"><span class="icono">call</span></a>
                    }
                  </li>
                }
              </ul>
            }
          </section>
        </div>
      }
    </div>
  `,
})
export class Inicio {
  private api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly cargando = signal(true);
  readonly personas = signal<Registro[]>([]);
  readonly eventos = signal<Registro[]>([]);
  readonly ingresos = signal<Registro[]>([]);
  readonly egresos = signal<Registro[]>([]);
  readonly ventas = signal<Registro[]>([]);
  readonly recurrentes = signal<Registro[]>([]);
  readonly ministerios = signal<Registro[]>([]);
  readonly necesidades = signal<Registro[]>([]);
  readonly textoDias = textoDias;

  readonly fechaHoy = fechaLarga(hoy());
  readonly moneda = moneda;
  readonly fecha = fechaLarga;
  readonly nombre = nombreCompleto;

  /** Aviso "Tienes N tareas pendientes" debajo del saludo. */
  readonly tareasPendientes = computed(() => this.auth.tareas()?.pendientes ?? 0);
  readonly tareasVencidas = computed(() => this.auth.tareas()?.vencidas ?? 0);
  readonly primerNombre = computed(() => this.auth.usuario()?.nombre.split(' ')[0] ?? '');
  readonly miembros = computed(() => this.personas().filter((p) => p['tipo'] === 'miembro').length);
  readonly visitantes = computed(() => this.personas().filter((p) => p['tipo'] === 'visitante').length);
  readonly enSeguimiento = computed(() => this.personas().filter((p) => p['etapa'] === 'seguimiento_visitante'));
  readonly proximosEventos = computed(() =>
    this.eventos()
      .filter((e) => e['estado'] !== 'cancelado')
      .sort((a, b) => (a['fecha'] + (a['hora'] ?? '')).localeCompare(b['fecha'] + (b['hora'] ?? ''))),
  );
  readonly cumpleanos = computed(() =>
    this.personas()
      .map((persona) => ({ persona, ...proximoCumpleanos(persona['fechaNacimiento'])! }))
      .filter((c) => c.dias !== undefined && c.dias <= 30)
      .sort((a, b) => a.dias - b.dias),
  );
  readonly suma = (l: Registro[], campo: string) => l.reduce((s, r) => s + (Number(r[campo]) || 0), 0);
  readonly ingresosMes = computed(() => this.suma(this.ingresos(), 'monto'));
  readonly egresosMes = computed(() => this.suma(this.egresos(), 'monto'));
  readonly ventasMes = computed(() => this.suma(this.ventas(), 'total'));
  readonly saldoMes = computed(() => this.ingresosMes() - this.egresosMes());
  /** Pagos recurrentes activos dentro de su periodo de aviso (o ya vencidos). */
  readonly avisosPago = computed(() =>
    this.recurrentes()
      .filter((p) => p['activo'] !== false && p['proximaFecha'])
      .map((p): Registro & { dias: number } => ({ ...p, dias: diasHasta(p['proximaFecha']) }))
      .filter((p) => p.dias <= (Number(p['diasAviso']) || 0))
      .sort((a, b) => a.dias - b.dias),
  );

  constructor() {
    this.cargar();
  }

  /** Iniciales para el avatar ("Ana Flores" → "AF"). */
  iniciales(p: Registro) {
    return ((p['nombre'] ?? '')[0] ?? '').toUpperCase() + ((p['apellido'] ?? '')[0] ?? '').toUpperCase();
  }

  tipoEvento(v: string) {
    return TIPO_EVENTO.find((o) => o.valor === v);
  }

  private async cargar() {
    const mes = { desde: primerDiaMes(), hasta: ultimoDiaMes() };
    const seguro = (p: Promise<Registro[]>) => p.catch(() => [] as Registro[]);
    const [personas, eventos, ventas, ministerios, necesidades] = await Promise.all([
      seguro(this.api.listar('personas', {}, true)),
      seguro(this.api.listar('eventos', { desde: hoy() })),
      seguro(this.api.listar('ventas', mes)),
      seguro(this.api.listar('ministerios')),
      seguro(this.api.listar('necesidades')),
    ]);
    this.ministerios.set(ministerios);
    this.necesidades.set(necesidades);
    this.personas.set(personas);
    this.eventos.set(eventos);
    this.ventas.set(ventas);
    if (this.auth.puede('tesoreria')) {
      const [ing, egr, rec] = await Promise.all([
        seguro(this.api.listar('ingresos', mes)),
        seguro(this.api.listar('egresos', mes)),
        seguro(this.api.listar('pagos-recurrentes')),
      ]);
      this.ingresos.set(ing);
      this.egresos.set(egr);
      this.recurrentes.set(rec);
    }
    this.cargando.set(false);
  }
}
