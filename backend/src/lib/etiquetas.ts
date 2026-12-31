/** Nombres que entiende cualquier persona para los campos y opciones guardados en la base de datos. */

export const PERMISO: Record<string, string> = {
  miembros: 'Personas e iglesias en el hogar',
  hogar: 'Su iglesia en el hogar',
  eventos: 'Eventos y cultos',
  ministerios: 'Ministerios',
  recursos: 'Recursos',
  tesoreria: 'Tesorería',
  ventas: 'Ventas y productos',
  cuadre: 'Cuadre de caja',
  usuarios: 'Usuarios',
  tareas: 'Gestión de iglesia (tareas)',
};

const METODO = { efectivo: 'Efectivo', transferencia: 'Transferencia', qr: 'QR' };

/** Texto de cada opción guardada ("en_proceso" → "En proceso"). */
const OPCIONES: Record<string, Record<string, string>> = {
  tipo: {
    miembro: 'Miembro', visitante: 'Visitante', culto: 'Culto', evento: 'Evento', reunion: 'Reunión', conferencia: 'Conferencia',
    diezmo: 'Diezmo', ofrenda: 'Ofrenda', ofrenda_especial: 'Ofrenda especial', donacion: 'Donación', otro: 'Otro',
    preventivo: 'Preventivo', correctivo: 'Correctivo', ingreso: 'Ingreso', egreso: 'Egreso', entrega: 'Entrega', ajuste: 'Ajuste',
    tarea: 'Tarea', reporte: 'Reporte',
  },
  origen: { culto: 'Culto', online: 'Online', celula: 'Iglesia en el hogar', otro: 'Otro' },
  etapa: {
    registro: 'Registrado', bautismo_discipulado: 'Bautismo / Discipulado', integracion_celula: 'Integración a iglesia en el hogar',
    seguimiento_visitante: 'Seguimiento de visitante', invitacion_actividades: 'Invitación a actividades',
  },
  estado: {
    planificado: 'Planificado', publicado: 'Publicado', realizado: 'Realizado', evaluado: 'Evaluado', cancelado: 'Cancelado',
    solicitud: 'Solicitud recibida', revision: 'Revisión de perfil', asignado: 'Seleccionado / asignado', capacitacion: 'En capacitación',
    activo: 'Activo', inactivo: 'Inactivo', rechazado: 'No seleccionado', pendiente: 'Pendiente', resuelta: 'Resuelta',
    bueno: 'Bueno', regular: 'Regular', danado: 'Dañado', en_proceso: 'En proceso', completado: 'Completado',
    listo: 'Listo', entregado: 'Entregado', por_hacer: 'Por hacer', en_progreso: 'En progreso', concluido: 'Concluido',
  },
  categoria: {
    insumo: 'Insumo', equipo: 'Equipo', mobiliario: 'Mobiliario', instrumento: 'Instrumento', otro: 'Otro', proveedor: 'Proveedores',
    nomina: 'Nómina', servicios: 'Servicios básicos', mantenimiento: 'Mantenimiento', ministerios: 'Ministerios', eventos: 'Eventos',
    ventas: 'Ventas', diezmo: 'Diezmo', ofrenda: 'Ofrenda', ofrenda_especial: 'Ofrenda especial', donacion: 'Donación',
  },
  metodo: METODO,
  metodoPago: METODO,
  prioridad: { baja: 'Baja', media: 'Media', alta: 'Alta' },
  frecuencia: {
    semanal: 'Cada semana', quincenal: 'Cada 2 semanas', mensual: 'Cada mes', bimestral: 'Cada 2 meses',
    trimestral: 'Cada 3 meses', semestral: 'Cada 6 meses', anual: 'Cada año',
  },
  fuente: { planificado: 'Solo presupuesto', fondos: 'De los fondos actuales' },
  dia: { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado', domingo: 'Domingo' },
};

export const opcion = (campo: string, valor: unknown): string | undefined => {
  const lista = OPCIONES[campo];
  return lista && Object.hasOwn(lista, String(valor)) ? lista[String(valor)] : undefined;
};

type Formato = 'texto' | 'fecha' | 'momento' | 'dinero' | 'numero' | 'mes' | 'siNo' | 'opcion' | 'permisos' | 'productos' | 'cuantos' | 'cuenta';
interface Campo {
  etiqueta: string;
  formato: Formato;
  /** Colecciones donde buscar el nombre cuando lo guardado es un código interno. */
  de?: string[];
}
const c = (etiqueta: string, formato: Formato = 'texto', ...de: string[]): Campo => ({ etiqueta, formato, de });

/**
 * Campos que se pueden mostrar, en el orden en que aparecen.
 * Es una lista CERRADA a propósito: lo que no está aquí nunca sale del servidor en el registro de actividad.
 */
export const CAMPOS: Record<string, Campo> = {
  numeroRecibo: c('N.º de recibo', 'numero'),
  nombre: c('Nombre'),
  apellido: c('Apellido'),
  titulo: c('Título'),
  concepto: c('Concepto'),
  empresa: c('Empresa'),
  encargado: c('Encargado'),
  cliente: c('Cliente'),
  producto: c('Producto'),
  articulo: c('Artículo'),
  objetivo: c('Equipo o lugar'),
  personaId: c('Persona', 'texto', 'personas'),
  ministerioId: c('Ministerio', 'texto', 'ministerios'),
  espacioId: c('Espacio', 'texto', 'espacios'),
  tipo: c('Tipo', 'opcion', 'tiposIngreso'),
  tipoDetalle: c('Tipo escrito'),
  origen: c('Origen', 'opcion', 'origenesIngreso'),
  origenDetalle: c('Origen escrito'),
  celulaId: c('Iglesia en el hogar', 'texto', 'celulas'),
  eventoId: c('Evento', 'texto', 'eventos'),
  categoriaId: c('Categoría', 'texto', 'categorias'),
  categoria: c('Categoría', 'opcion', 'tiposIngreso'),
  etapa: c('Etapa', 'opcion'),
  estado: c('Estado', 'opcion'),
  prioridad: c('Prioridad', 'opcion'),
  permisos: c('Permisos', 'permisos'),
  fecha: c('Fecha', 'fecha'),
  fechaEntrega: c('Fecha de entrega', 'fecha'),
  fechaLimite: c('Fecha límite', 'fecha'),
  proximaFecha: c('Próximo pago', 'fecha'),
  ultimoPago: c('Último pago', 'fecha'),
  dia: c('Día', 'opcion'),
  hora: c('Hora'),
  horaInicio: c('Desde'),
  horaFin: c('Hasta'),
  anio: c('Año'),
  mes: c('Mes', 'mes'),
  frecuencia: c('Frecuencia', 'opcion'),
  items: c('Productos', 'productos'),
  cantidad: c('Cantidad', 'numero'),
  unidad: c('Unidad'),
  capacidad: c('Capacidad', 'numero'),
  cupo: c('Cupo', 'numero'),
  inscritos: c('Personas inscritas', 'cuantos'),
  asistentes: c('Personas que asistieron', 'cuantos'),
  precio: c('Precio', 'dinero'),
  precioUnitario: c('Precio por unidad', 'dinero'),
  costo: c('Costo', 'dinero'),
  monto: c('Monto', 'dinero'),
  montoPlanificado: c('Monto planificado', 'dinero'),
  total: c('Total', 'dinero'),
  fuente: c('De dónde sale el dinero', 'opcion'),
  metodo: c('Método de pago', 'opcion'),
  metodoPago: c('Método de pago', 'opcion'),
  pagado: c('Pagado', 'siNo'),
  comprobante: c('N.º de comprobante'),
  referencia: c('Referencia'),
  donante: c('Donante'),
  comprador: c('Comprador'),
  beneficiario: c('Beneficiario'),
  proveedorId: c('Proveedor', 'texto', 'proveedores'),
  presupuestoId: c('Presupuesto', 'texto', 'presupuestos'),
  contador: c('Contó'),
  testigo: c('Testigo'),
  entrega: c('Entregó'),
  recibe: c('Recibió'),
  responsable: c('Responsable'),
  asignadoNombre: c('Asignado a'),
  lider: c('Líder'),
  anfitrion: c('Anfitrión'),
  funcion: c('Función'),
  telefono: c('Teléfono'),
  celular: c('Celular'),
  email: c('Correo'),
  direccion: c('Dirección'),
  lugar: c('Lugar'),
  ubicacion: c('Ubicación'),
  rubro: c('Rubro'),
  actividadEconomica: c('Ocupación'),
  fechaNacimiento: c('Fecha de nacimiento', 'fecha'),
  bautizado: c('Bautizado', 'siNo'),
  motivo: c('Motivo'),
  descripcion: c('Descripción'),
  notas: c('Notas'),
  creadoPor: c('Registrado por', 'cuenta'),
  creadoEn: c('Registrado el', 'momento'),
};

/** Campos que solo se usan en formularios (para nombrarlos en los mensajes de error). */
const SOLO_FORMULARIO: Record<string, string> = {
  password: 'Contraseña',
  actual: 'Contraseña actual',
  nueva: 'Contraseña nueva',
  productoId: 'Producto',
  articuloId: 'Artículo',
  entregaId: 'Quién entrega',
  recibeId: 'Quién recibe',
  asignadoA: 'Asignado a',
  cantidadReal: 'Cantidad real',
  stockMinimo: 'Aviso de poca cantidad',
  stockInicial: 'Registro inicial',
  diasAviso: 'Días de aviso',
  voluntariosRequeridos: 'Personas que se necesitan',
  asistenciaExtra: 'Asistentes sin registrar',
  visitas: 'Visitas',
};

/** Nombre visible de un campo, o '' si no tiene (nunca el nombre interno). */
export function nombreCampo(ruta: PropertyKey[]): string {
  for (const parte of [...ruta].reverse()) {
    const k = String(parte);
    if (Object.hasOwn(CAMPOS, k)) return CAMPOS[k].etiqueta;
    if (Object.hasOwn(SOLO_FORMULARIO, k)) return SOLO_FORMULARIO[k];
  }
  return '';
}
