import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { moneda } from '../core/utilidades';
import { estadoConteo, grupoIngreso, INGRESOS, METODO_PAGO, resumenIngresos, textoTipo, TIPO_INGRESO } from '../modulos.config';
import { FormularioCampos } from '../shared/formulario-campos';
import { Modal } from '../shared/modal';
import { TarjetaDesplegable } from '../shared/tarjeta-desplegable';

interface Suma {
  clave: string;
  etiqueta: string;
  monto: number;
}

/** Ingresos de una misma fecha y origen. */
interface Grupo {
  clave: string;
  titulo: string;
  registros: Registro[];
  total: number;
  detalle: string;
  estado: ReturnType<typeof estadoConteo>;
  verificado: boolean;
  contador: string;
  testigo: string;
}

/** Tarjeta completa para imprimir. */
export interface ConteoImpreso {
  ids: string[];
  fecha: string;
  nombre: string;
}

interface Conteo {
  impreso: ConteoImpreso;
  titulo: string;
  ids: string[];
  total: number;
  metodos: Suma[];
  conceptos: Suma[];
  /** Aclaración cuando lo que se confirma no es igual a lo que se ve en la tarjeta. */
  nota: string;
}

const ICONOS_METODO: Partial<Record<string, string>> = { efectivo: 'payments', transferencia: 'account_balance', qr: 'qr_code_2' };

const sumar = (l: Registro[]) => l.reduce((s, r) => s + (Number(r['monto']) || 0), 0);
const unicos = (l: Registro[], campo: string) => [...new Set(l.map((r) => String(r[campo] ?? '').trim()).filter(Boolean))].join(', ');
const simple = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

function agrupar(lista: Registro[], etiqueta: (r: Registro) => string): Suma[] {
  const m = new Map<string, number>();
  for (const r of lista) m.set(etiqueta(r), (m.get(etiqueta(r)) ?? 0) + (Number(r['monto']) || 0));
  return [...m].map(([clave, monto]) => ({ clave, etiqueta: clave, monto })).sort((a, b) => b.monto - a.monto);
}

