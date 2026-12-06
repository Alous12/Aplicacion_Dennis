import { Router, type Request } from 'express';
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { z } from 'zod';
import { auditar } from '../lib/auditoria';
import { HttpError } from '../lib/errores';
import { db } from '../lib/firebase';
import { requiere, tienePermiso } from '../lib/permisos';

/**
 * Gestión de iglesia: reportes y tareas.
 * - Cualquiera puede REPORTAR algo (p. ej. "se dañó el micrófono") o crear una tarea para sí mismo.
 * - Con el permiso "tareas" se asignan tareas a otras personas, se ven todas y se pueden eliminar.
 * - El estado (Por hacer / En progreso / Concluido) lo cambia la persona asignada, quien la creó o quien tenga el permiso.
 */
export const tareasRouter = Router();
const tareas = db.collection('tareas');
const usuarios = db.collection('usuarios');

const ESTADOS = ['por_hacer', 'en_progreso', 'concluido'] as const;

const esquema = z.object({
  titulo: z.string().trim().min(2, 'Título muy corto').max(150),
  descripcion: z.string().trim().max(2000).optional().default(''),
  tipo: z.enum(['tarea', 'reporte']).optional().default('tarea'),
  prioridad: z.enum(['baja', 'media', 'alta']).optional().default('media'),
  asignadoA: z.string().trim().toLowerCase().max(120).optional().default(''),
  fechaLimite: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'), z.literal('')]).optional().default(''),
  estado: z.enum(ESTADOS).optional().default('por_hacer'),
});

function aObjeto(id: string, d: DocumentData) {
  const { creadoEn, actualizadoEn, concluidoEn, ...resto } = d;
  const iso = (v: unknown) => (v as { toDate?: () => Date })?.toDate?.()?.toISOString() ?? null;
  return { id, ...resto, creadoEn: iso(creadoEn), actualizadoEn: iso(actualizadoEn), concluidoEn: iso(concluidoEn) };
}

/** Nombre de la persona a la que se asigna; debe ser una cuenta activa. */
async function nombreAsignado(email: string): Promise<string> {
  if (!email) return '';
  const u = (await usuarios.doc(email).get()).data();
  if (!u || u.estado !== 'activo') throw new HttpError(400, 'La persona asignada no existe o no está activa');
  return String(u.nombre ?? email);
}

/** Sin el permiso "tareas" solo se puede dejar sin asignar o asignarse a sí mismo. */
async function validarAsignacion(req: Request, asignadoA: string) {
  if (asignadoA && asignadoA !== req.usuario!.sub && !(await tienePermiso(req, 'tareas'))) {
    throw new HttpError(403, 'Solo quien tiene el permiso de tareas puede asignarlas a otras personas');
  }
}

async function tareaVisible(req: Request, id: string) {
  const ref = tareas.doc(id);
  const doc = await ref.get();
  if (!doc.exists) throw new HttpError(404, 'Tarea no encontrada');
  const t = doc.data()!;
  const yo = req.usuario!.sub;
  const propia = t.asignadoA === yo || t.creadoPor === yo;
  const gestor = await tienePermiso(req, 'tareas');
  if (!propia && !gestor) throw new HttpError(404, 'Tarea no encontrada');
  return { ref, t, gestor, esCreador: t.creadoPor === yo };
}

/** Resumen para el aviso "Tienes N tareas pendientes" debajo del nombre. */
tareasRouter.get('/resumen', async (req, res) => {
  const snap = await tareas.where('asignadoA', '==', req.usuario!.sub).get();
  const hoy = new Date().toISOString().slice(0, 10);
  let porHacer = 0;
  let enProgreso = 0;
  let vencidas = 0;
  for (const d of snap.docs) {
    const t = d.data();
    if (t.estado === 'concluido') continue;
    if (t.estado === 'en_progreso') enProgreso++;
    else porHacer++;
    if (t.fechaLimite && t.fechaLimite < hoy) vencidas++;
  }
  res.json({ pendientes: porHacer + enProgreso, porHacer, enProgreso, vencidas });
});

