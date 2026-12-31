import type { DocumentData } from 'firebase-admin/firestore';
import { nombresCuentas } from './cuentas';
import { CAMPOS, opcion, PERMISO } from './etiquetas';
import { db } from './firebase';

/**
 * Traduce los registros de auditoría a algo que entiende cualquier persona.
 * La copia completa queda en la base de datos (para recuperar algo borrado), pero NO sale del servidor:
 * solo se envían los campos de la lista CAMPOS, ya con nombre y formato. Nunca códigos internos.
 */
export interface Actividad {
  id: string;
  fecha: string | null;
  accion: string;
  usuario: string;
  correo: string;
  donde: string;
  resumen: string;
  detalles: { etiqueta: string; valor: string }[];
}

const LUGARES: Record<string, string> = {
  usuarios: 'Usuarios',
  personas: 'Miembros & Visitantes',
  celulas: 'Iglesias en el hogar',
  asistencias: 'Asistencia',
  eventos: 'Eventos y cultos',
  ministerios: 'Ministerios',
  voluntarios: 'Servidores',
  necesidades: 'Necesidades',
  inventario: 'Inventario',
  movimientosInventario: 'Movimientos de inventario',
  espacios: 'Espacios',
  reservas: 'Reservas de espacios',
  mantenimientos: 'Mantenimiento',
  ingresos: 'Ofrendas y diezmos',
  egresos: 'Pagos',
  pagosRecurrentes: 'Pagos recurrentes',
  presupuestos: 'Presupuesto',
  proveedores: 'Proveedores',
  origenesIngreso: 'Orígenes de ingreso',
  tiposIngreso: 'Tipos de ingreso',
  productos: 'Productos',
  ventas: 'Ventas',
  pedidos: 'Pedidos',
  tareas: 'Tareas',
  categorias: 'Categorías',
};
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const formatoDinero = new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB', minimumFractionDigits: 2 });
const dinero = (v: unknown) => formatoDinero.format(Number(v) || 0);
const fechaCorta = (v: unknown) => /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''))?.slice(1).reverse().join('/') ?? '';
const aFecha = (v: unknown) => (v as { toDate?: () => Date })?.toDate?.();
const momento = (v: unknown) =>
  aFecha(v)?.toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/La_Paz' }) ?? '';
const nombreDe = (d: DocumentData | undefined) => [d?.nombre ?? d?.titulo ?? d?.concepto ?? d?.empresa, d?.apellido].filter(Boolean).join(' ');

type Nombres = Map<string, string>;

/** Busca de una sola vez los nombres de lo relacionado (persona, ministerio, espacio…). */
async function nombresRelacionados(registros: DocumentData[]): Promise<Nombres> {
  const rutas = new Set<string>();
  for (const { datos } of registros) {
    for (const [clave, campo] of Object.entries(CAMPOS)) {
      const v = datos?.[clave];
      if (!campo.de?.length || typeof v !== 'string' || !v || v.includes('/') || opcion(clave, v)) continue;
      for (const col of campo.de) rutas.add(`${col}/${v}`);
    }
  }
  const nombres: Nombres = new Map();
  if (rutas.size) for (const d of await db.getAll(...[...rutas].map((r) => db.doc(r)))) if (d.exists) nombres.set(d.ref.path, nombreDe(d.data()));
  return nombres;
}

function valorVisible(clave: string, v: unknown, nombres: Nombres, cuentas: Nombres): string {
  const campo = CAMPOS[clave];
  if (v === undefined || v === null || v === '') return '';
  const relacionado = campo.de?.map((col) => nombres.get(`${col}/${v}`)).find(Boolean) ?? '';
  switch (campo.formato) {
    case 'fecha':
      return fechaCorta(v);
    case 'momento':
      return momento(v);
    case 'dinero':
      return Number(v) ? dinero(v) : '';
    case 'numero':
      return Number(v) ? Number(v).toLocaleString('es-BO') : '';
    case 'mes':
      return MESES[Number(v) - 1] ?? 'Todo el año';
    case 'siNo':
      return v ? 'Sí' : 'No';
    case 'opcion':
      return opcion(clave, v) ?? (relacionado || (campo.de?.length ? 'Ya no existe' : ''));
    case 'permisos':
      return Array.isArray(v) ? v.map((p) => PERMISO[String(p)]).filter(Boolean).join(', ') : '';
    case 'productos':
      return Array.isArray(v) ? v.map((i) => `${Number(i?.cantidad) || 0} × ${i?.producto ?? 'Producto'} — ${dinero(i?.total)}`).join('\n') : '';
    case 'cuantos':
      return Array.isArray(v) && v.length ? String(v.length) : '';
    case 'cuenta':
      return cuentas.get(String(v)) || String(v);
    default:
      if (campo.de?.length) return relacionado || 'Ya no existe';
      return typeof v === 'object' ? '' : String(v);
  }
}

