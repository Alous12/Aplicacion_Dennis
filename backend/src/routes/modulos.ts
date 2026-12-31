import { Router, type Request } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { auditar } from '../lib/auditoria';
import { crearCrud } from '../lib/crud';
import { HttpError } from '../lib/errores';
import { db } from '../lib/firebase';
import { contexto, requiere, requiereAdmin, tienePermiso, type Acceso } from '../lib/permisos';

// ───────── Ayudantes de validación ─────────
const texto = (max = 200) => z.string().trim().max(max).optional().default('');
const requerido = (max = 200) => z.string().trim().min(1, 'Requerido').max(max);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const fechaOpcional = z.union([fecha, z.literal('')]).optional().default('');
const hora = z.union([z.string().regex(/^\d{2}:\d{2}$/, 'Hora inválida'), z.literal('')]).optional().default('');
const numero = z.coerce.number().min(0, 'No puede ser negativo').optional().default(0);
const monto = z.coerce.number().positive('Debe ser mayor a 0');
const booleano = z.boolean().optional().default(false);
const ids = z.array(z.string().max(100)).max(2000).optional().default([]);
const opcion = <T extends [string, ...string[]]>(valores: T, porDefecto: T[number]) =>
  z.enum(valores).optional().default(porDefecto as never);

/** Fecha de hoy AAAA-MM-DD (hora de Bolivia, UTC-4). */
const hoyISO = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);

// ───────── Permisos por módulo ─────────
// 'todos' = cualquier usuario con sesión; si no, el permiso que debe tener su categoría (ver lib/permisos.ts).
const TODOS: Acceso = 'todos';

export const modulos = Router();

// ═════════ Miembros & Visitantes ═════════
modulos.use(
  '/personas',
  crearCrud({
    coleccion: 'personas',
    leer: TODOS,
    escribir: TODOS,
    borrar: 'miembros',
    esquema: z.object({
      nombre: requerido(80),
      apellido: texto(80),
      telefono: texto(30),
      email: z.union([z.email('Correo inválido'), z.literal('')]).optional().default(''),
      fechaNacimiento: fechaOpcional,
      direccion: texto(200),
      actividadEconomica: texto(120), // a qué se dedica (profesión, oficio o negocio)
      categoriaId: texto(100), // cargo: Pastor, Diácono, Líder… (ver routes/categorias.ts)
      tipo: opcion(['miembro', 'visitante'], 'visitante'),
      etapa: opcion(
        ['registro', 'bautismo_discipulado', 'integracion_celula', 'seguimiento_visitante', 'invitacion_actividades'],
        'registro',
      ),
      bautizado: booleano,
      celulaId: texto(100),
      fechaRegistro: fechaOpcional,
      notas: texto(1000),
    }),
    preparar: async (datos) => {
      if (datos.categoriaId && !(await db.collection('categorias').doc(String(datos.categoriaId)).get()).exists) {
        throw new HttpError(400, 'La categoría no existe');
      }
      return datos;
    },
  }),
);

