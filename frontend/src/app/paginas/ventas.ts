import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeError } from '../core/auth.interceptor';
import { ConfigService } from '../core/config.service';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Registro } from '../core/modelos';
import { NotificacionesService } from '../core/notificaciones.service';
import { aISO, comprimirImagen, descargarCSV, fechaCorta, fechaLarga, hoy, moneda, primerDiaMes, ultimoDiaMes } from '../core/utilidades';
import { Modal } from '../shared/modal';
import { Deslizable } from '../shared/deslizable';

interface ConfigVentas {
  qrImagen: string;
  qrDescripcion: string;
}

interface Calculo {
  costoTotal: number;
  porciones: number;
  ganancia: number;
  precio: number;
  precioManual: boolean;
}

type Rango = 'hoy' | 'semana' | 'mes' | 'personalizado';

@Component({
  selector: 'app-ventas',
  imports: [Deslizable, FormsModule, Modal, RouterLink],
  host: { style: '--modulo: var(--c-ventas)' },
  template: `
    <div class="pagina">
      <div class="pagina-encabezado no-imprimir">
        <div>
          <h1><span class="icono">point_of_sale</span>Ventas</h1>
          <p>Toca los productos para agregarlos (puedes vender varios a la vez). El precio es el registrado en cada producto.</p>
        </div>
        <div class="acciones">
          <a class="btn" routerLink="/ventas/pedidos"><span class="icono">assignment</span> Pedidos anticipados</a>
          @if (auth.puede('ventas')) {
            <button class="btn" type="button" (click)="abrirStock()"><span class="icono">inventory</span> Registro inicial</button>
            <button class="btn" type="button" (click)="abrirCalculadora()"><span class="icono">calculate</span> Calcular precio</button>
            <a class="btn" routerLink="/ventas/productos"><span class="icono">sell</span> Productos</a>
            <button class="btn" type="button" (click)="abrirConfigQR()"><span class="icono">qr_code_2</span> Configurar QR</button>
          }
        </div>
      </div>

      <div class="distribucion">
        <!-- ═══ Nueva venta ═══ -->
        <section class="tarjeta no-imprimir">
          <div class="tarjeta-titulo"><span class="icono">add_shopping_cart</span> Nueva venta</div>
          <form #f="ngForm" (ngSubmit)="registrar(f.invalid)" class="formulario">
            <div class="campo completo">
              <label>Productos <span class="texto-2 pequeno">(toca para agregar)</span></label>
              <div class="catalogo">
                @for (p of productos(); track p.id) {
                  @let quedan = restantes(p);
                  <button type="button" class="producto-boton" (click)="agregar(p)" [disabled]="quedan !== null && quedan <= enCarrito(p.id)">
                    <span class="nombre">{{ p['nombre'] }}</span>
                    <span class="precio">{{ moneda(p['precio']) }}</span>
                    @if (quedan !== null) {
                      <span class="quedan" [class.rojo-texto]="quedan - enCarrito(p.id) <= 0">Quedan {{ quedan - enCarrito(p.id) }}</span>
                    }
                    @if (enCarrito(p.id)) {
                      <span class="contador">{{ enCarrito(p.id) }}</span>
                    }
                  </button>
                }
              </div>
              @if (!productos().length) {
                <span class="ayuda">
                  No hay productos registrados.
                  @if (auth.puede('ventas')) {
                    <a routerLink="/ventas/productos">Agregar productos</a>
                  } @else {
                    Pide a quien administra las ventas que los agregue.
                  }
                </span>
              }
            </div>
            @if (carrito().length) {
              <div class="carrito-cabecera completo">
                <span class="texto-2 pequeno">{{ unidadesCarrito() }} unidad{{ unidadesCarrito() === 1 ? '' : 'es' }} en el carrito</span>
                <button type="button" class="btn btn-peligro btn-chico" (click)="limpiarCarrito()"><span class="icono">remove_shopping_cart</span> Limpiar carrito</button>
              </div>
              <ul class="carrito completo">
                @for (it of carrito(); track it.productoId) {
                  <li>
                    <span class="nombre">{{ it.nombre }}<br /><span class="texto-2 pequeno"><span class="icono candado" title="Precio fijo">lock</span>{{ moneda(it.precio) }} c/u</span></span>
                    <span class="cantidad">
                      <button type="button" class="btn btn-icono" (click)="cambiarCantidad(it.productoId, -1)" aria-label="Quitar uno"><span class="icono">remove</span></button>
                      <input type="number" min="1" inputmode="numeric" [name]="'cant-' + it.productoId" [ngModel]="it.cantidad" (ngModelChange)="fijarCantidad(it.productoId, $event)" aria-label="Cantidad" />
                      <button type="button" class="btn btn-icono" (click)="cambiarCantidad(it.productoId, 1)" aria-label="Agregar uno"><span class="icono">add</span></button>
                    </span>
                    <strong class="subtotal">{{ moneda(it.precio * it.cantidad) }}</strong>
                    <button type="button" class="btn btn-icono" (click)="fijarCantidad(it.productoId, 0)" [attr.aria-label]="'Quitar ' + it.nombre + ' del carrito'" title="Quitar del carrito">
                      <span class="icono rojo-texto">close</span>
                    </button>
                  </li>
                }
              </ul>
            } @else {
              <p class="texto-2 pequeno completo" style="margin: 0">Aún no agregaste productos.</p>
            }

            <div class="total completo">
              <span>Total a cobrar</span>
              <strong>{{ moneda(totalVenta()) }}</strong>
            </div>

            <div class="campo completo">
              <label>Método de pago</label>
              <div class="segmentado">
                <button type="button" [class.activo]="venta.metodoPago === 'qr'" (click)="venta.metodoPago = 'qr'">
                  <span class="icono">qr_code_2</span> QR
                </button>
                <button type="button" [class.activo]="venta.metodoPago === 'efectivo'" (click)="venta.metodoPago = 'efectivo'">
                  <span class="icono">payments</span> Efectivo
                </button>
              </div>
            </div>

            @if (venta.metodoPago === 'qr') {
              <div class="completo qr-caja">
                @if (config().qrImagen) {
                  <button type="button" class="qr-boton" (click)="qrGrande.set(true)" aria-label="Ampliar QR">
                    <img [src]="config().qrImagen" alt="Código QR para pagar" />
                  </button>
                  <p class="pequeno texto-2">Toca el QR para ampliarlo y mostrarlo al comprador.</p>
                  @if (config().qrDescripcion) {
                    <p class="pequeno negrita">{{ config().qrDescripcion }}</p>
                  }
                } @else {
                  <p class="texto-2">Aún no se ha subido la imagen del QR.{{ auth.puede('ventas') ? ' Usa “Configurar QR”.' : ' Pide a quien administra las ventas que la suba.' }}</p>
                }
              </div>
              <div class="campo completo">
                <label for="ref">N.º de transacción / referencia (opcional)</label>
                <input id="ref" name="referencia" [(ngModel)]="venta.referencia" />
              </div>
            } @else {
              <div class="campo">
                <label for="recibido">Monto recibido</label>
                <input id="recibido" name="recibido" type="number" inputmode="decimal" min="0" step="0.01" [(ngModel)]="recibido" />
              </div>
              <div class="campo">
                <label>Cambio</label>
                <div class="control cambio" [class.rojo-texto]="cambio() < 0">{{ recibido ? moneda(cambio()) : '—' }}</div>
              </div>
            }

            <div class="campo">
              <label for="comprador">Comprador (opcional)</label>
              <input id="comprador" name="comprador" [(ngModel)]="venta.comprador" />
            </div>
            <div class="campo">
              <label for="fecha" class="requerido">Fecha</label>
              <input id="fecha" name="fecha" type="date" [(ngModel)]="venta.fecha" required />
            </div>

            <button class="btn btn-primario btn-bloque completo" type="submit" [disabled]="guardando()">
              <span class="icono">check</span> {{ guardando() ? 'Guardando…' : 'Registrar venta' }}
            </button>
          </form>
        </section>

        <!-- ═══ Reporte ═══ -->
        <section>
          <div class="solo-impresion mb">
            <h2>{{ general.nombre() }} — {{ puedeCuadre() ? 'Cuadre de caja' : 'Mis ventas' }}</h2>
            <p>Del {{ fechaLarga(desde) }} al {{ fechaLarga(hasta) }}</p>
          </div>

          <div class="tarjeta no-imprimir mb">
            @if (puedeCuadre()) {
            <div class="tarjeta-titulo"><span class="icono">price_check</span> Cuadre de caja</div>
            <p class="texto-2 pequeno" style="margin-top: 0">Cuánto se generó en el periodo, separado en QR y efectivo, y cuánto registró cada persona.</p>
            <app-deslizable>
              <div class="chips" style="margin-bottom: 8px">
                <button type="button" class="chip" [class.activo]="rango() === 'hoy'" (click)="elegirRango('hoy')">Hoy</button>
                <button type="button" class="chip" [class.activo]="rango() === 'semana'" (click)="elegirRango('semana')">Últimos 7 días</button>
                <button type="button" class="chip" [class.activo]="rango() === 'mes'" (click)="elegirRango('mes')">Este mes</button>
              </div>
            </app-deslizable>
            <div class="barra-filtros" style="margin: 0">
              <input class="control" type="date" aria-label="Desde" [(ngModel)]="desde" (ngModelChange)="rango.set('personalizado'); cargar()" />
              <input class="control" type="date" aria-label="Hasta" [(ngModel)]="hasta" (ngModelChange)="rango.set('personalizado'); cargar()" />
              <select class="control" [ngModel]="filtroMetodo()" (ngModelChange)="filtroMetodo.set($event)" aria-label="Método">
                <option value="">Todos los métodos</option>
                <option value="qr">Solo QR</option>
                <option value="efectivo">Solo efectivo</option>
              </select>
            </div>
            <div class="acciones mt">
              <button class="btn" type="button" (click)="imprimir()" [disabled]="!filtradas().length"><span class="icono">print</span> Imprimir / PDF</button>
              <button class="btn" type="button" (click)="exportar()" [disabled]="!filtradas().length"><span class="icono">download</span> Guardar CSV</button>
            </div>
            } @else {
            <div class="tarjeta-titulo"><span class="icono">receipt_long</span> Mis ventas de hoy</div>
            <p class="texto-2 pequeno" style="margin: 0">Las ventas que registraste hoy. El cuadre de caja lo hace la persona responsable.</p>
            }
          </div>

          @if (puedeCuadre() && balance().length) {
            <div class="tarjeta mb">
              <div class="tarjeta-titulo"><span class="icono">inventory</span> Balance desde el registro inicial</div>
              <div class="tabla-contenedor">
                <table class="tabla">
                  <thead>
                    <tr><th>Producto</th><th class="num">Inicial</th><th class="num">Vendidos</th><th class="num">Quedan</th><th class="num">Monto vendido</th></tr>
                  </thead>
                  <tbody>
                    @for (b of balance(); track b.id) {
                      <tr>
                        <td class="principal" data-label="Producto">{{ b.nombre }}</td>
                        <td class="num" data-label="Inicial">{{ b.inicial }}</td>
                        <td class="num" data-label="Vendidos">{{ b.vendidos }}</td>
                        <td class="num negrita" data-label="Quedan" [class.rojo-texto]="b.quedan <= 0">{{ b.quedan }}</td>
                        <td class="num" data-label="Monto vendido">{{ moneda(b.monto) }}</td>
                      </tr>
                    }
                  </tbody>
                  <tfoot>
                    <tr>
                      <td data-label="Total vendido" colspan="4">Total vendido</td>
                      <td class="num" data-label="Monto">{{ moneda(totalBalance()) }}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          }

          <div class="estadisticas">
            <div class="estadistica"><div class="etiqueta">Total</div><div class="valor">{{ moneda(totales().total) }}</div></div>
            <div class="estadistica"><div class="etiqueta">Por QR</div><div class="valor">{{ moneda(totales().qr) }}</div></div>
            <div class="estadistica"><div class="etiqueta">Efectivo</div><div class="valor">{{ moneda(totales().efectivo) }}</div></div>
            <div class="estadistica"><div class="etiqueta">N.º ventas</div><div class="valor">{{ filtradas().length }}</div></div>
          </div>

          @if (cargando()) {
            <div class="cargando"></div>
          } @else if (!filtradas().length) {
            <div class="tarjeta vacio-estado"><span class="icono">receipt</span>No hay ventas en este periodo.</div>
          } @else {
            <div class="tabla-contenedor mb">
              <table class="tabla">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th class="num">Cant.</th>
                    <th class="num">Total</th>
                    <th>Pago</th>
                    <th>Fecha</th>
                    <th>Comprador</th>
                    @if (auth.puede('ventas')) {
                      <th class="no-imprimir"></th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (v of filtradas(); track v.id) {
                    <tr>
                      <td class="principal" data-label="Producto">
                        {{ v['producto'] }}
                        @if (v['pedidoId']) {
                          <span class="insignia morado">Pedido</span>
                        }
                      </td>
                      <td class="num" data-label="Cantidad">{{ v['cantidad'] }} × {{ moneda(v['precioUnitario']) }}</td>
                      <td class="num negrita" data-label="Total">{{ moneda(v['total']) }}</td>
                      <td data-label="Pago">
                        <span class="insignia" [class]="v['metodoPago'] === 'qr' ? 'azul' : 'verde'">{{ v['metodoPago'] === 'qr' ? 'QR' : 'Efectivo' }}</span>
                      </td>
                      <td data-label="Fecha">{{ fechaCorta(v['fecha']) }}</td>
                      <td data-label="Comprador" [class.vacio]="!v['comprador']">{{ v['comprador'] }}</td>
                      @if (auth.puede('ventas')) {
                        <td class="acciones-celda no-imprimir">
                          <button class="btn btn-icono" type="button" (click)="eliminar(v)" aria-label="Eliminar venta"><span class="icono rojo-texto">delete</span></button>
                        </td>
                      }
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <td data-label="Total del periodo" colspan="2">Total del periodo</td>
                    <td class="num" data-label="Total">{{ moneda(totales().total) }}</td>
                    <td colspan="3" class="vacio"></td>
                    @if (auth.puede('ventas')) {
                      <td class="vacio no-imprimir"></td>
                    }
                  </tr>
                </tfoot>
              </table>
            </div>

            <div class="tarjeta">
              <div class="tarjeta-titulo"><span class="icono">category</span> Resumen por producto</div>
              <ul class="lista-simple">
                @for (p of porProducto(); track p.producto) {
                  <li>
                    <span>{{ p.producto }} <span class="texto-2 pequeno">× {{ p.cantidad }}</span></span>
                    <strong>{{ moneda(p.total) }}</strong>
                  </li>
                }
              </ul>
            </div>

            @if (puedeCuadre()) {
              <div class="tarjeta mt">
                <div class="tarjeta-titulo"><span class="icono">badge</span> Por persona que registró</div>
                <ul class="lista-simple">
                  @for (v of porVendedor(); track v.vendedor) {
                    <li>
                      <span>
                        <strong>{{ v.vendedor }}</strong><br />
                        <span class="texto-2 pequeno">{{ v.ventas }} venta(s) · Efectivo {{ moneda(v.efectivo) }} · QR {{ moneda(v.qr) }}</span>
                      </span>
                      <strong>{{ moneda(v.total) }}</strong>
                    </li>
                  }
                </ul>
              </div>
            }
          }
        </section>
      </div>
    </div>

    <!-- QR ampliado para mostrar al comprador -->
    @if (qrGrande()) {
      <div class="qr-pantalla" (click)="qrGrande.set(false)">
        <img [src]="config().qrImagen" alt="Código QR para pagar" />
        <strong>{{ moneda(totalVenta()) }}</strong>
        @if (config().qrDescripcion) {
          <span>{{ config().qrDescripcion }}</span>
        }
        <small>Toca para cerrar</small>
      </div>
    }

    <!-- Registro inicial de productos -->
    <app-modal [abierto]="modalStock()" titulo="Registro inicial de productos" (cerrar)="modalStock.set(false)">
      <p class="texto-2 pequeno" style="margin-top: 0">
        Anota cuántas unidades hay de cada producto al empezar (p. ej. 80 platos). Así sabrás cuánto se vendió y cuánto queda, y el balance sale solo.
        Deja 0 en los que no quieras controlar.
      </p>
      <div class="stock-acciones">
        <button type="button" class="btn btn-peligro btn-chico" (click)="limpiarStock()" [disabled]="!hayStockBorrador()"><span class="icono">clear_all</span> Poner todo en 0</button>
      </div>
      <ul class="lista-simple">
        @for (p of stockBorrador; track p.id) {
          <li>
            <span>{{ p.nombre }} @if (p.vendidos) {<span class="texto-2 pequeno">· vendidos {{ p.vendidos }}</span>}</span>
            <span class="stock-fila">
              <input class="control stock-input" type="number" min="0" inputmode="numeric" [(ngModel)]="p.stockInicial" [attr.aria-label]="'Cantidad inicial de ' + p.nombre" />
              <button type="button" class="btn btn-icono" (click)="p.stockInicial = 0" [disabled]="!p.stockInicial" [attr.aria-label]="'Poner en 0 ' + p.nombre" title="Poner en 0">
                <span class="icono">backspace</span>
              </button>
            </span>
          </li>
        }
      </ul>
      <label class="check mt">
        <input type="checkbox" [(ngModel)]="reiniciarConteo" />
        Empezar un conteo nuevo (los vendidos vuelven a 0; úsalo al iniciar otra kermés o jornada)
      </label>
      <ng-container pie>
        <button class="btn" type="button" (click)="modalStock.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="button" (click)="guardarStock()" [disabled]="guardando()"><span class="icono">save</span> Guardar</button>
      </ng-container>
    </app-modal>

    <!-- Calculadora de precio -->
    <app-modal [abierto]="modalCalculadora()" titulo="Calcular precio de venta" (cerrar)="modalCalculadora.set(false)">
      <p class="texto-2 pequeno" style="margin-top: 0">Ejemplo: gastaron 600 en ingredientes, salen 80 platos y quieren ganar 50 %.</p>
      <div class="formulario">
        <div class="campo">
          <label for="calc-costo">Costo total (ingredientes, gas, envases…)</label>
          <input id="calc-costo" type="number" min="0" step="0.01" inputmode="decimal" [ngModel]="calc().costoTotal" (ngModelChange)="calcular({ costoTotal: $event })" />
        </div>
        <div class="campo">
          <label for="calc-porciones">¿Cuántas porciones / unidades salen?</label>
          <input id="calc-porciones" type="number" min="1" step="1" inputmode="numeric" [ngModel]="calc().porciones" (ngModelChange)="calcular({ porciones: $event })" />
        </div>
        <div class="campo">
          <label for="calc-ganancia">Ganancia deseada (%)</label>
          <input id="calc-ganancia" type="number" min="0" step="1" inputmode="numeric" [ngModel]="calc().ganancia" (ngModelChange)="calcular({ ganancia: $event })" />
        </div>
        <div class="campo">
          <label for="calc-precio">Precio de venta (puedes ajustarlo)</label>
          <input id="calc-precio" type="number" min="0" step="0.5" inputmode="decimal" [ngModel]="calc().precio" (ngModelChange)="calcular({ precio: $event, precioManual: true })" />
        </div>
      </div>
      @let r = resultadoCalculo();
      <div class="estadisticas mt">
        <div class="estadistica"><div class="etiqueta">Costo por unidad</div><div class="valor">{{ moneda(r.costoUnitario) }}</div></div>
        <div class="estadistica"><div class="etiqueta">Precio sugerido</div><div class="valor">{{ moneda(r.sugerido) }}</div></div>
        <div class="estadistica"><div class="etiqueta">Ganancia por unidad</div><div class="valor" [class.rojo-texto]="r.gananciaUnidad < 0">{{ moneda(r.gananciaUnidad) }}</div></div>
        <div class="estadistica"><div class="etiqueta">Si se vende todo</div><div class="valor" [class.rojo-texto]="r.gananciaTotal < 0">{{ moneda(r.gananciaTotal) }}</div></div>
      </div>
      <p class="pequeno texto-2">
        Con el precio de {{ moneda(r.precio) }} la ganancia es de <strong>{{ r.margen === null ? '—' : r.margen + ' %' }}</strong> sobre el costo
        y se recuperan los gastos al vender {{ r.puntoEquilibrio === null ? '—' : r.puntoEquilibrio }} unidades.
      </p>
      <div class="campo">
        <label for="calc-nombre">Crear producto con este precio (opcional)</label>
        <input id="calc-nombre" placeholder="Nombre, p. ej. Plato de pique" [(ngModel)]="calcNombre" />
        <span class="ayuda">Se crea con el precio de venta y su registro inicial = número de porciones.</span>
      </div>
      <ng-container pie>
        <button class="btn" type="button" (click)="modalCalculadora.set(false)">Cerrar</button>
        <button class="btn btn-primario" type="button" (click)="crearDesdeCalculo()" [disabled]="guardando() || !calcNombre.trim() || r.precio <= 0">
          <span class="icono">add</span> Crear producto
        </button>
      </ng-container>
    </app-modal>

    <!-- Configurar QR (solo admin) -->
    <app-modal [abierto]="modalQR()" titulo="Imagen del QR de cobro" (cerrar)="modalQR.set(false)">
      <div class="formulario">
        <div class="campo completo">
          <label for="qr-archivo">Subir imagen del QR (PNG o JPG)</label>
          <input id="qr-archivo" type="file" accept="image/png,image/jpeg,image/webp" (change)="elegirImagen($event)" />
          <span class="ayuda">La imagen se reduce automáticamente antes de guardarse.</span>
        </div>
        @if (qrBorrador()) {
          <div class="completo qr-caja">
            <img [src]="qrBorrador()" alt="Vista previa del QR" style="max-width: 260px" />
          </div>
        }
        <div class="campo completo">
          <label for="qr-desc">Descripción (banco, titular, etc.)</label>
          <input id="qr-desc" [(ngModel)]="qrDescripcionBorrador" />
        </div>
      </div>
      <ng-container pie>
        @if (qrBorrador()) {
          <button class="btn btn-peligro" type="button" (click)="qrBorrador.set('')">Quitar imagen</button>
        }
        <button class="btn" type="button" (click)="modalQR.set(false)">Cancelar</button>
        <button class="btn btn-primario" type="button" (click)="guardarQR()" [disabled]="guardando()"><span class="icono">save</span> Guardar</button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .distribucion {
      display: grid;
      gap: 16px;
      align-items: start;
      grid-template-columns: minmax(0, 1fr);
      @media (min-width: 1100px) {
        grid-template-columns: minmax(340px, 400px) minmax(0, 1fr);
      }
    }
    .total {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 16px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--modulo) 10%, transparent);
      strong {
        font-size: 1.6rem;
        color: var(--modulo);
        font-variant-numeric: tabular-nums;
      }
    }
    .qr-caja {
      text-align: center;
      img {
        width: 100%;
        max-width: 240px;
        border-radius: 12px;
        border: 1px solid var(--borde);
        background: #fff;
      }
      p {
        margin: 6px 0 0;
      }
    }
    .qr-boton {
      border: 0;
      padding: 0;
      background: none;
      cursor: zoom-in;
    }
    .cambio {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      background: var(--superficie-2);
      .pequeno-icono {
        font-size: 16px;
        color: var(--texto-2);
      }
    }
    .catalogo {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
      gap: 8px;
    }
    .producto-boton {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      padding: 10px 12px;
      min-height: 64px;
      text-align: left;
      border: 1px solid var(--borde);
      border-radius: 12px;
      background: var(--superficie);
      color: inherit;
      font: inherit;
      cursor: pointer;
      &:hover:not(:disabled) {
        border-color: var(--modulo);
      }
      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .nombre {
        font-weight: 600;
        line-height: 1.2;
      }
      .precio {
        color: var(--modulo);
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .quedan {
        font-size: 0.75rem;
        color: var(--texto-2);
      }
      .contador {
        position: absolute;
        top: -6px;
        right: -6px;
        min-width: 22px;
        height: 22px;
        padding: 0 6px;
        border-radius: 11px;
        background: var(--primario);
        color: var(--sobre-primario);
        font-size: 0.75rem;
        font-weight: 700;
        display: grid;
        place-items: center;
      }
    }
    .carrito-cabecera {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .btn-chico {
      padding: 5px 10px;
      font-size: 0.85rem;
      .icono { font-size: 18px; }
    }
    .stock-acciones {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 6px;
    }
    .stock-fila {
      display: flex;
      align-items: center;
      gap: 2px;
    }
    .carrito {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 6px;
      li {
        display: grid;
        grid-template-columns: 1fr auto auto auto;
        align-items: center;
        gap: 8px;
        padding: 6px 0;
        border-bottom: 1px solid var(--borde);
      }
      .cantidad {
        display: flex;
        align-items: center;
        gap: 2px;
        input {
          width: 52px;
          text-align: center;
          padding: 6px 4px;
        }
      }
      .subtotal {
        min-width: 80px;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .candado {
        font-size: 13px;
        vertical-align: -2px;
        margin-right: 2px;
      }
    }
    .stock-input {
      width: 96px;
      text-align: right;
    }
    .qr-pantalla {
      position: fixed;
      inset: 0;
      z-index: 60;
      background: #fff;
      color: #1E1730;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      padding: 24px;
      text-align: center;
      img {
        width: min(88vw, 70vh);
        height: auto;
      }
      strong {
        font-size: 2rem;
      }
      small {
        color: #5E5672;
      }
    }
  `,
})
export class Ventas {
  private api = inject(ApiService);
  private notif = inject(NotificacionesService);
  readonly auth = inject(AuthService);
  /** Quien hace el cuadre ve todas las ventas de cualquier periodo; los demás, solo las suyas de hoy. */
  readonly puedeCuadre = computed(() => this.auth.puede('cuadre') || this.auth.puede('ventas'));

