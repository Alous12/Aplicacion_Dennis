import { Router, type Request } from 'express';
import { FieldValue, type DocumentData, type Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';
import { auditar } from '../lib/auditoria';
import { crearCrud } from '../lib/crud';
import { conAutor, conAutores } from '../lib/cuentas';
import { HttpError } from '../lib/errores';
import { db } from '../lib/firebase';
import { contexto, requiere, tieneAlguno } from '../lib/permisos';

/**
 * Ventas (kermes, comida, librería…).
 * - Productos con precio fijo y "registro inicial" (cuántos hay al empezar) para saber cuánto se vendió y cuánto queda.
 * - Una venta puede llevar VARIOS productos (se guarda una venta por producto con el mismo "grupo").
 * - Pedidos anticipados: se anotan antes del evento y al cobrarlos se convierten en ventas.
 * El PRECIO no lo decide quien vende: se toma del producto al momento de la venta (o del pedido) y ya no cambia.
 */
export const ventasRouter = Router();
const productos = db.collection('productos');
const ventas = db.collection('ventas');
const pedidos = db.collection('pedidos');

const texto = (max = 200) => z.string().trim().max(max).optional().default('');
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const cantidad = z.coerce.number().int().min(1, 'Mínimo 1').max(100_000);
const metodoPago = z.enum(['qr', 'efectivo']);
const redondear = (n: number) => Math.round(n * 100) / 100;
const ahora = () => new Date().toISOString();

/** Quien ve todas las ventas y pedidos (cuadre de caja). El resto solo ve lo que registró. */
const VEN_TODO = ['cuadre', 'ventas', 'tesoreria'] as const;
const veTodo = (req: Request) => tieneAlguno(req, [...VEN_TODO]);

// ═════════ Productos ═════════

/** Registro inicial: cuántas unidades hay de cada producto. "reiniciar" empieza un conteo nuevo (vendidos = 0). */
ventasRouter.put('/productos/stock', requiere('ventas'), async (req, res) => {
  const { items, reiniciar } = z
    .object({
      items: z.array(z.object({ id: z.string().min(1).max(100), stockInicial: z.coerce.number().int().min(0).max(1_000_000) })).max(500),
      reiniciar: z.boolean().optional().default(false),
    })
    .parse(req.body);
  const lote = db.batch();
  const docs = items.length ? await db.getAll(...items.map((i) => productos.doc(i.id))) : [];
  docs.forEach((d, i) => {
    if (!d.exists) throw new HttpError(404, 'Uno de los productos ya no existe');
    lote.update(d.ref, {
      stockInicial: items[i].stockInicial,
      ...(reiniciar ? { vendidos: 0, montoVendido: 0, jornada: FieldValue.increment(1) } : {}),
      stockActualizadoPor: req.usuario!.email,
      stockActualizadoEn: FieldValue.serverTimestamp(),
    });
  });
  await lote.commit();
  res.json({ mensaje: reiniciar ? 'Registro inicial guardado. Se empezó un conteo nuevo.' : 'Registro inicial guardado' });
});

ventasRouter.use(
  '/productos',
  crearCrud({
    coleccion: 'productos',
    leer: 'todos',
    escribir: 'ventas',
    borrar: 'ventas',
    esquema: z.object({
      nombre: z.string().trim().min(1, 'Requerido').max(120),
      precio: z.coerce.number().positive('Debe ser mayor a 0'),
      costo: z.coerce.number().min(0).optional().default(0), // costo por unidad (para calcular la ganancia)
      descripcion: texto(500),
      activo: z.boolean().optional().default(true),
    }),
    // Los contadores solo los cambia el servidor (al vender) o el registro inicial.
    preparar: (datos, _req, esNuevo) => (esNuevo ? { ...datos, stockInicial: 0, vendidos: 0, montoVendido: 0, jornada: 0 } : datos),
  }),
);

// ═════════ Registrar ventas (en una transacción: precio del producto + control de existencias) ═════════
interface ItemVenta {
  productoId: string;
  cantidad: number;
  /** Solo para pedidos: precio acordado al tomar el pedido. */
  precioUnitario?: number;
}
interface DatosComunes {
  fecha: string;
  comprador: string;
  metodoPago: 'qr' | 'efectivo';
  referencia: string;
  notas: string;
  pedidoId?: string;
}

async function registrarVentas(tx: Transaction, req: Request, items: ItemVenta[], comun: DatosComunes, permitirInactivos = false) {
  const porProducto = new Map<string, number>();
  for (const it of items) porProducto.set(it.productoId, (porProducto.get(it.productoId) ?? 0) + it.cantidad);
  const docs = await tx.getAll(...[...porProducto.keys()].map((id) => productos.doc(id)));
  const datosProducto = new Map<string, DocumentData>();
  for (const d of docs) {
    const p = d.data();
    if (!p || (!permitirInactivos && p.activo === false)) throw new HttpError(400, 'Un producto no existe o no está disponible');
    const inicial = Number(p.stockInicial ?? 0);
    const vendidos = Number(p.vendidos ?? 0);
    const pide = porProducto.get(d.id)!;
    if (inicial > 0 && vendidos + pide > inicial) {
      throw new HttpError(400, `Solo quedan ${Math.max(0, inicial - vendidos)} de "${p.nombre}"`);
    }
    datosProducto.set(d.id, p);
  }

  const grupo = items.length > 1 ? ventas.doc().id : '';
  const montoPorProducto = new Map<string, number>();
  const creadas = [];
  for (const it of items) {
    const p = datosProducto.get(it.productoId)!;
    const precioUnitario = it.precioUnitario ?? Number(p.precio);
    const total = redondear(it.cantidad * precioUnitario);
    montoPorProducto.set(it.productoId, redondear((montoPorProducto.get(it.productoId) ?? 0) + total));
    const ref = ventas.doc();
    const datos = {
      ...comun,
      pedidoId: comun.pedidoId ?? '',
      productoId: it.productoId,
      producto: String(p.nombre),
      cantidad: it.cantidad,
      precioUnitario,
      total,
      grupo,
      jornada: Number(p.jornada ?? 0),
      cuentaStock: true,
      creadoPor: req.usuario!.email,
    };
    tx.set(ref, { ...datos, creadoEn: FieldValue.serverTimestamp(), actualizadoEn: FieldValue.serverTimestamp() });
    creadas.push({ id: ref.id, ...datos, creadoPorNombre: req.usuario!.nombre, creadoEn: ahora(), actualizadoEn: ahora() });
  }
  for (const [id, cant] of porProducto) {
    tx.update(productos.doc(id), { vendidos: FieldValue.increment(cant), montoVendido: FieldValue.increment(montoPorProducto.get(id)!) });
  }
  return { grupo, ventas: creadas, total: redondear(creadas.reduce((s, v) => s + v.total, 0)) };
}

const comunes = z.object({
  fecha,
  comprador: texto(120),
  metodoPago,
  referencia: texto(80),
  notas: texto(500),
});

/** Una venta con uno o varios productos. Acepta { items: [...] } o el formato antiguo { productoId, cantidad }. */
ventasRouter.post('/ventas', async (req, res) => {
  const base = comunes.parse(req.body);
  const items = Array.isArray(req.body?.items)
    ? z.array(z.object({ productoId: z.string().min(1).max(100), cantidad })).min(1, 'Elige al menos un producto').max(50).parse(req.body.items)
    : [z.object({ productoId: z.string().min(1, 'Elige un producto').max(100), cantidad }).parse(req.body)];
  const resultado = await db.runTransaction((tx) => registrarVentas(tx, req, items, base));
  res.status(201).json(items.length === 1 && !Array.isArray(req.body?.items) ? resultado.ventas[0] : resultado);
});

/** Ajusta los contadores del producto si la venta pertenece al conteo actual. */
function ajusteContador(venta: DocumentData, producto: DocumentData | undefined) {
  return Boolean(producto && venta.cuentaStock && Number(venta.jornada ?? 0) === Number(producto.jornada ?? 0));
}

ventasRouter.put('/ventas/:id', requiere('ventas'), async (req, res) => {
  const cambios = comunes.extend({ cantidad }).parse(req.body);
  const ref = ventas.doc(String(req.params.id));
  const resultado = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, 'No encontrado');
    const v = doc.data()!;
    const pRef = v.productoId ? productos.doc(String(v.productoId)) : null;
    const p = pRef ? (await tx.get(pRef)).data() : undefined;
    const precioUnitario = Number(v.precioUnitario);
    const total = redondear(cambios.cantidad * precioUnitario);
    if (pRef && ajusteContador(v, p)) {
      const delta = cambios.cantidad - Number(v.cantidad);
      const inicial = Number(p!.stockInicial ?? 0);
      if (delta > 0 && inicial > 0 && Number(p!.vendidos ?? 0) + delta > inicial) {
        throw new HttpError(400, `Solo quedan ${Math.max(0, inicial - Number(p!.vendidos ?? 0))} de "${p!.nombre}"`);
      }
      tx.update(pRef, { vendidos: FieldValue.increment(delta), montoVendido: FieldValue.increment(redondear(total - Number(v.total))) });
    }
    const datos = { ...cambios, total, actualizadoPor: req.usuario!.email };
    tx.update(ref, { ...datos, actualizadoEn: FieldValue.serverTimestamp() });
    const { creadoEn, actualizadoEn: _a, ...resto } = v;
    return { id: ref.id, ...resto, ...datos, creadoEn: creadoEn?.toDate?.()?.toISOString() ?? null, actualizadoEn: ahora() };
  });
  res.json(await conAutor(resultado));
});