/** Las descripciones antiguas guardaban las claves internas ("tesoreria, ventas", "Estado: activo"). */
function descripcionVisible(accion: string, texto: string): string {
  if (accion === 'permisos_usuario' || accion === 'crear_usuario') {
    const claves = texto.replace(/^Permisos:\s*/, '').split(',').map((s) => s.trim());
    const visibles = claves.map((k) => PERMISO[k]).filter(Boolean);
    return visibles.length ? `Permisos: ${visibles.join(', ')}` : 'Sin permisos especiales';
  }
  if (accion === 'estado_usuario') {
    return `Estado: ${opcion('estado', texto.replace(/^Estado:\s*/, '')) ?? 'Actualizado'}`;
  }
  return texto;
}

export async function actividadVisible(docs: { id: string; data: () => DocumentData }[]): Promise<Actividad[]> {
  const registros = docs.map((d) => ({ id: d.id, ...d.data() }) as DocumentData);
  const [actuales, nombres] = await Promise.all([nombresCuentas(), nombresRelacionados(registros)]);
  // Las cuentas eliminadas conservan su nombre en la copia guardada.
  const cuentas: Nombres = new Map(
    registros.filter((a) => a.coleccion === 'usuarios' && a.datos?.nombre).map((a) => [String(a.docId), String(a.datos.nombre)]),
  );
  for (const [correo, nombre] of actuales) if (nombre) cuentas.set(correo, nombre);

  return registros.map((a) => {
    const accion = String(a.accion ?? '');
    const datos = (a.datos ?? {}) as DocumentData;
    const correo = String(a.usuario ?? '');
    const esConteo = accion === 'confirmar-conteo' || accion === 'reabrir-conteo';
    const ver = (clave: string) => valorVisible(clave, datos[clave], nombres, cuentas);

    let detalles: Actividad['detalles'];
    if (esConteo) {
      const cuantos = Array.isArray(datos.ids) ? datos.ids.length : 0;
      detalles = [
        { etiqueta: 'Registros incluidos', valor: cuantos ? String(cuantos) : '' },
        { etiqueta: 'Total contado', valor: datos.total === undefined ? '' : dinero(datos.total) },
      ];
    } else {
      detalles = Object.keys(CAMPOS).map((clave) => ({ etiqueta: CAMPOS[clave].etiqueta, valor: ver(clave) }));
    }

    let resumen = descripcionVisible(accion, String(a.descripcion ?? ''));
    if (esConteo) {
      resumen ||= detalles[0].valor ? `${detalles[0].valor} registro(s) de ingreso` : '';
    } else if (a.coleccion === 'usuarios') {
      // El código de una cuenta es su correo: se muestra el nombre de la persona afectada.
      const cuenta = String(datos.nombre || cuentas.get(String(a.docId)) || a.docId || '');
      resumen = [cuenta, resumen].filter(Boolean).join(' — ');
    } else if (!resumen) {
      const propio = [ver('nombre'), ver('apellido')].filter(Boolean).join(' ');
      const claves = ['titulo', 'concepto', 'cliente', 'producto', 'articulo', 'empresa', 'objetivo', 'personaId', 'espacioId', 'tipoDetalle', 'tipo', 'categoria'];
      const principal = propio || claves.map(ver).find(Boolean) || 'Registro sin nombre';
      const monto = ['total', 'monto', 'montoPlanificado'].map(ver).find(Boolean);
      resumen = [principal, monto, ver('fecha')].filter(Boolean).join(' · ');
    }

    return {
      id: a.id,
      fecha: aFecha(a.fecha)?.toISOString() ?? null,
      accion,
      usuario: cuentas.get(correo) || correo || 'Sistema',
      correo,
      donde: LUGARES[String(a.coleccion)] ?? (accion === 'cuenta_bloqueada' ? 'Ingreso a la app' : 'Otro'),
      resumen,
      detalles: detalles.filter((d) => d.valor),
    };
  });
}