  readonly general = inject(ConfigService);
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;
  readonly fechaLarga = fechaLarga;

  readonly config = signal<ConfigVentas>({ qrImagen: '', qrDescripcion: '' });
  readonly ventas = signal<Registro[]>([]);
  readonly productos = signal<Registro[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly qrGrande = signal(false);
  readonly modalQR = signal(false);
  readonly rango = signal<Rango>('hoy');
  readonly filtroMetodo = signal('');

  venta = this.ventaVacia();
  /** Productos elegidos en la venta actual. */
  readonly carrito = signal<{ productoId: string; nombre: string; precio: number; cantidad: number }[]>([]);
  readonly modalStock = signal(false);
  readonly modalCalculadora = signal(false);
  stockBorrador: { id: string; nombre: string; stockInicial: number; vendidos: number }[] = [];
  reiniciarConteo = false;
  readonly calc = signal<Calculo>({ costoTotal: 0, porciones: 1, ganancia: 50, precio: 0, precioManual: false });
  calcNombre = '';

  /** Lo que queda de cada producto según su registro inicial (null = no se controla). */
  readonly balance = computed(() =>
    this.productos()
      .filter((p) => Number(p['stockInicial']) > 0)
      .map((p) => {
        const inicial = Number(p['stockInicial']);
        const vendidos = Number(p['vendidos'] ?? 0);
        return { id: p.id, nombre: String(p['nombre']), inicial, vendidos, quedan: inicial - vendidos, monto: Number(p['montoVendido'] ?? 0) };
      }),
  );
  readonly totalBalance = computed(() => this.balance().reduce((s, b) => s + b.monto, 0));

  readonly resultadoCalculo = computed(() => {
    const c = this.calc();
    const porciones = Math.max(1, Number(c.porciones) || 1);
    const costoTotal = Number(c.costoTotal) || 0;
    const costoUnitario = costoTotal / porciones;
    // Redondeado hacia arriba a 0,50 para que sea fácil dar cambio.
    const sugerido = Math.ceil(costoUnitario * (1 + (Number(c.ganancia) || 0) / 100) * 2) / 2;
    const precio = c.precioManual ? Number(c.precio) || 0 : sugerido;
    const gananciaUnidad = precio - costoUnitario;
    return {
      costoUnitario,
      sugerido,
      precio,
      gananciaUnidad,
      gananciaTotal: precio * porciones - costoTotal,
      margen: costoUnitario > 0 ? Math.round((gananciaUnidad / costoUnitario) * 1000) / 10 : null,
      puntoEquilibrio: precio > 0 ? Math.ceil(costoTotal / precio) : null,
    };
  });
  recibido: number | null = null;
  desde = hoy();
  hasta = hoy();
  readonly qrBorrador = signal('');
  qrDescripcionBorrador = '';

  readonly filtradas = computed(() => this.ventas().filter((v) => !this.filtroMetodo() || v['metodoPago'] === this.filtroMetodo()));
  readonly totales = computed(() => {
    const t = { total: 0, qr: 0, efectivo: 0 };
    for (const v of this.filtradas()) {
      t.total += Number(v['total']) || 0;
      if (v['metodoPago'] === 'qr') t.qr += Number(v['total']) || 0;
      else t.efectivo += Number(v['total']) || 0;
    }
    return t;
  });
  /** Cuadre de caja: lo vendido por cada persona (separando el efectivo que debe entregar). */
  readonly porVendedor = computed(() => {
    const m = new Map<string, { vendedor: string; ventas: number; efectivo: number; qr: number; total: number }>();
    for (const v of this.filtradas()) {
      const k = String(v['creadoPor'] ?? '—');
      const a = m.get(k) ?? { vendedor: k, ventas: 0, efectivo: 0, qr: 0, total: 0 };
      const t = Number(v['total']) || 0;
      a.ventas += 1;
      a.total += t;
      if (v['metodoPago'] === 'qr') a.qr += t;
      else a.efectivo += t;
      m.set(k, a);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  });
  readonly porProducto = computed(() => {
    const m = new Map<string, { producto: string; cantidad: number; total: number }>();
    for (const v of this.filtradas()) {
      const k = String(v['producto']).trim();
      const a = m.get(k) ?? { producto: k, cantidad: 0, total: 0 };
      a.cantidad += Number(v['cantidad']) || 0;
      a.total += Number(v['total']) || 0;
      m.set(k, a);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  });

  constructor() {
    this.cargar();
    this.cargarProductos();
    this.api
      .get<ConfigVentas>('configuracion/ventas')
      .then((c) => this.config.set(c))
      .catch(() => {});
  }

  totalVenta() {
    return Math.round(this.carrito().reduce((s, it) => s + it.precio * it.cantidad, 0) * 100) / 100;
  }

  restantes(p: Registro): number | null {
    const inicial = Number(p['stockInicial'] ?? 0);
    return inicial > 0 ? inicial - Number(p['vendidos'] ?? 0) : null;
  }

  enCarrito(id: string): number {
    return this.carrito().find((it) => it.productoId === id)?.cantidad ?? 0;
  }

  agregar(p: Registro) {
    if (this.carrito().some((it) => it.productoId === p.id)) {
      this.cambiarCantidad(p.id, 1);
      return;
    }
    this.carrito.update((c) => [...c, { productoId: p.id, nombre: String(p['nombre']), precio: Number(p['precio']), cantidad: 1 }]);
  }

  cambiarCantidad(id: string, delta: number) {
    this.fijarCantidad(id, this.enCarrito(id) + delta);
  }

  /** Unidades en el carrito (suma de cantidades). */
  unidadesCarrito() {
    return this.carrito().reduce((s, it) => s + it.cantidad, 0);
  }

  limpiarCarrito() {
    this.carrito.set([]);
  }

  hayStockBorrador() {
    return this.stockBorrador.some((p) => Number(p.stockInicial) > 0);
  }

  /** Registro inicial: deja todas las cantidades en 0 de una vez. */
  limpiarStock() {
    for (const p of this.stockBorrador) p.stockInicial = 0;
  }

  fijarCantidad(id: string, valor: unknown) {
    const n = Math.floor(Number(valor));
    if (!Number.isFinite(n)) return;
    const p = this.productos().find((x) => x.id === id);
    const maximo = p ? this.restantes(p) : null;
    const cantidad = maximo !== null ? Math.min(n, maximo) : n;
    this.carrito.update((c) => (cantidad <= 0 ? c.filter((it) => it.productoId !== id) : c.map((it) => (it.productoId === id ? { ...it, cantidad } : it))));
  }

  cambio() {
    return (Number(this.recibido) || 0) - this.totalVenta();
  }

  private async cargarProductos() {
    try {
      const lista = await this.api.listar('productos');
      this.productos.set(
        lista.filter((p) => p['activo'] !== false).sort((a, b) => String(a['nombre']).localeCompare(String(b['nombre']))),
      );
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  private ventaVacia() {
    return { comprador: '', metodoPago: 'efectivo' as 'qr' | 'efectivo', referencia: '', fecha: hoy() };
  }

  elegirRango(r: Rango) {
    this.rango.set(r);
    const h = new Date();
    if (r === 'hoy') this.desde = this.hasta = hoy();
    if (r === 'semana') {
      this.desde = aISO(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 6));
      this.hasta = hoy();
    }
    if (r === 'mes') {
      this.desde = primerDiaMes();
      this.hasta = ultimoDiaMes();
    }
    this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const lista = await this.api.listar('ventas', { desde: this.desde, hasta: this.hasta });
      this.ventas.set(lista);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  async registrar(invalido: boolean | null) {
    if (invalido || !this.carrito().length) {
      this.notif.error('Agrega al menos un producto');
      return;
    }
    if (this.venta.metodoPago === 'efectivo' && this.recibido && this.cambio() < 0) {
      this.notif.error('El monto recibido es menor al total');
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.crear('ventas', {
        ...this.venta,
        referencia: this.venta.metodoPago === 'qr' ? this.venta.referencia : '',
        items: this.carrito().map((it) => ({ productoId: it.productoId, cantidad: it.cantidad })),
      });
      this.notif.exito(`Venta registrada: ${moneda(this.totalVenta())}`);
      const metodo = this.venta.metodoPago;
      this.venta = { ...this.ventaVacia(), metodoPago: metodo };
      this.carrito.set([]);
      this.recibido = null;
      await Promise.all([this.cargar(), this.cargarProductos()]);
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminar(v: Registro) {
    if (!this.notif.confirmar(`¿Eliminar la venta de "${v['producto']}" por ${moneda(v['total'])}?`)) return;
    try {
      await this.api.eliminar('ventas', v.id);
      this.ventas.update((l) => l.filter((x) => x.id !== v.id));
      this.cargarProductos(); // devuelve las unidades al balance
      this.notif.exito('Venta eliminada');
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  imprimir() {
    window.print();
  }

  exportar() {
    const filas: (string | number)[][] = [
      ['Fecha', 'Producto', 'Cantidad', 'Precio unitario', 'Total', 'Método', 'Referencia', 'Comprador', 'Registrado por'],
      ...this.filtradas().map((v) => [
        v['fecha'],
        v['producto'],
        v['cantidad'],
        v['precioUnitario'],
        v['total'],
        v['metodoPago'] === 'qr' ? 'QR' : 'Efectivo',
        v['referencia'] ?? '',
        v['comprador'] ?? '',
        v['creadoPor'] ?? '',
      ]),
      [],
      ['', '', '', 'Total QR', this.totales().qr],
      ['', '', '', 'Total efectivo', this.totales().efectivo],
      ['', '', '', 'TOTAL', this.totales().total],
    ];
    descargarCSV(`ventas_${this.desde}_a_${this.hasta}.csv`, filas);
  }

  abrirStock() {
    this.stockBorrador = this.productos().map((p) => ({
      id: p.id,
      nombre: String(p['nombre']),
      stockInicial: Number(p['stockInicial'] ?? 0),
      vendidos: Number(p['vendidos'] ?? 0),
    }));
    this.reiniciarConteo = false;
    this.modalStock.set(true);
  }

  async guardarStock() {
    if (this.reiniciarConteo && !this.notif.confirmar('Se empezará un conteo nuevo: los vendidos de todos los productos vuelven a 0. ¿Continuar?')) return;
    this.guardando.set(true);
    try {
      const r = await this.api.put<{ mensaje: string }>('productos/stock', {
        items: this.stockBorrador.map((p) => ({ id: p.id, stockInicial: Math.max(0, Math.floor(Number(p.stockInicial) || 0)) })),
        reiniciar: this.reiniciarConteo,
      });
      this.notif.exito(r.mensaje);
      this.modalStock.set(false);
      this.api.invalidar('productos');
      await this.cargarProductos();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  abrirCalculadora() {
    this.calc.set({ costoTotal: 0, porciones: 1, ganancia: 50, precio: 0, precioManual: false });
    this.calcNombre = '';
    this.modalCalculadora.set(true);
  }

  calcular(cambio: Partial<Calculo>) {
    this.calc.update((c) => ({ ...c, ...cambio }));
    if (!cambio.precioManual) this.calc.update((c) => ({ ...c, precio: this.resultadoCalculo().sugerido, precioManual: false }));
  }

  async crearDesdeCalculo() {
    const r = this.resultadoCalculo();
    const porciones = Math.max(1, Math.floor(Number(this.calc().porciones) || 1));
    this.guardando.set(true);
    try {
      const p = await this.api.crear('productos', {
        nombre: this.calcNombre.trim(),
        precio: r.precio,
        costo: Math.round(r.costoUnitario * 100) / 100,
        descripcion: `Costo total ${moneda(this.calc().costoTotal)} para ${porciones} unidades`,
        activo: true,
      });
      await this.api.put('productos/stock', { items: [{ id: p.id, stockInicial: porciones }], reiniciar: false });
      this.notif.exito(`Producto "${p['nombre']}" creado a ${moneda(r.precio)} con ${porciones} unidades`);
      this.modalCalculadora.set(false);
      await this.cargarProductos();
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  abrirConfigQR() {
    this.qrBorrador.set(this.config().qrImagen);
    this.qrDescripcionBorrador = this.config().qrDescripcion;
    this.modalQR.set(true);
  }

  async elegirImagen(ev: Event) {
    const archivo = (ev.target as HTMLInputElement).files?.[0];
    if (!archivo) return;
    try {
      this.qrBorrador.set(await comprimirImagen(archivo));
    } catch (e) {
      this.notif.error(mensajeError(e));
    }
  }

  async guardarQR() {
    this.guardando.set(true);
    try {
      const c = await this.api.put<ConfigVentas>('configuracion/ventas', {
        qrImagen: this.qrBorrador(),
        qrDescripcion: this.qrDescripcionBorrador,
      });
      this.config.set(c);
      this.modalQR.set(false);
      this.notif.exito('QR actualizado');
    } catch (e) {
      this.notif.error(mensajeError(e));
    } finally {
      this.guardando.set(false);
    }
  }
}