/** Tarjetas desplegables por servicio, con la confirmación del conteo (quién contó y testigo). */
@Component({
  selector: 'app-detalle-conteo',
  imports: [FormsModule, RouterLink, Modal, FormularioCampos, TarjetaDesplegable],
  template: `
    @for (g of grupos(); track g.clave) {
      @let abierto = abiertos().has(g.clave);
      <app-tarjeta-desplegable [titulo]="g.titulo" [detalle]="g.detalle" [total]="moneda(g.total)" [estado]="g.estado" [abierta]="abierto" (alternar)="alternar(g.clave)">
        @if (abierto) {
          <ul>
            @for (r of g.registros; track r.id) {
              <li>
                <span class="concepto">
                  <span class="insignia" [class]="color(r)">{{ concepto(r) }}</span>
                </span>
                <span class="hogar-nombre texto-2">{{ detalle(r) }}</span>
                <span class="metodo"><span class="icono">{{ icono(r['metodo']) }}</span> {{ nombreMetodo(r['metodo']) }}</span>
                <strong class="monto tnum">{{ moneda(r['monto']) }}</strong>
                <span class="botones">
                  <a class="btn btn-icono" [routerLink]="['/tesoreria/recibo', r.id]" title="Ver recibo" [attr.aria-label]="'Ver recibo de ' + concepto(r)">
                    <span class="icono">receipt_long</span>
                  </a>
                  @if (r['verificado']) {
                    <span class="icono candado" title="Conteo verificado: no se puede cambiar" role="img" aria-label="Conteo verificado">lock</span>
                  } @else {
                    <button class="btn btn-icono" type="button" title="Editar" [attr.aria-label]="'Editar ' + concepto(r)" (click)="editar(r)">
                      <span class="icono">edit</span>
                    </button>
                    <button class="btn btn-icono" type="button" title="Anular" [attr.aria-label]="'Anular ' + concepto(r)" (click)="anular(r)">
                      <span class="icono rojo-texto">block</span>
                    </button>
                  }
                </span>
              </li>
            }
          </ul>
          <footer>
            <span class="texto-2">Contó: {{ g.contador || '—' }} · Testigo: {{ g.testigo || '—' }}</span>
            @if (!g.verificado) {
              <button class="btn btn-primario" type="button" (click)="abrirConteo(g)">Confirmar conteo</button>
            } @else {
              <span class="acciones">
                @if (auth.esAdmin()) {
                  <button class="btn" type="button" [disabled]="ocupado()" (click)="reabrir(g)"><span class="icono">lock_open</span> Reabrir conteo</button>
                }
                <button class="btn" type="button" (click)="imprimir.emit(impresoDe(g))"><span class="icono">print</span> Imprimir conteo</button>
              </span>
            }
          </footer>
        }
      </app-tarjeta-desplegable>
    }

    <app-modal [abierto]="!!conteo()" titulo="Confirmar conteo" [angosto]="true" (cerrar)="conteo.set(null)">
      @if (conteo(); as c) {
        <form class="conteo" (ngSubmit)="confirmar()">
          <p class="texto-2 servicio-nombre">{{ c.titulo }}</p>
          <div class="total">
            <span>Total a confirmar</span>
            <strong class="tnum">{{ moneda(c.total) }}</strong>
            <div class="por-metodo">
              @for (m of c.metodos; track m.clave) {
                <span class="tnum" [title]="nombreMetodo(m.clave)">
                  <span class="icono" aria-hidden="true">{{ icono(m.clave) }}</span>
                  <span class="solo-lector">{{ nombreMetodo(m.clave) }}</span>
                  {{ moneda(m.monto) }}
                </span>
              }
            </div>
          </div>
          <dl>
            @for (f of c.conceptos; track f.clave) {
              <div><dt>{{ f.etiqueta }}</dt><dd class="tnum">{{ moneda(f.monto) }}</dd></div>
            }
          </dl>
          @if (c.nota) {
            <p class="texto-2 pequeno nota">{{ c.nota }}</p>
          }
          <div class="campo">
            <label for="conteo-contador">¿Quién contó?</label>
            <input id="conteo-contador" name="contador" type="text" maxlength="120" autocomplete="off" placeholder="Nombre de quien contó" [ngModel]="contador()" (ngModelChange)="contador.set($event)" />
          </div>
          <div class="campo">
            <label for="conteo-testigo">Testigo</label>
            <input id="conteo-testigo" name="testigo" type="text" maxlength="120" autocomplete="off" placeholder="Nombre del testigo" aria-describedby="conteo-ayuda" [attr.aria-invalid]="mismaPersona()" [ngModel]="testigo()" (ngModelChange)="testigo.set($event)" />
          </div>
          <p id="conteo-ayuda" class="pequeno ayuda-testigo" [class.rojo-texto]="mismaPersona()" [class.texto-2]="!mismaPersona()">El testigo debe ser otra persona.</p>
          <button class="btn btn-primario" type="submit" [disabled]="!puedeConfirmar()">{{ ocupado() ? 'Confirmando…' : 'Confirmar conteo' }}</button>
          <button class="btn" type="button" (click)="conteo.set(null)">Cancelar</button>
        </form>
      }
    </app-modal>

    <app-modal [abierto]="editando()" titulo="Editar ingreso" (cerrar)="editando.set(false)">
      <form id="form-ingreso" #f="ngForm" (ngSubmit)="guardar(f.invalid)">
        <app-formulario-campos [campos]="campos" [modelo]="borrador" [relaciones]="relaciones()" />
      </form>
      <ng-container pie>
        <button class="btn" type="button" (click)="editando.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-ingreso" [disabled]="ocupado()"><span class="icono">save</span> {{ ocupado() ? 'Guardando…' : 'Guardar' }}</button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    :host {
      display: grid;
      gap: 12px;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: grid;
      grid-template-columns: minmax(150px, 1fr) minmax(0, 1.4fr) 140px 120px 92px;
      align-items: center;
      gap: 12px;
      padding: 8px 16px;
      border-top: 1px solid var(--borde);
    }
    .metodo {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      .icono {
        font-size: 20px;
        color: var(--texto-2);
      }
    }
    .monto {
      text-align: right;
      white-space: nowrap;
    }
    .botones {
      display: flex;
      align-items: center;
      justify-content: flex-end;
    }
    .candado {
      width: 40px;
      text-align: center;
      font-size: 20px;
      color: var(--exito);
    }
    footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-top: 1px solid var(--borde);
    }
    @media (max-width: 767px) {
      li {
        grid-template-columns: 1fr auto;
        gap: 4px 12px;
        padding: 12px 16px;
      }
      .concepto { grid-area: 1 / 1; }
      .monto { grid-area: 1 / 2; }
      .hogar-nombre {
        grid-column: 1 / -1;
        grid-row: 2;
        &:empty { display: none; }
      }
      .metodo { grid-area: 3 / 1; }
      .botones { grid-area: 3 / 2; }
      footer .btn {
        width: 100%;
        justify-content: center;
      }
    }

    .conteo {
      display: grid;
      gap: 12px;
      p {
        margin: 0;
      }
      .btn {
        width: 100%;
        justify-content: center;
      }
      .ayuda-testigo {
        margin-top: -4px;
      }
    }
    .total {
      display: grid;
      gap: 4px;
      padding: 18px 20px;
      border-radius: 16px;
      background: var(--degradado);
      color: #fff;
      > strong {
        font: 800 32px/1.2 var(--fuente-titulo);
      }
    }
    .por-metodo {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 18px;
      > span {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .icono {
        font-size: 20px;
      }
    }
    dl {
      margin: 0;
      div {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 0;
        border-bottom: 1px solid var(--borde);
      }
      dd {
        margin: 0;
        font-weight: 700;
      }
    }
    .solo-lector {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  `,
})
export class DetalleConteo {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly auth = inject(AuthService);

