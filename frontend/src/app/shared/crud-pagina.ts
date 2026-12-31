import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Opcion, Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { descargarCSV, fechaCorta, legible, moneda, nombreCompleto, primerDiaMes, sinMeta, ultimoDiaMes } from '../core/utilidades';
import type { AccionExtra, Campo, ConfigCrud } from './crud.config';
import { FormularioCampos } from './formulario-campos';
import { Modal } from './modal';
import { TarjetaDesplegable } from './tarjeta-desplegable';

const normalizar = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/**
 * Página CRUD genérica: lista (tabla en escritorio, tarjetas en teléfono), búsqueda, filtros,
 * rango de fechas, total, exportación CSV y formulario en modal. Se configura con ConfigCrud.
 */
@Component({
  selector: 'app-crud-pagina',
  imports: [FormsModule, NgTemplateOutlet, RouterLink, Modal, FormularioCampos, TarjetaDesplegable],
  host: { '[style.--modulo]': 'colorModulo()' },
  styles: `
    .alternar {
      min-width: 112px;
      justify-content: center;
      color: var(--texto-2);
      &.encendido {
        color: var(--i-verde-t);
        border-color: color-mix(in srgb, var(--exito) 45%, transparent);
        background: var(--i-verde-f);
      }
    }
    .tarjetas {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
      .tabla-contenedor {
        border: 0;
        border-radius: 0;
        box-shadow: none;
      }
    }
    .total-general {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 16px;
      strong {
        font-size: 18px;
      }
    }
    tr.apagado td:not(.acciones-celda) {
      opacity: 0.55;
    }
  `,
  template: `
    @let c = config();
    <div class="pagina">
      <div class="pagina-encabezado">
        <div>
          <h1><span class="icono">{{ c.icono }}</span>{{ c.titulo }}</h1>
          @if (c.descripcion) {
            <p>{{ c.descripcion }}</p>
          }
        </div>
        <div class="acciones">
          <button class="btn" type="button" (click)="exportar()" [disabled]="!filtrados().length">
            <span class="icono">download</span> CSV
          </button>
          @if (puedeEscribir()) {
            <button class="btn btn-primario fab-movil" type="button" (click)="nuevo()">
              <span class="icono">add</span> Nuevo
            </button>
          }
        </div>
      </div>

      <ng-content />

      <div class="barra-filtros">
        <div class="buscador campo">
          <span class="icono">search</span>
          <input type="search" placeholder="Buscar…" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
        @for (f of camposFiltro(); track f.clave) {
          <select class="control" [ngModel]="filtros()[f.clave] ?? ''" (ngModelChange)="filtrar(f.clave, $event)" [attr.aria-label]="f.etiqueta">
            <option value="">{{ f.etiqueta }}: todos</option>
            @for (o of opcionesDe(f); track o.valor) {
              <option [value]="o.valor">{{ o.etiqueta }}</option>
            }
          </select>
        }
        @if (c.filtroFecha) {
          <input class="control" type="date" aria-label="Desde" [ngModel]="desde()" (ngModelChange)="desde.set($event); cargar()" />
          <input class="control" type="date" aria-label="Hasta" [ngModel]="hasta()" (ngModelChange)="hasta.set($event); cargar()" />
        }
      </div>

      @if (cargando()) {
        <div class="cargando"></div>
      } @else if (!filtrados().length) {
        <div class="tarjeta vacio-estado">
          <span class="icono">{{ c.icono }}</span>
          No hay registros{{ items().length ? ' con esos filtros' : ' todavía' }}.
        </div>
      } @else {
        @if (c.tarjetas) {
          <div class="tarjetas">
            @for (g of grupos(); track g.clave) {
              @let abierta = abiertas().has(g.clave);
              <app-tarjeta-desplegable
                [titulo]="g.titulo"
                [detalle]="g.detalle"
                [total]="g.total"
                [estado]="g.estado"
                [abierta]="abierta"
                (alternar)="alternarTarjeta(g.clave)"
              >
                @if (abierta) {
                  <ng-container [ngTemplateOutlet]="tabla" [ngTemplateOutletContext]="{ $implicit: g.registros }" />
                }
              </app-tarjeta-desplegable>
            }
            @if (c.totalizar) {
              <div class="total-general"><span>Total ({{ filtrados().length }} registros)</span><strong class="tnum">{{ total(filtrados()) }}</strong></div>
            }
          </div>
        } @else {
          <ng-container [ngTemplateOutlet]="tabla" [ngTemplateOutletContext]="{ $implicit: filtrados() }" />
        }
      }
    </div>

    <ng-template #tabla let-lista>
        <div class="tabla-contenedor">
          <table class="tabla">
            <thead>
              <tr>
                @for (campo of columnas(); track campo.clave) {
                  <th [class.num]="campo.tipo === 'moneda' || campo.tipo === 'numero'">{{ campo.etiquetaTabla ?? campo.etiqueta }}</th>
                }
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (it of lista; track it.id) {
                <tr [class.apagado]="c.alternar && it[c.alternar.campo] === false">
                  @for (campo of columnas(); track campo.clave) {
                    @let v = celda(it, campo);
                    <td
                      [attr.data-label]="campo.etiquetaTabla ?? campo.etiqueta"
                      [class.principal]="campo.clave === c.campoPrincipal"
                      [class.num]="campo.tipo === 'moneda' || campo.tipo === 'numero'"
                      [class.vacio]="!v.texto"
                    >
                      @if (v.insignia) {
                        <span class="insignia" [class]="v.color ?? 'gris'">{{ v.texto }}</span>
                      } @else {
                        {{ v.texto }}
                      }
                    </td>
                  }
                  <td class="acciones-celda">
                    @if (c.alternar && puedeEditar()) {
                      @let encendido = it[c.alternar.campo] !== false;
                      @let estado = encendido ? c.alternar.si : c.alternar.no;
                      <button
                        class="btn alternar"
                        type="button"
                        [class.encendido]="encendido"
                        [attr.aria-pressed]="encendido"
                        [title]="encendido ? 'Toca para ocultarlo' : 'Toca para mostrarlo'"
                        [disabled]="alternando() === it.id"
                        (click)="alternar(it)"
                      >
                        <span class="icono">{{ estado.icono }}</span> {{ estado.etiqueta }}
                      </button>
                    }
                    @for (a of c.acciones ?? []; track a.etiqueta) {
                      @if (!puedeAccion(a, it)) {
                      } @else if (a.clave) {
                        <button class="btn" type="button" (click)="accionar.emit({ clave: a.clave, registro: it })" [attr.aria-label]="a.etiqueta + ': ' + titulo(it)">
                          <span class="icono">{{ a.icono }}</span> {{ a.etiqueta }}
                        </button>
                      } @else {
                        <a class="btn btn-icono" [routerLink]="a.ruta ? a.ruta(it) : null" [title]="a.etiqueta" [attr.aria-label]="a.etiqueta">
                          <span class="icono">{{ a.icono }}</span>
                        </a>
                      }
                    }
                    @let candado = c.bloqueado?.si(it);
                    @if (candado && puedeEditar()) {
                      <span class="insignia verde" [title]="c.bloqueado!.motivo"><span class="icono">lock</span> Verificado</span>
                    }
                    @if (puedeEditar() && !candado) {
                      <button class="btn btn-icono" type="button" (click)="editar(it)" title="Editar" aria-label="Editar">
                        <span class="icono">edit</span>
                      </button>
                    }
                    @if (puedeBorrar() && !candado) {
                      <button class="btn btn-icono" type="button" (click)="eliminar(it)" title="Eliminar" aria-label="Eliminar">
                        <span class="icono rojo-texto">delete</span>
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
            @if (c.totalizar) {
              <tfoot>
                @let antes = columnaTotal();
                @let despues = columnas().length - antes - 1;
                <tr>
                  @if (antes > 0) {
                    <td [attr.colspan]="antes" class="vacio texto-2">Total ({{ lista.length }} registros)</td>
                  }
                  <td [attr.data-label]="'Total (' + lista.length + ' registros)'" class="num">{{ total(lista) }}</td>
                  @if (despues > 0) {
                    <td [attr.colspan]="despues" class="vacio"></td>
                  }
                  <td class="vacio"></td>
                </tr>
              </tfoot>
            }
          </table>
        </div>
    </ng-template>

    <app-modal [abierto]="modalAbierto()" [titulo]="(borrador['id'] ? 'Editar ' : 'Nuevo ') + c.singular" (cerrar)="modalAbierto.set(false)">
      <form id="form-crud" #f="ngForm" (ngSubmit)="guardar(f.invalid)">
        <app-formulario-campos [campos]="c.campos" [modelo]="borrador" [relaciones]="relaciones()" />
      </form>
      <ng-container pie>
        <button class="btn" type="button" (click)="modalAbierto.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="submit" form="form-crud" [disabled]="guardando()">
          <span class="icono">save</span> {{ guardando() ? 'Guardando…' : 'Guardar' }}
        </button>
      </ng-container>
    </app-modal>
  `,
})
export class CrudPagina {
  readonly config = input.required<ConfigCrud>();
  /** Se pulsó una acción con "clave" en una fila (p. ej. Entrega en el inventario). */
  readonly accionar = output<{ clave: string; registro: Registro }>();