/** Personas a las que se puede asignar una tarea (solo con el permiso "tareas"). */
tareasRouter.get('/asignables', requiere('tareas'), async (_req, res) => {
  const snap = await usuarios.where('estado', '==', 'activo').get();
  res.json(
    snap.docs
      .map((d) => ({ id: d.id, nombre: String(d.data().nombre ?? d.id) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre)),
  );
});

tareasRouter.get('/', async (req, res) => {
  const yo = req.usuario!.sub;
  let docs: FirebaseFirestore.QueryDocumentSnapshot[];
  if (await tienePermiso(req, 'tareas')) {
    docs = (await tareas.get()).docs;
  } else {
    // Sin permiso: solo las que tiene asignadas y las que reportó o creó.
    const [mias, creadas] = await Promise.all([tareas.where('asignadoA', '==', yo).get(), tareas.where('creadoPor', '==', yo).get()]);
    const unicos = new Map(mias.docs.concat(creadas.docs).map((d) => [d.id, d]));
    docs = [...unicos.values()];
  }
  const items = docs.map((d) => aObjeto(d.id, d.data()));
  items.sort((a, b) => String(b.creadoEn ?? '').localeCompare(String(a.creadoEn ?? '')));
  res.json(items);
});

tareasRouter.post('/', async (req, res) => {
  const datos = esquema.parse(req.body);
  await validarAsignacion(req, datos.asignadoA);
  const ref = await tareas.add({
    ...datos,
    asignadoNombre: await nombreAsignado(datos.asignadoA),
    creadoPor: req.usuario!.sub,
    creadoPorNombre: req.usuario!.nombre,
    creadoEn: FieldValue.serverTimestamp(),
    actualizadoEn: FieldValue.serverTimestamp(),
    ...(datos.estado === 'concluido' ? { concluidoEn: FieldValue.serverTimestamp() } : {}),
  });
  res.status(201).json(aObjeto(ref.id, (await ref.get()).data()!));
});

/** Editar todos los datos: quien la creó o quien tiene el permiso "tareas". */
tareasRouter.put('/:id', async (req, res) => {
  const { ref, t, gestor, esCreador } = await tareaVisible(req, String(req.params.id));
  if (!gestor && !esCreador) throw new HttpError(403, 'Solo puedes cambiar el estado de esta tarea');
  const datos = esquema.parse(req.body);
  if (datos.asignadoA !== t.asignadoA) await validarAsignacion(req, datos.asignadoA);
  await ref.update({
    ...datos,
    asignadoNombre: datos.asignadoA === t.asignadoA ? (t.asignadoNombre ?? '') : await nombreAsignado(datos.asignadoA),
    actualizadoPor: req.usuario!.sub,
    actualizadoEn: FieldValue.serverTimestamp(),
    ...(datos.estado === 'concluido' && t.estado !== 'concluido' ? { concluidoEn: FieldValue.serverTimestamp() } : {}),
  });
  res.json(aObjeto(ref.id, (await ref.get()).data()!));
});

/** Cambiar solo el estado: la persona asignada, quien la creó o quien tiene el permiso. */
tareasRouter.patch('/:id/estado', async (req, res) => {
  const { estado } = z.object({ estado: z.enum(ESTADOS) }).parse(req.body);
  const { ref, t } = await tareaVisible(req, String(req.params.id));
  await ref.update({
    estado,
    actualizadoPor: req.usuario!.sub,
    actualizadoEn: FieldValue.serverTimestamp(),
    ...(estado === 'concluido' && t.estado !== 'concluido' ? { concluidoEn: FieldValue.serverTimestamp() } : {}),
  });
  res.json(aObjeto(ref.id, (await ref.get()).data()!));
});

/** Eliminar: SOLO quien tiene el permiso "tareas". */
tareasRouter.delete('/:id', requiere('tareas'), async (req, res) => {
  const ref = tareas.doc(String(req.params.id));
  const previo = await ref.get();
  if (previo.exists) {
    await ref.delete();
    await auditar(req, 'eliminar', { coleccion: 'tareas', docId: ref.id, datos: previo.data() });
  }
  res.status(204).end();
});