  /** Ingresos visibles (con los filtros de método y origen). */
  readonly ingresos = input.required<Registro[]>();
  /** Todos los ingresos del periodo: el conteo de un servicio se confirma completo aunque haya un filtro. */
  readonly todos = input.required<Registro[]>();
  readonly tipos = input<Registro[]>([]);
  readonly origenes = input<Registro[]>([]);
  readonly celulas = input<Registro[]>([]);
  readonly eventos = input<Registro[]>([]);
  /** Se confirmó, editó o anuló algo: hay que volver a leer los ingresos. */
  readonly cambio = output<void>();
  /** Se confirmó el conteo de una tarjeta: hay que actualizar los ingresos e imprimirla. */
  readonly confirmado = output<ConteoImpreso>();
  /** Volver a imprimir una tarjeta ya verificada. */
  readonly imprimir = output<ConteoImpreso>();

  readonly moneda = moneda;
  readonly campos = INGRESOS.campos;
  readonly abiertos = signal<ReadonlySet<string>>(new Set());
  readonly conteo = signal<Conteo | null>(null);
  readonly contador = signal('');
  readonly testigo = signal('');
  readonly ocupado = signal(false);
  readonly editando = signal(false);
  readonly relaciones = signal<Record<string, Registro[]>>({});
  borrador: Record<string, any> = {};

  private readonly porServicio = computed(() => {
    const m = new Map<string, Registro[]>();
    for (const r of this.todos()) {
      const { clave } = this.grupoDe(r);
      m.set(clave, [...(m.get(clave) ?? []), r]);
    }
    return m;
  });

  /** Tarjetas, de la más reciente a la más antigua. */
  readonly grupos = computed<Grupo[]>(() => {
    const m = new Map<string, Registro[]>();
    for (const r of this.ingresos()) {
      const { clave } = this.grupoDe(r);
      m.set(clave, [...(m.get(clave) ?? []), r]);
    }
    return [...m]
      .map(([clave, registros]) => {
        const completo = this.porServicio().get(clave) ?? registros;
        return {
          clave,
          titulo: this.grupoDe(registros[0]).titulo,
          detalle: resumenIngresos(registros),
          estado: estadoConteo(completo),
          registros,
          total: sumar(registros),
          verificado: completo.every((r) => r['verificado']),
          contador: unicos(completo, 'contador'),
          testigo: unicos(completo, 'testigo'),
        };
      })
      .sort((a, b) => String(b.registros[0]['fecha']).localeCompare(String(a.registros[0]['fecha'])) || a.titulo.localeCompare(b.titulo));
  });

  readonly mismaPersona = computed(() => !!simple(this.contador()) && simple(this.contador()) === simple(this.testigo()));
  readonly puedeConfirmar = computed(() => !this.ocupado() && !!simple(this.contador()) && !!simple(this.testigo()) && !this.mismaPersona());

  private grupoDe(r: Registro) {
    return grupoIngreso(r, this.origenes(), this.eventos());
  }

  concepto(r: Registro) {
    return textoTipo(r, this.tipos());
  }

  /** Nombre de la iglesia en el hogar, si viene de una. */
  detalle(r: Registro) {
    return r['origen'] === 'celula' ? String(this.celulas().find((c) => c.id === r['celulaId'])?.['nombre'] ?? '') : '';
  }

  color(r: Registro) {
    return TIPO_INGRESO.find((t) => t.valor === r['tipo'])?.color ?? 'morado';
  }

