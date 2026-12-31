import type { Request } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from './firebase';

/**
 * Registro de actividad sensible (quién hizo qué y cuándo): cambios de permisos, cuentas,
 * eliminaciones e intentos de ingreso bloqueados. Lo consulta solo el administrador.
 * Los registros eliminados guardan una copia de los datos para poder recuperarlos; esa copia
 * no sale del servidor (lo que ve el administrador lo arma lib/actividad.ts).
 */
export async function auditar(
  req: Request | null,
  accion: string,
  detalle: { coleccion?: string; docId?: string; descripcion?: string; datos?: Record<string, unknown>; usuario?: string } = {},
) {
  try {
    await db.collection('auditoria').add({
      accion,
      usuario: detalle.usuario ?? req?.usuario?.email ?? '',
      coleccion: detalle.coleccion ?? '',
      docId: detalle.docId ?? '',
      descripcion: (detalle.descripcion ?? '').slice(0, 500),
      datos: detalle.datos ? limpiar(detalle.datos) : null,
      ip: req ? ipDe(req) : '',
      fecha: FieldValue.serverTimestamp(),
    });
  } catch (e) {
    // La auditoría nunca debe romper la operación principal.
    console.error('No se pudo registrar la auditoría', e);
  }
}

export function ipDe(req: Request): string {
  const reenviada = req.headers['x-nf-client-connection-ip'] ?? req.headers['x-forwarded-for'];
  const ip = Array.isArray(reenviada) ? reenviada[0] : (reenviada ?? req.ip ?? '');
  return String(ip).split(',')[0].trim().slice(0, 60);
}

/** Copia sin campos sensibles ni enormes (contraseñas, imágenes). */
function limpiar(datos: Record<string, unknown>): Record<string, unknown> {
  const fuera = new Set(['passwordHash', 'logo', 'qr', 'imagen']);
  return Object.fromEntries(
    Object.entries(datos).filter(([k, v]) => !fuera.has(k) && !(typeof v === 'string' && v.length > 2000)),
  );
}