  private api = inject(ApiService);
  private auth = inject(AuthService);
  private notif = inject(NotificacionesService);

  readonly items = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly relaciones = signal<Record<string, Registro[]>>({});
  readonly busqueda = signal('');
  readonly filtros = signal<Partial<Record<string, string>>>({});
  readonly desde = signal('');
  readonly hasta = signal('');
  readonly modalAbierto = signal(false);
  readonly guardando = signal(false);
  /** Id del registro cuyo botón de visible/oculto se está guardando. */
  readonly alternando = signal<string | null>(null);
  borrador: Record<string, any> = {};

  readonly colorModulo = computed(() => `var(--c-${this.config().modulo})`);
  readonly puedeEscribir = computed(() => this.auth.puede(this.config().escribir));
  readonly puedeEditar = computed(() => this.auth.puede(this.config().editar ?? this.config().escribir));
  readonly puedeBorrar = computed(() => this.auth.puede(this.config().borrar));
  readonly columnas = computed(() => this.config().campos.filter((c) => c.enTabla));
  readonly camposFiltro = computed(() => this.config().campos.filter((c) => c.filtro));

  readonly filtrados = computed(() => {
    const q = normalizar(this.busqueda().trim());
    const f = this.filtros();
    let lista = this.items().filter((it) => Object.entries(f).every(([k, v]) => !v || String(it[k] ?? '') === v));
    if (q) {
      lista = lista.filter((it) =>
        normalizar(this.config().campos.map((c) => this.celda(it, c).texto).join(' ')).includes(q),
      );
    }
    return lista;
  });