  nombreMetodo(m: string) {
    return METODO_PAGO.find((o) => o.valor === m)?.etiqueta ?? 'Sin especificar';
  }

  icono(m: string) {
    return ICONOS_METODO[m] ?? 'payments';
  }

  alternar(clave: string) {
    this.abiertos.update((s) => {
      const n = new Set(s);
      if (!n.delete(clave)) n.add(clave);
      return n;
    });
  }

  impresoDe(g: Grupo): ConteoImpreso {
    const completo = this.porServicio().get(g.clave) ?? g.registros;
    return { ids: completo.map((r) => r.id), fecha: String(completo[0]['fecha']), nombre: g.titulo.slice(g.titulo.indexOf(' · ') + 3) };
  }

  abrirConteo(g: Grupo) {
    const completo = this.porServicio().get(g.clave) ?? g.registros;
    const pendientes = completo.filter((r) => !r['verificado']);
    const notas = [
      pendientes.length < completo.length ? 'Solo se confirma lo pendiente; lo demás de este servicio ya está verificado.' : '',
      completo.length > g.registros.length ? 'Incluye también los registros que el filtro no muestra.' : '',
    ];
    // Si al registrar ya se escribieron los nombres, se proponen aquí.
    this.contador.set(String(pendientes.find((r) => r['contador'])?.['contador'] ?? ''));
    this.testigo.set(String(pendientes.find((r) => r['testigo'])?.['testigo'] ?? ''));
    this.conteo.set({
      impreso: this.impresoDe(g),
      titulo: g.titulo,
      ids: pendientes.map((r) => r.id),
      total: sumar(pendientes),
      metodos: agrupar(pendientes, (r) => String(r['metodo'] ?? '')),
      conceptos: agrupar(pendientes, (r) => this.concepto(r)),
      nota: notas.filter(Boolean).join(' '),
    });
  }

  async confirmar() {
    const c = this.conteo();
    if (!c || !this.puedeConfirmar()) return;
    await this.enviar(async () => {
      try {
        await this.api.post('ingresos/confirmar-conteo', { ids: c.ids, total: c.total, contador: this.contador(), testigo: this.testigo() });
      } catch (e) {
        // Puede que los ingresos hayan cambiado: se muestra el total nuevo.
        this.refrescar();
        throw e;
      } finally {
        this.conteo.set(null);
      }
      this.notif.exito('Conteo verificado');
      this.api.invalidar('ingresos');
      this.confirmado.emit(c.impreso);
    });
  }

  async reabrir(g: Grupo) {
    if (!this.notif.confirmar(`¿Reabrir el conteo de "${g.titulo}"? Volverá a quedar pendiente de verificar.`)) return;
    const ids = (this.porServicio().get(g.clave) ?? g.registros).map((r) => r.id);
    await this.enviar(async () => {
      await this.api.post('ingresos/reabrir-conteo', { ids });
      this.notif.exito('Conteo reabierto');
      this.refrescar();
    });
  }

  async editar(r: Registro) {
    this.borrador = { ...r };
    this.editando.set(true);
    const colecciones = [...new Set(this.campos.flatMap((c) => [c.relacion, c.opcionesDesde]).filter((x): x is string => !!x))];
    const listas = await Promise.all(colecciones.map((c) => this.api.listar(c, {}, true).catch(() => [])));
    this.relaciones.set(Object.fromEntries(colecciones.map((c, i) => [c, listas[i]])));
  }

  async guardar(invalido: boolean | null) {
    if (invalido) return this.notif.error('Revisa los campos obligatorios');
    const datos = Object.fromEntries(this.campos.map((c) => [c.clave, this.borrador[c.clave] ?? '']));
    await this.enviar(async () => {
      await this.api.actualizar('ingresos', this.borrador['id'], datos);
      this.notif.exito('Ingreso guardado');
      this.editando.set(false);
      this.refrescar();
    });
  }

  async anular(r: Registro) {
    if (!this.notif.confirmar(`¿Anular "${this.concepto(r)}" de ${moneda(r['monto'])}? Se elimina del registro y no se puede deshacer.`)) return;
    await this.enviar(async () => {
      await this.api.eliminar('ingresos', r.id);
      this.notif.exito('Ingreso anulado');
      this.refrescar();
    });
  }

  private refrescar() {
    this.api.invalidar('ingresos');
    this.cambio.emit();
  }

  private async enviar(accion: () => Promise<void>) {
    this.ocupado.set(true);
    try {
      await accion();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
