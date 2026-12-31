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
  /** Nombre corto para el encabezado de la columna (por defecto, "etiqueta"). */
  etiquetaTabla?: string;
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
  /** Resalta la celda con una insignia de color cuando devuelve un color (p. ej. stock bajo en rojo). */
  colorCelda?: (registro: Registro) => Opcion['color'] | undefined;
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
  /** Sin "ruta": botón con texto que avisa a la página que lo contiene (salida "accionar"). */
  clave?: string;
  /** Quién ve la acción (por defecto, todos). */
  acceso?: Acceso | Acceso[];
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
  /** Muestra los registros en tarjetas desplegables (cada una con su tabla) en vez de una sola tabla. */
  tarjetas?: {
    grupo: (r: Registro, relaciones: Partial<Record<string, Registro[]>>) => { clave: string; titulo: string };
    detalle: (lista: Registro[]) => string;
    /** Recibe todos los registros cargados de la tarjeta, aunque un filtro oculte algunos. */
    estado?: (lista: Registro[]) => { texto: string; color?: Opcion['color'] };
  };
  /** Registros que ya no se pueden editar ni borrar: se muestra un candado con el motivo. */
  bloqueado?: { si: (r: Registro) => boolean; motivo: string };
  /** Botón para activar/desactivar un campo booleano directamente desde la tabla (requiere permiso de edición). */
  alternar?: Alternar;
}

export function opciones(pares: Record<string, string>, colores: Record<string, Opcion['color']> = {}): Opcion[] {
  return Object.entries(pares).map(([valor, etiqueta]) => ({ valor, etiqueta, color: colores[valor] }));
}