  /** Cuántas columnas hay antes de la que se suma: el total queda debajo de su columna. */
  readonly columnaTotal = computed(() => Math.max(0, this.columnas().findIndex((c) => c.clave === this.config().totalizar)));

  /** Tarjetas abiertas (con "tarjetas" en la configuración). */
  readonly abiertas = signal<ReadonlySet<string>>(new Set());
  readonly grupos = computed(() => {
    const t = this.config().tarjetas;
    if (!t) return [];
    const rel = this.relaciones();
    const agrupar = (lista: Registro[]) => {
      const m = new Map<string, { clave: string; titulo: string; registros: Registro[] }>();
      for (const r of lista) {
        const g = t.grupo(r, rel);
        const previo = m.get(g.clave);
        if (previo) previo.registros.push(r);
        else m.set(g.clave, { ...g, registros: [r] });
      }
      return m;
    };
    const completos = agrupar(this.items());
    return [...agrupar(this.filtrados()).values()].map((g) => ({
      ...g,
      detalle: t.detalle(g.registros),
      total: this.total(g.registros),
      estado: t.estado?.(completos.get(g.clave)?.registros ?? g.registros) ?? null,
    }));
  });

  alternarTarjeta(clave: string) {
    this.abiertas.update((s) => {
      const n = new Set(s);
      if (!n.delete(clave)) n.add(clave);
      return n;
    });
  }

