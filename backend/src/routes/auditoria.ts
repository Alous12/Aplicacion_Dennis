import { Router } from 'express';
import { z } from 'zod';
import { actividadVisible } from '../lib/actividad';
import { db } from '../lib/firebase';
import { requiereAdmin } from '../lib/permisos';

/** Registro de actividad: solo el administrador. */
export const auditoriaRouter = Router();
auditoriaRouter.use(requiereAdmin);

auditoriaRouter.get('/', async (req, res) => {
  const limite = z.coerce.number().int().min(1).max(500).optional().default(200).parse(req.query.limite || undefined);
  const snap = await db.collection('auditoria').orderBy('fecha', 'desc').limit(limite).get();
  // Nunca se envía lo guardado tal cual: solo su versión legible (ver lib/actividad.ts).
  res.json(await actividadVisible(snap.docs));
});