modulos.use(
  '/celulas',
  crearCrud({
    coleccion: 'celulas', // iglesias en el hogar
    leer: TODOS,
    escribir: 'miembros',
    borrar: 'miembros',
    esquema: z.object({
      nombre: requerido(80),
      lider: texto(100),
      anfitrion: texto(100),
      direccion: texto(200),
      dia: opcion(['', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'], ''),
      hora,
      activa: z.boolean().optional().default(true),
    }),
  }),
);

// ═════════ Eventos & Cultos ═════════
modulos.use(
  '/eventos',
  crearCrud({
    coleccion: 'eventos',
    campoFecha: 'fecha',
    leer: TODOS,
    escribir: TODOS,
    borrar: 'eventos',
    esquema: z.object({
      titulo: requerido(120),
      tipo: opcion(['culto', 'evento', 'reunion', 'conferencia', 'otro'], 'culto'),
      fecha,
      hora,
      lugar: texto(150),
      descripcion: texto(2000),
      estado: opcion(['planificado', 'publicado', 'realizado', 'evaluado', 'cancelado'], 'planificado'),
      requiereInscripcion: booleano,
      cupo: numero,
      inscritos: ids,
      asistentes: ids,
      asistenciaExtra: numero, // asistentes que no están registrados como personas
      evaluacionCalificacion: z.coerce.number().int().min(0).max(5).optional().default(0),
      evaluacionComentarios: texto(2000),
    }),
  }),
);

// ═════════ Ministerios ═════════
modulos.use(
  '/ministerios',
  crearCrud({
    coleccion: 'ministerios',
    leer: TODOS,
    escribir: 'ministerios',
    borrar: 'ministerios',
    esquema: z.object({
      nombre: requerido(80),
      descripcion: texto(1000),
      lider: texto(100),
      necesidades: texto(1000),
      voluntariosRequeridos: numero,
      convocatoriaAbierta: booleano,
    }),
  }),
);

// Personas que sirven: se gestionan en Ministerios → Servidores y se asignan a los eventos.
modulos.use(
  '/voluntarios',
  crearCrud({
    coleccion: 'voluntarios',
    leer: TODOS,
    escribir: TODOS,
    borrar: 'ministerios',
    esquema: z.object({
      ministerioId: requerido(100),
      personaId: requerido(100),
      estado: opcion(['solicitud', 'revision', 'asignado', 'capacitacion', 'activo', 'rechazado', 'inactivo'], 'solicitud'),
      funcion: texto(100),
      perfil: texto(1000),
      capacitaciones: texto(1000),
      eventosAsignados: ids,
      feedback: texto(1000),
      reconocimiento: texto(300),
    }),
  }),
);

// ───────── Necesidades de cada ministerio (una por una) ─────────
// Cualquiera puede anotar una necesidad; marcarla como resuelta, editarla o eliminarla requiere el permiso "ministerios".
modulos.patch('/necesidades/:id/estado', async (req, res) => {
  if (!(await tienePermiso(req, 'ministerios'))) throw new HttpError(403, 'No tienes permiso para marcar necesidades como resueltas');
  const { estado } = z.object({ estado: z.enum(['pendiente', 'resuelta']) }).parse(req.body);
  const ref = db.collection('necesidades').doc(String(req.params.id));
  if (!(await ref.get()).exists) throw new HttpError(404, 'No encontrado');
  const cambios =
    estado === 'resuelta'
      ? { estado, resueltaPor: req.usuario!.email, resueltaEn: hoyISO() }
      : { estado, resueltaPor: '', resueltaEn: '' };
  await ref.update({ ...cambios, actualizadoPor: req.usuario!.email, actualizadoEn: FieldValue.serverTimestamp() });
  res.json({ id: ref.id, ...cambios });
});

modulos.use(
  '/necesidades',
  crearCrud({
    coleccion: 'necesidades',
    leer: TODOS,
    escribir: TODOS,
    editar: 'ministerios',
    borrar: 'ministerios',
    esquema: z.object({
      ministerioId: requerido(100),
      titulo: z.string().trim().min(2, 'Describe la necesidad').max(150),
      descripcion: texto(1000),
      prioridad: opcion(['baja', 'media', 'alta'], 'media'),
      estado: opcion(['pendiente', 'resuelta'], 'pendiente'),
    }),
    preparar: async (datos, _req, esNuevo, previo) => {
      if (!(await db.collection('ministerios').doc(String(datos.ministerioId)).get()).exists) {
        throw new HttpError(400, 'El ministerio no existe');
      }
      // El estado solo cambia con el botón "Resuelta" (PATCH /necesidades/:id/estado).
      return { ...datos, estado: esNuevo ? 'pendiente' : (previo?.estado ?? 'pendiente') };
    },
  }),
);

// ═════════ Gestión de Recursos ═════════
// Los ingresos, entregas y ajustes de cantidad están en routes/inventario.ts.
modulos.use(
  '/inventario',
  crearCrud({
    coleccion: 'inventario',
    leer: TODOS,
    escribir: 'recursos',
    borrar: 'recursos',
    esquema: z.object({
      nombre: requerido(100),
      categoria: opcion(['insumo', 'equipo', 'mobiliario', 'instrumento', 'otro'], 'equipo'),
      cantidad: numero, // solo al crear; después cambia con los movimientos
      stockMinimo: numero, // avisa cuando quedan estas unidades o menos (0 = sin aviso)
      precio: numero, // por unidad
      unidad: texto(30),
      estado: opcion(['bueno', 'regular', 'danado'], 'bueno'),
      ubicacion: texto(100),
      notas: texto(500),
    }),
    preparar: (datos, _req, esNuevo) => {
      if (esNuevo) return datos;
      const { cantidad, ...resto } = datos;
      return resto;
    },
  }),
);

modulos.use(
  '/espacios',
  crearCrud({
    coleccion: 'espacios',
    leer: TODOS,
    escribir: 'recursos',
    borrar: 'recursos',
    esquema: z.object({
      nombre: requerido(80),
      capacidad: numero,
      descripcion: texto(500),
    }),
  }),
);

modulos.use(
  '/reservas',
  crearCrud({
    coleccion: 'reservas',
    campoFecha: 'fecha',
    leer: TODOS,
    escribir: TODOS,
    borrar: TODOS,
    esquema: z.object({
      espacioId: requerido(100),
      fecha,
      horaInicio: hora,
      horaFin: hora,
      responsable: texto(100),
      motivo: texto(300),
    }),
  }),
);

modulos.use(
  '/mantenimientos',
  crearCrud({
    coleccion: 'mantenimientos',
    campoFecha: 'fecha',
    leer: TODOS,
    escribir: TODOS,
    borrar: 'recursos',
    esquema: z.object({
      objetivo: requerido(120),
      tipo: opcion(['preventivo', 'correctivo'], 'preventivo'),
      fecha,
      descripcion: texto(1000),
      responsable: texto(100),
      costo: numero,
      estado: opcion(['pendiente', 'en_proceso', 'completado'], 'pendiente'),
    }),
  }),
);


// ═════════ Iglesias en el hogar: control de asistencia ═════════
// Quien tiene "miembros" gestiona la asistencia de todas; quien tiene "hogar", solo la de SU iglesia en el hogar.
async function puedeGestionarHogar(req: Request, celulaId: string) {
  const ctx = await contexto(req);
  if (ctx.permisos.includes('miembros')) return;
  if (ctx.permisos.includes('hogar') && ctx.celulaId && ctx.celulaId === celulaId) return;
  throw new HttpError(403, 'Solo puedes gestionar la asistencia de tu iglesia en el hogar');
}

const asistencias = db.collection('asistencias');
const idAsistencia = (celulaId: string, f: string) => `${celulaId}_${f}`;

modulos.get('/asistencias', async (req, res) => {
  const celulaId = z.string().min(1, 'Elige una iglesia en el hogar').max(100).parse(req.query.celulaId);
  await puedeGestionarHogar(req, celulaId);
  const desde = typeof req.query.desde === 'string' ? req.query.desde : '';
  const hasta = typeof req.query.hasta === 'string' ? req.query.hasta : '';
  const snap = await asistencias.where('celulaId', '==', celulaId).get();
  const items = snap.docs
    .map((d) => {
      const { creadoEn: _c, actualizadoEn, ...resto } = d.data();
      return { id: d.id, ...resto, fecha: String(resto.fecha ?? ''), actualizadoEn: actualizadoEn?.toDate?.()?.toISOString() ?? null };
    })
    .filter((a) => (!desde || a.fecha >= desde) && (!hasta || a.fecha <= hasta))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  res.json(items);
});

modulos.put('/asistencias/:celulaId/:fecha', async (req, res) => {
  const celulaId = String(req.params.celulaId);
  const f = fecha.parse(req.params.fecha);
  await puedeGestionarHogar(req, celulaId);
  if (!(await db.collection('celulas').doc(celulaId).get()).exists) throw new HttpError(404, 'La iglesia en el hogar no existe');
  const datos = z
    .object({
      presentes: ids, // personas registradas que asistieron
      visitas: numero, // asistentes sin registrar
      notas: texto(1000),
    })
    .parse(req.body);
  const ref = asistencias.doc(idAsistencia(celulaId, f));
  await ref.set({
    ...datos,
    celulaId,
    fecha: f,
    total: datos.presentes.length + Number(datos.visitas),
    actualizadoPor: req.usuario!.email,
    actualizadoEn: FieldValue.serverTimestamp(),
  });
  res.json({ id: ref.id, celulaId, fecha: f, ...datos, total: datos.presentes.length + Number(datos.visitas) });
});

modulos.delete('/asistencias/:celulaId/:fecha', async (req, res) => {
  const celulaId = String(req.params.celulaId);
  await puedeGestionarHogar(req, celulaId);
  await asistencias.doc(idAsistencia(celulaId, fecha.parse(req.params.fecha))).delete();
  res.status(204).end();
});

// ═════════ Tesorería ═════════
async function siguienteRecibo(): Promise<number> {
  const ref = db.collection('contadores').doc('recibos');
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const siguiente = ((snap.data()?.valor as number | undefined) ?? 0) + 1;
    tx.set(ref, { valor: siguiente });
    return siguiente;
  });
}

