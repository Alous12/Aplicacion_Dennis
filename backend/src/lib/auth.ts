import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { HttpError } from './errores';
import { db } from './firebase';
import { contextoDesdeDoc } from './permisos';

export type Rol = 'admin' | 'usuario';

export interface UsuarioToken {
  sub: string; // id del usuario (email en minúsculas)
  email: string;
  nombre: string;
  rol: Rol;
  /** Versión de sesión: al cambiar la contraseña o "cerrar sesión en todos lados" sube y los tokens viejos dejan de servir. */
  v?: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      usuario?: UsuarioToken;
    }
  }
}

export function firmarToken(usuario: UsuarioToken): string {
  return jwt.sign(
    { email: usuario.email, nombre: usuario.nombre, rol: usuario.rol, v: usuario.v ?? 0 },
    config.jwtSecret,
    { subject: usuario.sub, expiresIn: config.jwtExpiracion, algorithm: 'HS256' },
  );
}

/**
 * Exige un JWT válido en el encabezado Authorization: Bearer <token>.
 * Además comprueba en la base que la cuenta siga ACTIVA y que la sesión no haya sido cerrada
 * (cambio de contraseña, desactivación…), así un token robado o viejo deja de funcionar al instante.
 */
export async function requiereAuth(req: Request, _res: Response, next: NextFunction) {
  const encabezado = req.headers.authorization ?? '';
  const [tipo, token] = encabezado.split(' ');
  if (tipo !== 'Bearer' || !token) throw new HttpError(401, 'No autenticado');
  let datos: jwt.JwtPayload;
  try {
    datos = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw new HttpError(401, 'Sesión expirada o inválida');
  }
  const sub = String(datos.sub ?? '');
  const u = sub ? (await db.collection('usuarios').doc(sub).get()).data() : undefined;
  if (!u || u.estado !== 'activo') throw new HttpError(401, 'Tu cuenta ya no está activa');
  if (Number(u.sesionVersion ?? 0) !== Number(datos.v ?? 0)) {
    throw new HttpError(401, 'Tu sesión fue cerrada. Vuelve a ingresar.');
  }
  req.usuario = { sub, email: datos.email, nombre: u.nombre ?? datos.nombre, rol: datos.rol, v: Number(datos.v ?? 0) };
  req.contexto = await contextoDesdeDoc(u); // evita volver a leer el usuario en la misma petición
  next();
}
