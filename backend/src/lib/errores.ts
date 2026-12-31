import type { NextFunction, Request, Response } from 'express';
import { z, ZodError } from 'zod';
import { nombreCampo } from './etiquetas';

/** Mensajes para los controles que no tienen uno propio (los de la librería son técnicos). */
z.config({
  customError: (p) => {
    switch (p.code) {
      case 'too_small':
        return p.origin === 'string' ? 'Es muy corto' : p.origin === 'array' ? 'Faltan datos' : `Debe ser ${p.inclusive ? 'como mínimo' : 'mayor a'} ${p.minimum}`;
      case 'too_big':
        return p.origin === 'string' ? `Es muy largo (máximo ${p.maximum} letras)` : p.origin === 'array' ? 'Son demasiados datos' : `Debe ser como máximo ${p.maximum}`;
      case 'invalid_value':
        return 'Elige una de las opciones';
      default:
        return p.input === undefined || p.input === null || p.input === '' ? 'Falta completarlo' : 'No es válido';
    }
  },
});

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function manejadorErrores(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ mensaje: err.message });
    return;
  }
  if (err instanceof ZodError) {
    const partes = err.issues.map((i) => {
      const campo = nombreCampo(i.path);
      return campo ? `${campo}: ${i.message}` : i.message;
    });
    res.status(400).json({ mensaje: `Revisa los datos. ${[...new Set(partes)].slice(0, 5).join('. ')}` });
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.too.large') {
    res.status(413).json({ mensaje: 'El archivo es demasiado grande' });
    return;
  }
  // El cuerpo de la petición llegó mal formado.
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ mensaje: 'No se pudieron leer los datos enviados' });
    return;
  }
  console.error(err);
  res.status(500).json({ mensaje: 'Algo salió mal de nuestro lado. Inténtalo de nuevo en un momento.' });
}