/** Iglesia en el hogar del usuario, si tiene el permiso "hogar" (registrar sus ingresos y asistencia). */
async function hogarPropio(req: Request): Promise<string> {
  const ctx = await contexto(req);
  if (!ctx.permisos.includes('hogar')) throw new HttpError(403, 'No tienes permiso para ver los ingresos de la tesorería');
  if (!ctx.celulaId) throw new HttpError(403, 'No tienes una iglesia en el hogar asignada');
  return ctx.celulaId;
}

// Orígenes de ingresos adicionales (además de Culto, Online, Iglesia en el hogar y Otro).
const ORIGENES_FIJOS = ['culto', 'online', 'celula', 'otro'];
modulos.use(
  '/origenes-ingreso',
  crearCrud({
    coleccion: 'origenesIngreso',
    leer: TODOS,
    escribir: 'tesoreria',
    borrar: 'tesoreria',
    esquema: z.object({
      nombre: requerido(60),
      descripcion: texto(300),
      activo: z.boolean().optional().default(true),
    }),
  }),
);

// Tipos de ingreso adicionales (además de Diezmo, Ofrenda, Ofrenda especial, Donación y Otro).
const TIPOS_FIJOS = ['diezmo', 'ofrenda', 'ofrenda_especial', 'donacion', 'otro'];
modulos.use(
  '/tipos-ingreso',
  crearCrud({
    coleccion: 'tiposIngreso',
    leer: TODOS,
    escribir: 'tesoreria',
    borrar: 'tesoreria',
    esquema: z.object({
      nombre: requerido(60),
      descripcion: texto(300),
      activo: z.boolean().optional().default(true),
    }),
  }),
);

