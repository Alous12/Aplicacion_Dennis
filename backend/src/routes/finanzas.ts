import { Router } from 'express';
import { AggregateField } from 'firebase-admin/firestore';
import { z } from 'zod';
import { db } from '../lib/firebase';
import { requiere } from '../lib/permisos';

/**
 * Resumen financiero (permiso "tesoreria"):
 * - Totales de los últimos meses (ingresos, ventas y egresos) para la comparación "↑ 12%" y el gráfico de barras.
 * - Saldo (todo lo que entró menos lo que salió), dinero apartado en presupuestos "de los fondos" y lo disponible.
 */
export const finanzasRouter = Router();
finanzasRouter.use(requiere('tesoreria'));

const redondear = (n: number) => Math.round(n * 100) / 100;

function mesesHasta(mes: string, cantidad: number): string[] {
  const [a, m] = mes.split('-').map(Number);
  return Array.from({ length: cantidad }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 1 - (cantidad - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

async function sumaTotal(coleccion: string, campo: string): Promise<number> {
  const snap = await db.collection(coleccion).aggregate({ total: AggregateField.sum(campo) }).get();
  return Number(snap.data().total ?? 0);
}

const variacion = (actual: number, anterior: number) => (anterior > 0 ? Math.round(((actual - anterior) / anterior) * 1000) / 10 : null);

finanzasRouter.get('/resumen', async (req, res) => {
  const hoy = new Date().toISOString().slice(0, 7);
  const mes = z.string().regex(/^\d{4}-\d{2}$/).optional().default(hoy).parse(req.query.mes || undefined);
  const cantidad = z.coerce.number().int().min(2).max(24).optional().default(6).parse(req.query.meses || undefined);
  const meses = mesesHasta(mes, cantidad);
  const desde = `${meses[0]}-01`;
  const hasta = `${mes}-31`;

  const [ingresos, egresos, ventas, totalIngresos, totalVentas, totalEgresos, presupuestos, egresosPresupuesto] = await Promise.all([
    db.collection('ingresos').where('fecha', '>=', desde).select('fecha', 'monto').get(),
    db.collection('egresos').where('fecha', '>=', desde).select('fecha', 'monto').get(),
    db.collection('ventas').where('fecha', '>=', desde).select('fecha', 'total').get(),
    sumaTotal('ingresos', 'monto'),
    sumaTotal('ventas', 'total'),
    sumaTotal('egresos', 'monto'),
    db.collection('presupuestos').get(),
    db.collection('egresos').where('presupuestoId', '>', '').select('presupuestoId', 'monto').get(),
  ]);

  const porMes = new Map(meses.map((m) => [m, { mes: m, ingresos: 0, ventas: 0, egresos: 0 }]));
  const sumar = (snap: FirebaseFirestore.QuerySnapshot, campo: 'ingresos' | 'ventas' | 'egresos', campoMonto: string) => {
    for (const d of snap.docs) {
      const f = String(d.get('fecha') ?? '');
      if (f > hasta) continue;
      const fila = porMes.get(f.slice(0, 7));
      if (fila) fila[campo] += Number(d.get(campoMonto) ?? 0);
    }
  };
  sumar(ingresos, 'ingresos', 'monto');
  sumar(ventas, 'ventas', 'total');
  sumar(egresos, 'egresos', 'monto');
  const filas = [...porMes.values()].map((f) => ({
    mes: f.mes,
    ingresos: redondear(f.ingresos),
    ventas: redondear(f.ventas),
    egresos: redondear(f.egresos),
    entradas: redondear(f.ingresos + f.ventas),
  }));
  const actual = filas[filas.length - 1];
  const anterior = filas[filas.length - 2];

  // Lo gastado de cada presupuesto (egresos vinculados) y lo que sigue apartado de los fondos.
  const ejecutado: Record<string, number> = {};
  for (const d of egresosPresupuesto.docs) {
    const id = String(d.get('presupuestoId'));
    ejecutado[id] = redondear((ejecutado[id] ?? 0) + Number(d.get('monto') ?? 0));
  }
  let reservado = 0;
  for (const d of presupuestos.docs) {
    const p = d.data();
    if (p.fuente === 'fondos' && p.tipo !== 'ingreso' && !p.cerrado) {
      reservado += Math.max(0, Number(p.montoPlanificado ?? 0) - (ejecutado[d.id] ?? 0));
    }
  }
  const saldo = redondear(totalIngresos + totalVentas - totalEgresos);
  res.json({
    meses: filas,
    actual,
    anterior,
    variacion: { entradas: variacion(actual.entradas, anterior.entradas), egresos: variacion(actual.egresos, anterior.egresos) },
    saldo,
    reservado: redondear(reservado),
    disponible: redondear(saldo - reservado),
    ejecutado,
  });
});
