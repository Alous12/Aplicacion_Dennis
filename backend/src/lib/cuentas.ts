import { db } from './firebase';

let cache: { nombres: Map<string, string>; vence: number } | null = null;

/** Al crear, renombrar o eliminar una cuenta. */
export function olvidarNombres() {
  cache = null;
}

/** Nombre de cada cuenta por su correo (se guarda un minuto para no leerlas en cada petición). */
export async function nombresCuentas(): Promise<Map<string, string>> {
  if (cache && cache.vence > Date.now()) return cache.nombres;
  const snap = await db.collection('usuarios').select('nombre').get();
  const nombres = new Map(snap.docs.map((d) => [d.id, String(d.data().nombre ?? '')]));
  cache = { nombres, vence: Date.now() + 60_000 };
  return nombres;
}

/** Añade el nombre de quien registró cada elemento, para no mostrar su correo. */
export async function conAutores<T extends object>(lista: T[]): Promise<(T & { creadoPorNombre: string })[]> {
  const nombres = lista.length ? await nombresCuentas() : new Map<string, string>();
  return lista.map((it) => {
    const { creadoPor, creadoPorNombre } = it as { creadoPor?: unknown; creadoPorNombre?: unknown };
    const correo = String(creadoPor ?? '');
    return { ...it, creadoPorNombre: String(creadoPorNombre || nombres.get(correo) || correo) };
  });
}

export const conAutor = async <T extends object>(it: T) => (await conAutores([it]))[0];
