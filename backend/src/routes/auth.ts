import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { auditar } from '../lib/auditoria';
import { firmarToken, requiereAuth, type Rol } from '../lib/auth';
import { HttpError } from '../lib/errores';
import { db, firebaseAuth } from '../lib/firebase';
import { contextoDe } from '../lib/permisos';

export const auth = Router();
// Hash de una contraseña cualquiera, para comparar cuando el correo no existe.
const HASH_FALSO = bcrypt.hashSync('contraseña-que-no-existe', 10);
const usuarios = db.collection('usuarios');

/** El id del documento del usuario es su email en minúsculas (garantiza unicidad). */
const idDe = (email: string) => email.trim().toLowerCase();

interface UsuarioDoc {
  email: string;
  nombre: string;
  rol: Rol;
  estado: 'pendiente' | 'activo' | 'inactivo';
  passwordHash?: string;
  proveedores?: string[];
  celulaId?: string;
  categoriaId?: string;
  sesionVersion?: number;
  intentosFallidos?: number;
  bloqueadoHasta?: number; // milisegundos (Date.now())
}

/** Protección contra adivinar contraseñas: tras 5 intentos fallidos la cuenta se bloquea 15 minutos. */
const MAX_INTENTOS = 5;
const MINUTOS_BLOQUEO = 15;

/**
 * Datos del usuario para el frontend: iglesia en el hogar, categoría y permisos.
 * No van en el JWT: el backend los lee de la base en cada petición, así los cambios del admin aplican al instante.
 */
async function perfil(id: string, u: UsuarioDoc) {
  const ctx = await contextoDe(id);
  return {
    sub: id,
    email: u.email,
    nombre: u.nombre,
    rol: ctx.rol,
    celulaId: ctx.celulaId,
    categoriaId: ctx.categoriaId,
    categoria: ctx.categoria,
    permisos: ctx.permisos,
  };
}

async function respuestaSesion(id: string, u: UsuarioDoc) {
  if (u.estado === 'pendiente') {
    throw new HttpError(403, 'Tu cuenta está pendiente de aprobación por un administrador.');
  }
  if (u.estado !== 'activo') throw new HttpError(403, 'Tu cuenta está desactivada.');
  const token = firmarToken({ sub: id, email: u.email, nombre: u.nombre, rol: u.rol, v: u.sesionVersion ?? 0 });
  return { token, usuario: await perfil(id, u) };
}

// ───────── Login con email + contraseña ─────────
auth.post('/login', async (req, res) => {
  const { email, password } = z.object({ email: z.email(), password: z.string().min(1) }).parse(req.body);
  const id = idDe(email);
  const doc = await usuarios.doc(id).get();
  const u = doc.data() as UsuarioDoc | undefined;
  if (!u) {
    await bcrypt.compare(password, HASH_FALSO); // mismo tiempo de respuesta exista o no la cuenta
    throw new HttpError(401, 'Correo o contraseña incorrectos');
  }
  const restante = (u.bloqueadoHasta ?? 0) - Date.now();
  if (restante > 0) {
    throw new HttpError(429, `Demasiados intentos fallidos. Intenta de nuevo en ${Math.ceil(restante / 60_000)} minuto(s).`);
  }
  if (!u.passwordHash) {
    throw new HttpError(401, 'Esta cuenta no tiene contraseña. Ingresa con Google.');
  }
  if (!(await bcrypt.compare(password, u.passwordHash))) {
    const intentos = (u.intentosFallidos ?? 0) + 1;
    if (intentos >= MAX_INTENTOS) {
      await usuarios.doc(id).update({ intentosFallidos: 0, bloqueadoHasta: Date.now() + MINUTOS_BLOQUEO * 60_000 });
      await auditar(req, 'cuenta_bloqueada', { usuario: id, descripcion: `${MAX_INTENTOS} contraseñas incorrectas seguidas` });
      throw new HttpError(429, `Demasiados intentos fallidos. Tu cuenta quedó bloqueada ${MINUTOS_BLOQUEO} minutos.`);
    }
    await usuarios.doc(id).update({ intentosFallidos: intentos });
    throw new HttpError(401, 'Correo o contraseña incorrectos');
  }
  const sesion = await respuestaSesion(id, u);
  await usuarios.doc(id).update({ ultimoAcceso: FieldValue.serverTimestamp(), intentosFallidos: 0, bloqueadoHasta: 0 });
  res.json(sesion);
});