ventasRouter.delete('/ventas/:id', requiere('ventas'), async (req, res) => {
  const ref = ventas.doc(String(req.params.id));
  const previo = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) return null;
    const v = doc.data()!;
    const pRef = v.productoId ? productos.doc(String(v.productoId)) : null;
    const p = pRef ? (await tx.get(pRef)).data() : undefined;
    if (pRef && ajusteContador(v, p)) {
      tx.update(pRef, { vendidos: FieldValue.increment(-Number(v.cantidad)), montoVendido: FieldValue.increment(-Number(v.total)) });
    }
    tx.delete(ref);
    return v;
  });
  if (previo) await auditar(req, 'eliminar', { coleccion: 'ventas', docId: ref.id, datos: previo });
  res.status(204).end();
});

// Lectura de ventas (con ?desde=&hasta=): el cuadre completo lo ve quien tiene "cuadre", "ventas" o "tesoreria".
ventasRouter.use(
  '/ventas',
  crearCrud({
    coleccion: 'ventas',
    campoFecha: 'fecha',
    leer: 'todos',
    escribir: 'ventas', // no se usa: las rutas de arriba atienden POST, PUT y DELETE
    borrar: 'ventas',
    alcance: async (req) => ((await veTodo(req)) ? null : (item) => item.creadoPor === req.usuario!.email),
    esquema: z.object({}),
  }),
);