  total(lista: Registro[]) {
    const campo = this.config().totalizar;
    return campo ? moneda(lista.reduce((s, it) => s + (Number(it[campo]) || 0), 0)) : '';
  }

  constructor() {
    effect(() => {
      const c = this.config();
      untracked(() => {
        if (c.filtroFecha) {
          this.desde.set(primerDiaMes());
          this.hasta.set(ultimoDiaMes());
        }
        this.cargarRelaciones();
        this.cargar();
      });
    });
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const params: Record<string, string> = this.config().filtroFecha ? { desde: this.desde(), hasta: this.hasta() } : {};
      let lista = await this.api.listar(this.config().coleccion, params);
      const orden = this.config().ordenarPor;
      if (orden) lista = [...lista].sort((a, b) => String(a[orden] ?? '').localeCompare(String(b[orden] ?? '')));
      this.items.set(lista);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarRelaciones() {
    const colecciones = [
      ...new Set(this.config().campos.flatMap((c) => [c.relacion, c.opcionesDesde]).filter((x): x is string => !!x)),
    ];
    const resultado: Record<string, Registro[]> = {};
    await Promise.all(
      colecciones.map(async (col) => {
        try {
          const lista = await this.api.listar(col, {}, true);
          resultado[col] = [...lista].sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b)));
        } catch {
          resultado[col] = [];
        }
      }),
    );
    this.relaciones.set(resultado);
  }

  opcionesDe(campo: Campo): Opcion[] {
    if (campo.relacion) {
      return (this.relaciones()[campo.relacion] ?? []).map((r) => ({ valor: r.id, etiqueta: nombreCompleto(r) }));
    }
    const extra = campo.opcionesDesde ? (this.relaciones()[campo.opcionesDesde] ?? []) : [];
    return [...(campo.opciones ?? []), ...extra.map((r) => ({ valor: r.id, etiqueta: nombreCompleto(r) }))];
  }

  filtrar(clave: string, valor: string) {
    this.filtros.update((f) => ({ ...f, [clave]: valor }));
  }

  celda(it: Registro, campo: Campo): { texto: string; insignia?: boolean; color?: string } {
    const r = this.celdaBase(it, campo);
    const color = campo.colorCelda?.(it);
    if (color) return { texto: r.texto, insignia: true, color };
    return campo.textoCelda ? { ...r, texto: campo.textoCelda(it, r.texto) } : r;
  }

  private celdaBase(it: Registro, campo: Campo): { texto: string; insignia?: boolean; color?: string } {
    const v = it[campo.clave];
    switch (campo.tipo) {
      case 'select': {
        const o = this.opcionesDe(campo).find((op) => op.valor === v);
        return { texto: o?.etiqueta ?? legible(v), insignia: campo.insignia && !!v, color: o?.color };
      }
      case 'relacion': {
        const r = this.relaciones()[campo.relacion!]?.find((x) => x.id === v);
        return { texto: r ? nombreCompleto(r) : '' };
      }
      case 'moneda':
        return { texto: v === undefined || v === '' ? '' : moneda(v) };
      case 'fecha':
        return { texto: fechaCorta(v) };
      case 'booleano':
        return { texto: v ? 'Sí' : 'No', insignia: true, color: v ? 'verde' : 'gris' };
      default:
        return { texto: v === undefined || v === null ? '' : String(v) };
    }
  }

  puedeAccion(a: AccionExtra, it: Registro) {
    return (!a.acceso || this.auth.puede(a.acceso)) && (!a.visibleSi || a.visibleSi(it));
  }

  /** Texto del campo principal (nombre con el que se reconoce el registro). */
  titulo(it: Registro) {
    const principal = this.config().campos.find((c) => c.clave === this.config().campoPrincipal);
    return principal ? this.celda(it, principal).texto : '';
  }

  nuevo() {
    const b: Record<string, any> = {};
    for (const c of this.config().campos) {
      const d = typeof c.defecto === 'function' ? (c.defecto as () => unknown)() : c.defecto;
      b[c.clave] = d ?? (c.tipo === 'booleano' ? false : c.tipo === 'select' ? (c.opciones?.[0]?.valor ?? '') : '');
      // La iglesia en el hogar se preselecciona con la de quien está registrando.
      if (c.relacion === 'celulas' && !b[c.clave]) b[c.clave] = this.auth.usuario()?.celulaId ?? '';
    }
    this.borrador = b;
    this.modalAbierto.set(true);
  }

  editar(it: Registro) {
    this.borrador = { ...it };
    this.modalAbierto.set(true);
  }

  async guardar(invalido: boolean | null) {
    if (invalido) {
      this.notif.error('Revisa los campos obligatorios');
      return;
    }
    const datos: Record<string, unknown> = {};
    for (const c of this.config().campos) {
      let v = this.borrador[c.clave];
      if ((c.tipo === 'numero' || c.tipo === 'moneda') && (v === '' || v === null || v === undefined)) v = c.requerido ? v : 0;
      if (v === null || v === undefined) v = c.tipo === 'booleano' ? false : '';
      datos[c.clave] = v;
    }
    // Conserva campos no editables en el formulario (p. ej. listas de asistencia).
    const id = this.borrador['id'] as string | undefined;
    this.guardando.set(true);
    try {
      let guardado: Registro;
      if (id) {
        const extra = Object.fromEntries(
          Object.entries(this.borrador).filter(([k]) => !(k in datos) && !['id', 'creadoEn', 'actualizadoEn', 'creadoPor', 'creadoPorNombre', 'actualizadoPor'].includes(k)),
        );
        guardado = await this.api.actualizar(this.config().coleccion, id, { ...extra, ...datos });
      } else {
        guardado = await this.api.crear(this.config().coleccion, datos);
      }
      this.notif.exito(`${this.config().singular} guardado`);
      this.modalAbierto.set(false);
      // Deja abierta la tarjeta donde quedó lo que se acaba de guardar.
      const tarjeta = this.config().tarjetas?.grupo(guardado, this.relaciones()).clave;
      if (tarjeta) this.abiertas.update((s) => new Set(s).add(tarjeta));
      await this.cargar();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminar(it: Registro) {
    const nombre = this.titulo(it);
    if (!this.notif.confirmar(`¿Eliminar "${nombre}"? Esta acción no se puede deshacer.`)) return;
    try {
      await this.api.eliminar(this.config().coleccion, it.id);
      this.notif.exito('Eliminado');
      this.items.update((l) => l.filter((x) => x.id !== it.id));
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  /** Activa o desactiva el campo (p. ej. visible / oculto) sin abrir el formulario. */
  async alternar(it: Registro) {
    const a = this.config().alternar!;
    const nuevo = it[a.campo] === false;
    this.alternando.set(it.id);
    try {
      const r = await this.api.actualizar(this.config().coleccion, it.id, { ...sinMeta(it), [a.campo]: nuevo });
      this.items.update((l) => l.map((x) => (x.id === it.id ? { ...x, ...r } : x)));
      this.notif.exito(nuevo ? a.si.aviso : a.no.aviso);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.alternando.set(null);
    }
  }

  exportar() {
    const cols = this.config().campos;
    const filas = [cols.map((c) => c.etiqueta), ...this.filtrados().map((it) => cols.map((c) => this.celda(it, c).texto))];
    descargarCSV(`${this.config().coleccion}.csv`, filas);
  }
}