async function validarTipo(datos: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tipo = String(datos.tipo);
  if (!TIPOS_FIJOS.includes(tipo) && !(await db.collection('tiposIngreso').doc(tipo).get()).exists) {
    throw new HttpError(400, 'El tipo de ingreso no existe');
  }
  // 'Otro' es un campo de escritura: hay que decir cuál es el tipo.
  if (tipo === 'otro' && !String(datos.tipoDetalle ?? '').trim()) throw new HttpError(400, 'Escribe el tipo de ingreso');
  return tipo === 'otro' ? datos : { ...datos, tipoDetalle: '' };
}

async function validarOrigen(origen: string) {
  if (ORIGENES_FIJOS.includes(origen)) return;
  if (!(await db.collection('origenesIngreso').doc(origen).get()).exists) throw new HttpError(400, 'El origen del ingreso no existe');
}

// ───────── Conteo: dos personas confirman el dinero recibido en un servicio ─────────
const idsConteo = z.array(z.string().min(1).max(100)).min(1, 'No hay ingresos por confirmar').max(400, 'Demasiados registros en un solo conteo');
/** Para comparar nombres sin importar mayúsculas, tildes ni espacios de más. */
const nombreSimple = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const centavos = (n: unknown) => Math.round((Number(n) || 0) * 100);

/** Un ingreso con el conteo verificado no se edita ni se elimina (el administrador puede reabrir el conteo). */
function exigirSinVerificar(ingreso?: Record<string, unknown>) {
  if (ingreso?.verificado) throw new HttpError(409, 'El conteo de este ingreso ya está verificado. Pide al administrador que lo reabra.');
}