// ═════════ Pedidos anticipados (kermes) ═════════
const ESTADOS_PEDIDO = ['pendiente', 'listo', 'entregado', 'cancelado'] as const;

const esquemaPedido = z.object({
  cliente: z.string().trim().min(2, 'Escribe el nombre del cliente').max(120),
  telefono: texto(30),
  fechaEntrega: z.union([fecha, z.literal('')]).optional().default(''),
  notas: texto(500),
  items: z.array(z.object({ productoId: z.string().min(1).max(100), cantidad })).min(1, 'Elige al menos un producto').max(50),
});

function pedidoAObjeto(id: string, d: DocumentData) {
  const { creadoEn, actualizadoEn, cobradoEn, ...resto } = d;
  const iso = (v: unknown) => (v as { toDate?: () => Date })?.toDate?.()?.toISOString() ?? null;
  return { id, ...resto, creadoEn: iso(creadoEn), actualizadoEn: iso(actualizadoEn), cobradoEn: iso(cobradoEn) };
}

/** Precios del pedido: se toman del producto al anotarlo (precio fijo). */
async function itemsConPrecio(items: { productoId: string; cantidad: number }[]) {
  const unicos = [...new Set(items.map((i) => i.productoId))];
  const docs = await db.getAll(...unicos.map((id) => productos.doc(id)));
  const mapa = new Map(docs.map((d) => [d.id, d.data()]));
  const conPrecio = items.map((it) => {
    const p = mapa.get(it.productoId);
    if (!p || p.activo === false) throw new HttpError(400, 'Un producto no existe o no está disponible');
    const precioUnitario = Number(p.precio);
    return { productoId: it.productoId, producto: String(p.nombre), cantidad: it.cantidad, precioUnitario, total: redondear(precioUnitario * it.cantidad) };
  });
  return { items: conPrecio, total: redondear(conPrecio.reduce((s, i) => s + i.total, 0)) };
}

async function pedidoGestionable(req: Request, id: string) {
  const ref = pedidos.doc(id);
  const doc = await ref.get();
  if (!doc.exists) throw new HttpError(404, 'Pedido no encontrado');
  const p = doc.data()!;
  const gestor = (await contexto(req)).permisos.includes('ventas');
  if (!gestor && p.creadoPor !== req.usuario!.email) throw new HttpError(404, 'Pedido no encontrado');
  return { ref, p, gestor };
}

