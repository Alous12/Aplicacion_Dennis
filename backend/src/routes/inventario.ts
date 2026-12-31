import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { auditar } from '../lib/auditoria';
import { conAutores } from '../lib/cuentas';
import { aObjeto } from '../lib/crud';
import { HttpError } from '../lib/errores';
import { db } from '../lib/firebase';
import { requiere } from '../lib/permisos';
import { nombrePersona } from '../lib/personas';

/**
 * Ingresos y salidas del inventario. La cantidad de un artículo SOLO cambia aquí (en una transacción),
 * así siempre queda registrado quién movió qué, cuándo y cuánto quedó.
 * - ingreso: entra producto (compra, donación…).
 * - entrega: sale producto; se guarda quién lo entregó y quién lo recibió (personas registradas).
 * - ajuste: corrige la cantidad cuando el conteo real no coincide.
 * El artículo se crea y edita en /inventario (ver modulos.ts).
 */
export const inventarioRouter = Router();
const articulos = db.collection('inventario');
const movimientos = db.collection('movimientosInventario');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const redondear = (n: number) => Math.round(n * 100) / 100;

const base = {
  fecha: z.string().regex(FECHA, 'Fecha inválida'),
  notas: z.string().trim().max(500).optional().default(''),
};
// Mínimo 0,01: las cantidades se guardan con dos decimales (p. ej. 2,5 kg).
const cantidad = z.coerce.number().min(0.01, 'La cantidad debe ser mayor a 0').max(1_000_000).transform(redondear);
const esquema = z.discriminatedUnion('tipo', [
  z.object({ ...base, tipo: z.literal('ingreso'), cantidad }),
  z.object({
    ...base,
    tipo: z.literal('entrega'),
    cantidad,
    entregaId: z.string().min(1, 'Elige quién entrega').max(100),
    recibeId: z.string().min(1, 'Elige quién recibe').max(100),
  }),
  z.object({ ...base, tipo: z.literal('ajuste'), cantidadReal: z.coerce.number().min(0, 'No puede ser negativo').max(1_000_000).transform(redondear) }),
]);

inventarioRouter.post('/inventario/:id/movimientos', requiere('recursos'), async (req, res) => {
  const datos = esquema.parse(req.body);
  const ref = articulos.doc(String(req.params.id));
  const movRef = movimientos.doc();
  const nuevaCantidad = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, 'El artículo no existe');
    const articulo = doc.data()!;
    const antes = redondear(Number(articulo.cantidad) || 0);

    let cambio: number;
    let personas = { entregaId: '', entrega: '', recibeId: '', recibe: '' };
    if (datos.tipo === 'entrega') {
      if (datos.cantidad > antes) throw new HttpError(400, `Solo hay ${antes} de "${articulo.nombre}"`);
      const [entrega, recibe] = await tx.getAll(
        db.collection('personas').doc(datos.entregaId),
        db.collection('personas').doc(datos.recibeId),
      );
      if (!entrega.exists) throw new HttpError(400, 'La persona que entrega no está registrada');
      if (!recibe.exists) throw new HttpError(400, 'La persona que recibe no está registrada');
      personas = {
        entregaId: entrega.id,
        entrega: nombrePersona(entrega.data()),
        recibeId: recibe.id,
        recibe: nombrePersona(recibe.data()),
      };
      cambio = -datos.cantidad;
    } else if (datos.tipo === 'ingreso') {
      cambio = datos.cantidad;
    } else {
      cambio = redondear(datos.cantidadReal - antes);
      if (cambio === 0) throw new HttpError(400, 'Esa ya es la cantidad registrada');
    }

    const despues = redondear(antes + cambio);
    const precioUnitario = Number(articulo.precio) || 0;
    // Nombres y precio quedan copiados: el reporte no cambia si luego se edita o elimina el artículo o la persona.
    tx.set(movRef, {
      tipo: datos.tipo,
      fecha: datos.fecha,
      articuloId: ref.id,
      articulo: String(articulo.nombre ?? ''),
      unidad: String(articulo.unidad ?? ''),
      cantidad: Math.abs(cambio),
      cambio,
      cantidadDespues: despues,
      precioUnitario,
      total: redondear(Math.abs(cambio) * precioUnitario),
      ...personas,
      notas: datos.notas,
      creadoPor: req.usuario!.email,
      creadoEn: FieldValue.serverTimestamp(),
    });
    tx.update(ref, { cantidad: despues, actualizadoPor: req.usuario!.email, actualizadoEn: FieldValue.serverTimestamp() });
    return despues;
  });
  const creado = await movRef.get();
  res.status(201).json({ movimiento: aObjeto(creado.id, creado.data()!), cantidad: nuevaCantidad });
});

inventarioRouter.get('/movimientos-inventario', requiere('recursos'), async (req, res) => {
  let consulta: FirebaseFirestore.Query = movimientos;
  const { desde, hasta } = req.query;
  if (typeof desde === 'string' && FECHA.test(desde)) consulta = consulta.where('fecha', '>=', desde);
  if (typeof hasta === 'string' && FECHA.test(hasta)) consulta = consulta.where('fecha', '<=', hasta);
  const lista = (await consulta.get()).docs.map((d) => ({ fecha: String(d.data().fecha), ...aObjeto(d.id, d.data()) }));
  lista.sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.creadoEn).localeCompare(String(a.creadoEn)));
  res.json(await conAutores(lista));
});

/** Anula un movimiento registrado por error y devuelve la cantidad al inventario. */
inventarioRouter.delete('/movimientos-inventario/:id', requiere('recursos'), async (req, res) => {
  const ref = movimientos.doc(String(req.params.id));
  const previo = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, 'No encontrado');
    const m = doc.data()!;
    const artRef = articulos.doc(String(m.articuloId));
    const articulo = await tx.get(artRef);
    if (articulo.exists) {
      const queda = redondear((Number(articulo.data()!.cantidad) || 0) - Number(m.cambio));
      if (queda < 0) throw new HttpError(400, `No se puede anular: parte de ese ingreso de "${m.articulo}" ya salió del inventario`);
      tx.update(artRef, { cantidad: queda, actualizadoPor: req.usuario!.email, actualizadoEn: FieldValue.serverTimestamp() });
    }
    tx.delete(ref);
    return m;
  });
  await auditar(req, 'eliminar', {
    coleccion: 'movimientosInventario',
    docId: ref.id,
    descripcion: `Anuló ${previo.tipo} de ${previo.cantidad} "${previo.articulo}"`,
    datos: previo,
  });
  res.status(204).end();
});