modulos.post('/ingresos/confirmar-conteo', requiere('tesoreria'), async (req, res) => {
  const datos = z
    .object({
      ids: idsConteo,
      total: z.coerce.number(), // lo que vio en pantalla quien confirma
      contador: z.string().trim().min(1, 'Escribe quién contó').max(120),
      testigo: z.string().trim().min(1, 'Escribe el nombre del testigo').max(120),
    })
    .parse(req.body);
  if (nombreSimple(datos.contador) === nombreSimple(datos.testigo)) throw new HttpError(400, 'El testigo debe ser otra persona');
  const refs = [...new Set(datos.ids)].map((id) => db.collection('ingresos').doc(id));
  await db.runTransaction(async (tx) => {
    const docs = await tx.getAll(...refs);
    const suma = docs.reduce((s, d) => s + centavos(d.data()?.monto), 0);
    // Alguien cambió, anuló o confirmó algo mientras la pantalla estaba abierta.
    if (docs.some((d) => !d.exists || d.data()?.verificado) || suma !== centavos(datos.total)) {
      throw new HttpError(409, 'Los ingresos cambiaron. Revisa el total y vuelve a confirmar.');
    }
    const cambios = {
      contador: datos.contador,
      testigo: datos.testigo,
      verificado: true,
      verificadoPor: req.usuario!.email,
      verificadoEn: new Date().toISOString(),
      actualizadoPor: req.usuario!.email,
      actualizadoEn: FieldValue.serverTimestamp(),
    };
    for (const d of docs) tx.update(d.ref, cambios);
  });
  await auditar(req, 'confirmar-conteo', { coleccion: 'ingresos', descripcion: `Contó: ${datos.contador}. Testigo: ${datos.testigo}`, datos: { ids: datos.ids, total: datos.total } });
  res.json({ confirmados: refs.length });
});

modulos.post('/ingresos/reabrir-conteo', requiereAdmin, async (req, res) => {
  const { ids: lista } = z.object({ ids: idsConteo }).parse(req.body);
  const refs = [...new Set(lista)].map((id) => db.collection('ingresos').doc(id));
  await db.runTransaction(async (tx) => {
    const docs = await tx.getAll(...refs);
    for (const d of docs) {
      if (!d.exists) continue;
      tx.update(d.ref, { verificado: false, verificadoPor: '', verificadoEn: '', actualizadoPor: req.usuario!.email, actualizadoEn: FieldValue.serverTimestamp() });
    }
  });
  await auditar(req, 'reabrir-conteo', { coleccion: 'ingresos', datos: { ids: lista } });
  res.json({ reabiertos: refs.length });
});

