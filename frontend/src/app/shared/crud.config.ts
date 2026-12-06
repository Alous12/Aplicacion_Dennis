import type { Opcion, Registro } from '../core/modelos';
import type { Acceso } from '../core/permisos';

export type TipoCampo =
  | 'texto'
  | 'textarea'
  | 'numero'
  | 'moneda'
  | 'fecha'
  | 'hora'
  | 'select'
  | 'booleano'
  | 'email'
  | 'tel'
  | 'relacion';

export interface Campo {
  clave: string;
  etiqueta: string;
  tipo: TipoCampo;
  requerido?: boolean;
  opciones?: Opcion[];
  /** Para tipo 'relacion': colección de la que se eligen los registros. */
  relacion?: string;
  /** Para tipo 'select': además de "opciones", agrega los registros de esta colección (p. ej. orígenes personalizados). */
  opcionesDesde?: string;
  /** Mostrar como columna en la tabla / tarjeta. */
  enTabla?: boolean;
  /** Mostrar como insignia de color (selects). */
  insignia?: boolean;
  /** Permitir filtrar por este campo (selects y relaciones). */
  filtro?: boolean;
  /** Ocupa todo el ancho en el formulario. */
  completo?: boolean;
  defecto?: unknown | (() => unknown);
  ayuda?: string;
  /** Mostrar el campo en el formulario solo si se cumple la condición. */
  visibleSi?: (modelo: Record<string, any>) => boolean;
  /** Cambia el texto que se muestra en la tabla (p. ej. el origen escrito a mano en vez de "Otro"). */
  textoCelda?: (registro: Registro, texto: string) => string;
}

/** Botón de encendido/apagado en cada fila (p. ej. producto visible / oculto). */
export interface Alternar {
  campo: string;
  si: { icono: string; etiqueta: string; aviso: string };
  no: { icono: string; etiqueta: string; aviso: string };
}

export interface AccionExtra {
  icono: string;
  etiqueta: string;
  ruta?: (r: Registro) => unknown[];
  visibleSi?: (r: Registro) => boolean;
}

export type Modulo = 'miembros' | 'eventos' | 'ministerios' | 'recursos' | 'tesoreria' | 'ventas' | 'admin';

export interface ConfigCrud {
  coleccion: string;
  titulo: string;
  singular: string;
  icono: string;
  modulo: Modulo;
  descripcion?: string;
  campos: Campo[];
  /** Campo que se muestra como título de la tarjeta en el teléfono. */
  campoPrincipal: string;
  /** Quién puede crear y borrar: 'todos' o un permiso (debe coincidir con el backend). */
  escribir: Acceso | Acceso[];
  /** Quién puede editar (por defecto, quien puede crear). */
  editar?: Acceso | Acceso[];
  borrar: Acceso | Acceso[];
  /** Habilita el filtro por rango de fechas (?desde=&hasta=). */
  filtroFecha?: boolean;
  /** Campo numérico a totalizar al pie de la tabla. */
  totalizar?: string;
  /** Orden por defecto en el cliente cuando no hay campo de fecha. */
  ordenarPor?: string;
  acciones?: AccionExtra[];
  /** Botón para activar/desactivar un campo booleano directamente desde la tabla (requiere permiso de edición). */
  alternar?: Alternar;
}

export function opciones(pares: Record<string, string>, colores: Record<string, Opcion['color']> = {}): Opcion[] {
  return Object.entries(pares).map(([valor, etiqueta]) => ({ valor, etiqueta, color: colores[valor] }));
}