// ───────── Registro (siempre rol "usuario", queda pendiente de aprobación) ─────────
auth.post('/registro', async (req, res) => {
  const { nombre, email, password } = z
    .object({
      nombre: z.string().trim().min(2, 'Nombre muy corto').max(80),
      email: z.email('Correo inválido'),
      password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(100),
    })
    .parse(req.body);
  const id = idDe(email);
  const ref = usuarios.doc(id);
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    // create() falla si el documento ya existe → evita duplicados.
    await ref.create({
      email: id,
      nombre,
      rol: 'usuario',
      estado: 'pendiente',
      passwordHash,
      proveedores: ['password'],
      creadoEn: FieldValue.serverTimestamp(),
    });
  } catch {
    throw new HttpError(409, 'Ya existe una cuenta con ese correo');
  }
  res.status(201).json({ mensaje: 'Cuenta creada. Un administrador debe aprobarla antes de que puedas ingresar.' });
});

// ───────── Login con Google ─────────
// El frontend obtiene un ID token de Firebase Auth (popup de Google) y lo envía aquí.
// Se verifica con Firebase Admin y se emite el JWT propio de la aplicación.
auth.post('/google', async (req, res) => {
  const { idToken } = z.object({ idToken: z.string().min(10) }).parse(req.body);
  let decod;
  try {
    decod = await firebaseAuth.verifyIdToken(idToken);
  } catch {
    throw new HttpError(401, 'No se pudo ingresar con Google. Inténtalo de nuevo.');
  }
  if (!decod.email || !decod.email_verified) throw new HttpError(401, 'El correo de Google no está verificado');

  const id = idDe(decod.email);
  const ref = usuarios.doc(id);
  const doc = await ref.get();
  let u = doc.data() as UsuarioDoc | undefined;
  if (!u) {
    u = {
      email: id,
      nombre: decod.name ?? id,
      rol: 'usuario',
      estado: 'pendiente',
      proveedores: ['google'],
    };
    await ref.set({ ...u, creadoEn: FieldValue.serverTimestamp() });
  } else if (!u.proveedores?.includes('google')) {
    await ref.update({ proveedores: FieldValue.arrayUnion('google') });
  }
  const sesion = await respuestaSesion(id, u);
  await ref.update({ ultimoAcceso: FieldValue.serverTimestamp() });
  res.json(sesion);
});

// ───────── Usuario actual (datos frescos de la base: rol, categoría, permisos e iglesia en el hogar) ─────────
auth.get('/yo', requiereAuth, async (req, res) => {
  const u = (await usuarios.doc(req.usuario!.sub).get()).data() as UsuarioDoc | undefined;
  if (!u || u.estado !== 'activo') throw new HttpError(401, 'Tu cuenta ya no está activa');
  res.json(await perfil(req.usuario!.sub, u));
});

// ───────── Cambiar contraseña propia ─────────
auth.post('/cambiar-password', requiereAuth, async (req, res) => {
  const { actual, nueva } = z
    .object({ actual: z.string().optional().default(''), nueva: z.string().min(8, 'Mínimo 8 caracteres').max(100) })
    .parse(req.body);
  const ref = usuarios.doc(req.usuario!.sub);
  const u = (await ref.get()).data() as UsuarioDoc | undefined;
  if (!u) throw new HttpError(404, 'Usuario no encontrado');
  if (u.passwordHash && !(await bcrypt.compare(actual, u.passwordHash))) {
    throw new HttpError(400, 'La contraseña actual no es correcta');
  }
  // Sube la versión de sesión: se cierran las sesiones abiertas en otros dispositivos.
  const v = (u.sesionVersion ?? 0) + 1;
  await ref.update({
    passwordHash: await bcrypt.hash(nueva, 10),
    proveedores: FieldValue.arrayUnion('password'),
    sesionVersion: v,
  });
  await auditar(req, 'cambiar_password', { coleccion: 'usuarios', docId: ref.id });
  // Este dispositivo recibe un token nuevo para no tener que volver a ingresar.
  const token = firmarToken({ sub: ref.id, email: u.email, nombre: u.nombre, rol: u.rol, v });
  res.json({ mensaje: 'Contraseña actualizada. Se cerró la sesión en tus otros dispositivos.', token });
});

// ───────── Cerrar sesión en todos los dispositivos (por si perdió el celular o usó una computadora ajena) ─────────
auth.post('/cerrar-sesiones', requiereAuth, async (req, res) => {
  await usuarios.doc(req.usuario!.sub).update({ sesionVersion: FieldValue.increment(1) });
  await auditar(req, 'cerrar_sesiones', { coleccion: 'usuarios', docId: req.usuario!.sub });
  res.json({ mensaje: 'Se cerró la sesión en todos los dispositivos' });
});