// Con permiso "tesoreria" se gestiona todo. Con permiso "hogar" solo se VEN y REGISTRAN
// los ingresos de la propia iglesia en el hogar (no se pueden editar ni borrar).
modulos.use(
  '/ingresos',
  crearCrud({
    coleccion: 'ingresos',
    campoFecha: 'fecha',
    leer: TODOS,
    escribir: TODOS,
    editar: 'tesoreria',
    borrar: 'tesoreria',
    alcance: async (req) => {
      if (await tienePermiso(req, 'tesoreria')) return null;
      const celulaId = await hogarPropio(req);
      return (item) => item.celulaId === celulaId;
    },
    esquema: z.object({
      fecha,
      tipo: z.string().trim().min(1).max(100).optional().default('ofrenda'), // fijo o id de tiposIngreso
      tipoDetalle: texto(100), // con tipo 'otro': lo que se escribe
      origen: z.string().trim().min(1).max(100).optional().default('culto'), // fijo (celula = iglesia en el hogar) o id de origenesIngreso
      origenDetalle: texto(100), // con origen 'otro': lo que escribe quien registra (tesorería)
      celulaId: texto(100),
      eventoId: texto(100),
      personaId: texto(100),
      donante: texto(120),
      metodo: opcion(['efectivo', 'transferencia', 'qr'], 'efectivo'),
      monto,
      contador: texto(120), // quién contó el dinero
      testigo: texto(120), // quién lo acompañó en el conteo
      descripcion: texto(500),
    }),
    antesDeBorrar: exigirSinVerificar,
    preparar: async (datos, req, esNuevo, previo) => {
      exigirSinVerificar(previo);
      datos = await validarTipo(datos);
      if (await tienePermiso(req, 'tesoreria')) {
        await validarOrigen(String(datos.origen));
        // 'Otro' es un campo de escritura: hay que decir cuál es el origen.
        if (datos.origen === 'otro' && !String(datos.origenDetalle ?? '').trim()) throw new HttpError(400, 'Escribe el origen del ingreso');
        if (datos.origen !== 'otro') datos = { ...datos, origenDetalle: '' };
        if (datos.origen !== 'celula') datos = { ...datos, celulaId: '' };
        // Si no se eligió, se usa la iglesia en el hogar de quien registra.
        else if (!datos.celulaId) datos = { ...datos, celulaId: (await contexto(req)).celulaId };
        if (datos.origen === 'celula' && !datos.celulaId) throw new HttpError(400, 'Elige la iglesia en el hogar');
      } else {
        // Sin permiso de tesorería solo se registran ingresos de SU iglesia en el hogar, sin importar lo que envíe.
        datos = { ...datos, origen: 'celula', origenDetalle: '', celulaId: await hogarPropio(req), eventoId: '' };
      }
      return esNuevo ? { ...datos, numeroRecibo: await siguienteRecibo() } : datos;
    },
  }),
);

const categoriaEgreso = opcion(['proveedor', 'nomina', 'servicios', 'mantenimiento', 'ministerios', 'eventos', 'otro'], 'otro');
const metodoPago = opcion(['efectivo', 'transferencia', 'qr'], 'efectivo');

modulos.use(
  '/egresos',
  crearCrud({
    coleccion: 'egresos',
    campoFecha: 'fecha',
    leer: 'tesoreria',
    escribir: 'tesoreria',
    borrar: 'tesoreria',
    esquema: z.object({
      fecha,
      categoria: categoriaEgreso,
      beneficiario: texto(120),
      concepto: requerido(200),
      metodo: metodoPago,
      comprobante: texto(60),
      monto,
      pagoRecurrenteId: texto(100),
      presupuestoId: texto(100), // si el gasto sale de un presupuesto
      proveedorId: texto(100),
    }),
    preparar: async (datos) => {
      if (datos.presupuestoId && !(await db.collection('presupuestos').doc(String(datos.presupuestoId)).get()).exists) {
        throw new HttpError(400, 'El presupuesto no existe');
      }
      if (datos.proveedorId && !(await db.collection('proveedores').doc(String(datos.proveedorId)).get()).exists) {
        throw new HttpError(400, 'El proveedor no existe');
      }
      return datos;
    },
  }),
);

// ───────── Proveedores (tesorería y ventas los usan para compras) ─────────
modulos.use(
  '/proveedores',
  crearCrud({
    coleccion: 'proveedores',
    leer: ['tesoreria', 'ventas'],
    escribir: ['tesoreria', 'ventas'],
    borrar: ['tesoreria', 'ventas'],
    esquema: z.object({
      empresa: requerido(120),
      encargado: texto(120),
      celular: texto(30),
      rubro: texto(150), // a qué se dedica
      email: z.union([z.email('Correo inválido'), z.literal('')]).optional().default(''),
      direccion: texto(200),
      notas: texto(1000),
      activo: z.boolean().optional().default(true),
    }),
  }),
);

// ───────── Pagos recurrentes (alquiler, servicios, sueldos…) con aviso de días restantes ─────────
const FRECUENCIAS = ['semanal', 'quincenal', 'mensual', 'bimestral', 'trimestral', 'semestral', 'anual'] as const;
type Frecuencia = (typeof FRECUENCIAS)[number];
const MESES_POR_FRECUENCIA: Partial<Record<Frecuencia, number>> = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };

/**
 * Siguiente fecha de pago. Si el mes siguiente es más corto se usa su último día,
 * y `diaBase` recuerda el día original (p. ej. 31) para volver a él en los meses largos.
 */