ventasRouter.get('/pedidos', async (req, res) => {
  const snap = (await veTodo(req)) ? await pedidos.get() : await pedidos.where('creadoPor', '==', req.usuario!.email).get();
  const items = snap.docs.map((d) => pedidoAObjeto(d.id, d.data()) as ReturnType<typeof pedidoAObjeto> & { fechaEntrega?: string });
  items.sort((a, b) => String(a.fechaEntrega || '9999').localeCompare(String(b.fechaEntrega || '9999')) || String(b.creadoEn).localeCompare(String(a.creadoEn)));
  res.json(await conAutores(items));
});

ventasRouter.post('/pedidos', async (req, res) => {
  const datos = esquemaPedido.parse(req.body);
  const calculado = await itemsConPrecio(datos.items);
  const ref = await pedidos.add({
    ...datos,
    ...calculado,
    estado: 'pendiente',
    pagado: false,
    creadoPor: req.usuario!.email,
    creadoEn: FieldValue.serverTimestamp(),
    actualizadoEn: FieldValue.serverTimestamp(),
  });
  res.status(201).json(await conAutor(pedidoAObjeto(ref.id, (await ref.get()).data()!)));
});

ventasRouter.put('/pedidos/:id', async (req, res) => {
  const { ref, p } = await pedidoGestionable(req, String(req.params.id));
  const datos = esquemaPedido.parse(req.body);
  // Un pedido ya cobrado conserva sus productos y montos (ya se registraron como ventas).
  const calculado = p.pagado ? { items: p.items, total: p.total } : await itemsConPrecio(datos.items);
  await ref.update({ ...datos, ...calculado, actualizadoPor: req.usuario!.email, actualizadoEn: FieldValue.serverTimestamp() });
  res.json(await conAutor(pedidoAObjeto(ref.id, (await ref.get()).data()!)));
});

ventasRouter.patch('/pedidos/:id/estado', async (req, res) => {
  const { estado } = z.object({ estado: z.enum(ESTADOS_PEDIDO) }).parse(req.body);
  const { ref, p } = await pedidoGestionable(req, String(req.params.id));
  if (estado === 'cancelado' && p.pagado) throw new HttpError(400, 'El pedido ya fue cobrado; para anularlo elimina sus ventas en el cuadre');
  await ref.update({ estado, actualizadoPor: req.usuario!.email, actualizadoEn: FieldValue.serverTimestamp() });
  res.json(await conAutor(pedidoAObjeto(ref.id, (await ref.get()).data()!)));
});

/** Cobrar el pedido: se registran sus ventas (con el precio del pedido) y queda como pagado. */
ventasRouter.post('/pedidos/:id/cobrar', async (req, res) => {
  const datos = z.object({ fecha, metodoPago, referencia: texto(80) }).parse(req.body);
  const { ref } = await pedidoGestionable(req, String(req.params.id));
  const resultado = await db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data();
    if (!p) throw new HttpError(404, 'Pedido no encontrado');
    if (p.pagado) throw new HttpError(409, 'Este pedido ya fue cobrado');
    if (p.estado === 'cancelado') throw new HttpError(400, 'El pedido está cancelado');
    const items = (p.items as ItemVenta[]).map((i) => ({ productoId: i.productoId, cantidad: Number(i.cantidad), precioUnitario: Number(i.precioUnitario) }));
    const r = await registrarVentas(
      tx,
      req,
      items,
      { fecha: datos.fecha, comprador: String(p.cliente), metodoPago: datos.metodoPago, referencia: datos.referencia, notas: 'Pedido anticipado', pedidoId: ref.id },
      true,
    );
    tx.update(ref, {
      pagado: true,
      metodoPago: datos.metodoPago,
      ventaIds: r.ventas.map((v) => v.id),
      cobradoPor: req.usuario!.email,
      cobradoEn: FieldValue.serverTimestamp(),
      actualizadoEn: FieldValue.serverTimestamp(),
    });
    return r;
  });
  res.status(201).json(resultado);
});

ventasRouter.delete('/pedidos/:id', requiere('ventas'), async (req, res) => {
  const ref = pedidos.doc(String(req.params.id));
  const previo = await ref.get();
  if (previo.exists) {
    await ref.delete();
    await auditar(req, 'eliminar', { coleccion: 'pedidos', docId: ref.id, datos: previo.data() });
  }
  res.status(204).end();
});