export function siguienteFecha(iso: string, frecuencia: Frecuencia, diaBase?: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  const meses = MESES_POR_FRECUENCIA[frecuencia];
  let r: Date;
  if (!meses) {
    r = new Date(Date.UTC(a, m - 1, d + (frecuencia === 'semanal' ? 7 : 14)));
  } else {
    const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
    r = new Date(Date.UTC(a, m - 1 + meses, Math.min(diaBase ?? d, ultimo)));
  }
  return r.toISOString().slice(0, 10);
}

/** Registra el pago (crea el egreso) y pasa la fecha al siguiente periodo, todo en una transacción. */
modulos.post('/pagos-recurrentes/:id/pagar', async (req, res) => {
  if (!(await tienePermiso(req, 'tesoreria'))) throw new HttpError(403, 'No tienes permiso para esta acción');
  const datos = z
    .object({
      fecha,
      monto: monto.optional(),
      metodo: z.enum(['efectivo', 'transferencia', 'qr']).optional(),
      comprobante: texto(60),
    })
    .parse(req.body);
  const ref = db.collection('pagosRecurrentes').doc(String(req.params.id));
  const egresoRef = db.collection('egresos').doc();
  const resultado = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, 'No encontrado');
    const p = doc.data()!;
    const proximaFecha = siguienteFecha(String(p.proximaFecha), p.frecuencia as Frecuencia, Number(p.diaBase) || undefined);
    tx.set(egresoRef, {
      fecha: datos.fecha,
      categoria: p.categoria ?? 'otro',
      beneficiario: p.beneficiario ?? '',
      concepto: p.concepto,
      metodo: datos.metodo ?? p.metodo ?? 'efectivo',
      comprobante: datos.comprobante,
      monto: datos.monto ?? p.monto,
      pagoRecurrenteId: ref.id,
      creadoPor: req.usuario!.email,
      creadoEn: FieldValue.serverTimestamp(),
      actualizadoEn: FieldValue.serverTimestamp(),
    });
    tx.update(ref, {
      proximaFecha,
      ultimoPago: datos.fecha,
      actualizadoPor: req.usuario!.email,
      actualizadoEn: FieldValue.serverTimestamp(),
    });
    return { egresoId: egresoRef.id, proximaFecha };
  });
  res.status(201).json(resultado);
});

modulos.use(
  '/pagos-recurrentes',
  crearCrud({
    coleccion: 'pagosRecurrentes',
    leer: 'tesoreria',
    escribir: 'tesoreria',
    borrar: 'tesoreria',
    esquema: z.object({
      concepto: requerido(200),
      beneficiario: texto(120),
      categoria: categoriaEgreso,
      metodo: metodoPago,
      monto,
      frecuencia: opcion([...FRECUENCIAS], 'mensual'),
      proximaFecha: fecha,
      diasAviso: z.coerce.number().int().min(0).max(90).optional().default(5),
      activo: z.boolean().optional().default(true),
      notas: texto(500),
    }),
    preparar: (datos) => ({ ...datos, diaBase: Number(String(datos.proximaFecha).slice(8, 10)) }),
  }),
);

modulos.use(
  '/presupuestos',
  crearCrud({
    coleccion: 'presupuestos',
    leer: 'tesoreria',
    escribir: 'tesoreria',
    borrar: 'tesoreria',
    esquema: z.object({
      concepto: texto(120), // nombre de la partida (p. ej. Campamento juvenil)
      anio: z.coerce.number().int().min(2000).max(2100),
      mes: z.coerce.number().int().min(0).max(12).optional().default(0), // 0 = todo el año
      tipo: opcion(['ingreso', 'egreso'], 'egreso'),
      categoria: requerido(60),
      montoPlanificado: monto,
      // fondos = se aparta del dinero que ya tiene la iglesia; planificado = solo una meta (aún no hay dinero apartado)
      fuente: opcion(['planificado', 'fondos'], 'planificado'),
      cerrado: booleano, // al cerrarlo se libera lo que quedaba apartado
      notas: texto(500),
    }),
  }),
);
