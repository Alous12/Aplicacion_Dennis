import type { Opcion, Registro } from './core/modelos';
import type { Acceso } from './core/permisos';
import { deISO, hoy, legible, moneda } from './core/utilidades';
import { opciones, type Campo, type ConfigCrud } from './shared/crud.config';

/** Permisos: deben coincidir con backend/src/routes/modulos.ts ('todos' o el permiso de la categoría). */
const TODOS: Acceso = 'todos';

// ───────── Catálogos ─────────
export const TIPO_PERSONA = opciones({ miembro: 'Miembro', visitante: 'Visitante' }, { miembro: 'azul', visitante: 'ambar' });

/** Etapas del flujo de Miembros & Visitantes (según el diagrama). */
export const ETAPAS_PERSONA = opciones(
  {
    registro: 'Registrado',
    bautismo_discipulado: 'Bautismo / Discipulado',
    integracion_celula: 'Integración a iglesia en el hogar',
    seguimiento_visitante: 'Seguimiento de visitante',
    invitacion_actividades: 'Invitación a actividades',
  },
  {
    registro: 'gris',
    bautismo_discipulado: 'azul',
    integracion_celula: 'verde',
    seguimiento_visitante: 'ambar',
    invitacion_actividades: 'morado',
  },
);

export const DIAS = opciones({
  '': '—',
  lunes: 'Lunes',
  martes: 'Martes',
  miercoles: 'Miércoles',
  jueves: 'Jueves',
  viernes: 'Viernes',
  sabado: 'Sábado',
  domingo: 'Domingo',
});

export const TIPO_EVENTO = opciones(
  { culto: 'Culto', evento: 'Evento', reunion: 'Reunión', conferencia: 'Conferencia', otro: 'Otro' },
  { culto: 'azul', evento: 'verde', reunion: 'gris', conferencia: 'morado', otro: 'gris' },
);

export const ESTADO_EVENTO = opciones(
  { planificado: 'Planificado', publicado: 'Publicado', realizado: 'Realizado', evaluado: 'Evaluado', cancelado: 'Cancelado' },
  { planificado: 'gris', publicado: 'azul', realizado: 'verde', evaluado: 'morado', cancelado: 'rojo' },
);

/** Estado de las personas que sirven (Servidores) al asignarlas a un evento. */
export const ESTADO_VOLUNTARIO = opciones(
  {
    solicitud: 'Solicitud recibida',
    revision: 'Revisión de perfil',
    asignado: 'Seleccionado / asignado',
    capacitacion: 'En capacitación',
    activo: 'Activo',
    rechazado: 'No seleccionado',
    inactivo: 'Inactivo',
  },
  { solicitud: 'gris', revision: 'ambar', asignado: 'azul', capacitacion: 'morado', activo: 'verde', rechazado: 'rojo', inactivo: 'gris' },
);

export const TIPO_INGRESO = opciones(
  { diezmo: 'Diezmo', ofrenda: 'Ofrenda', ofrenda_especial: 'Ofrenda especial', donacion: 'Donación', otro: 'Otro (escribir)' },
  { diezmo: 'azul', ofrenda: 'verde', ofrenda_especial: 'morado', donacion: 'ambar', otro: 'gris' },
);
export const ORIGEN_INGRESO = opciones({ culto: 'Culto', online: 'Online', celula: 'Iglesia en el hogar', otro: 'Otro (escribir)' });

/** Texto del tipo de un ingreso: con "Otro" se muestra lo que se escribió; con uno personalizado, su nombre. */
export function textoTipo(r: Registro, personalizados: Registro[] = []): string {
  const t = String(r['tipo'] ?? '');
  if (t === 'otro') return String(r['tipoDetalle'] || 'Otro');
  return TIPO_INGRESO.find((x) => x.valor === t)?.etiqueta ?? String(personalizados.find((p) => p.id === t)?.['nombre'] ?? legible(t));
}

/** Campos "Tipo" + "Escribe el tipo" de los ingresos (lista editable en la pestaña "Tipos"). */
const CAMPOS_TIPO_INGRESO: Campo[] = [
  {
    clave: 'tipo',
    etiqueta: 'Tipo',
    tipo: 'select',
    opciones: TIPO_INGRESO,
    opcionesDesde: 'tipos-ingreso',
    enTabla: true,
    insignia: true,
    filtro: true,
    textoCelda: (r, t) => (r['tipo'] === 'otro' && r['tipoDetalle'] ? String(r['tipoDetalle']) : t),
  },
  {
    clave: 'tipoDetalle',
    etiqueta: 'Escribe el tipo',
    tipo: 'texto',
    requerido: true,
    visibleSi: (m) => m['tipo'] === 'otro',
    ayuda: 'Ej.: Primicias, Pro templo, Ofrenda misionera',
  },
];

/** Texto del origen de un ingreso: con "Otro" se muestra lo que se escribió; con uno personalizado, su nombre. */
export function textoOrigen(r: Registro, personalizados: Registro[] = []): string {
  const o = String(r['origen'] ?? '');
  if (o === 'otro') return String(r['origenDetalle'] || 'Otro');
  return ORIGEN_INGRESO.find((x) => x.valor === o)?.etiqueta ?? String(personalizados.find((p) => p.id === o)?.['nombre'] ?? legible(o));
}
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/**
 * Tarjeta a la que pertenece un ingreso: la de su fecha y origen ("Dom 20/12 · Servicio dominical").
 * Con origen "Culto" y un culto elegido, cada culto tiene su propia tarjeta.
 */
export function grupoIngreso(r: Registro, origenes: Registro[] = [], eventos: Registro[] = []): { clave: string; titulo: string } {
  const origen = String(r['origen'] || 'culto');
  const evento = origen === 'culto' ? String(r['eventoId'] ?? '') : '';
  const nombre = eventos.find((e) => e.id === evento)?.['titulo'] || textoOrigen({ ...r, origen }, origenes);
  const f = deISO(String(r['fecha']));
  const p = (n: number) => String(n).padStart(2, '0');
  const anio = f.getFullYear() === new Date().getFullYear() ? '' : `/${f.getFullYear()}`;
  return {
    clave: [r['fecha'], origen, evento || (origen === 'otro' ? nombre : '')].join('|'),
    titulo: `${DIAS_CORTOS[f.getDay()]} ${p(f.getDate())}/${p(f.getMonth() + 1)}${anio} · ${nombre}`,
  };
}

/** "4 registros · Efectivo Bs 74,00 · QR Bs 50,00" */
export function resumenIngresos(lista: Registro[]): string {
  const m = new Map<string, number>();
  for (const r of lista) m.set(String(r['metodo'] ?? ''), (m.get(String(r['metodo'] ?? '')) ?? 0) + (Number(r['monto']) || 0));
  return [
    `${lista.length} ${lista.length === 1 ? 'registro' : 'registros'}`,
    ...[...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${METODO_PAGO.find((o) => o.valor === k)?.etiqueta ?? 'Sin especificar'} ${moneda(v)}`),
  ].join(' · ');
}

/** Estado del conteo de una tarjeta. */
export const estadoConteo = (lista: Registro[]): { texto: string; color: Opcion['color'] } =>
  lista.every((r) => r['verificado']) ? { texto: 'Verificado', color: 'verde' } : { texto: 'Pendiente de verificar', color: 'ambar' };

export const METODO_PAGO = opciones({ efectivo: 'Efectivo', transferencia: 'Transferencia', qr: 'QR' });
export const CATEGORIA_EGRESO = opciones(
  {
    proveedor: 'Proveedores',
    nomina: 'Nómina',
    servicios: 'Servicios básicos',
    mantenimiento: 'Mantenimiento',
    ministerios: 'Ministerios',
    eventos: 'Eventos',
    otro: 'Otros gastos',
  },
  { proveedor: 'azul', nomina: 'morado', servicios: 'ambar', mantenimiento: 'gris', ministerios: 'verde', eventos: 'verde', otro: 'gris' },
);

// ═════════ Miembros & Visitantes ═════════
export const PERSONAS: ConfigCrud = {
  coleccion: 'personas',
  titulo: 'Miembros & Visitantes',
  singular: 'Persona',
  icono: 'groups',
  modulo: 'miembros',
  descripcion: 'Registro de personas y seguimiento: bautismo/discipulado, integración a iglesias en el hogar y visitantes.',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: TODOS,
  borrar: 'miembros',
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'apellido', etiqueta: 'Apellido', tipo: 'texto', enTabla: true },
    {
      clave: 'categoriaId',
      etiqueta: 'Categoría',
      tipo: 'relacion',
      relacion: 'categorias',
      enTabla: true,
      filtro: true,
      ayuda: 'Cargo en la iglesia (Pastor, Diácono, Líder…). La lista se edita en la pestaña "Categorías".',
    },
    { clave: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: TIPO_PERSONA, enTabla: true, insignia: true, filtro: true, defecto: 'visitante' },
    { clave: 'etapa', etiqueta: 'Etapa', tipo: 'select', opciones: ETAPAS_PERSONA, enTabla: true, insignia: true, filtro: true },
    { clave: 'telefono', etiqueta: 'Teléfono', tipo: 'tel', enTabla: true },
    { clave: 'email', etiqueta: 'Correo', tipo: 'email' },
    {
      clave: 'actividadEconomica',
      etiqueta: 'Actividad económica',
      etiquetaTabla: 'Actividad',
      tipo: 'texto',
      enTabla: true,
      ayuda: 'A qué se dedica: profesión, oficio o negocio (p. ej. Carpintero, Contadora, Comerciante)',
    },
    { clave: 'fechaNacimiento', etiqueta: 'Fecha de nacimiento', etiquetaTabla: 'Nacimiento', tipo: 'fecha', enTabla: true, ayuda: 'Se usa para la lista de cumpleaños' },
    { clave: 'celulaId', etiqueta: 'Iglesia en el hogar', etiquetaTabla: 'Hogar', tipo: 'relacion', relacion: 'celulas', enTabla: true, filtro: true },
    { clave: 'bautizado', etiqueta: 'Bautizado', tipo: 'booleano' },
    { clave: 'fechaRegistro', etiqueta: 'Fecha de registro', tipo: 'fecha', defecto: hoy },
    { clave: 'direccion', etiqueta: 'Dirección', tipo: 'texto', completo: true },
    { clave: 'notas', etiqueta: 'Notas de seguimiento', tipo: 'textarea' },
  ],
};

/** Categorías de las personas (solo identifican el cargo; no dan permisos). */
export const CATEGORIAS: ConfigCrud = {
  coleccion: 'categorias',
  titulo: 'Categorías',
  singular: 'Categoría',
  icono: 'sell',
  modulo: 'miembros',
  descripcion: 'Identifican el cargo de cada persona (Pastor, Diácono, Líder…). Se asignan al editar a la persona y no dan permisos.',
  campoPrincipal: 'nombre',
  escribir: ['miembros', 'usuarios'],
  borrar: ['miembros', 'usuarios'],
  campos: [{ clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true, completo: true }],
};

export const HOGARES: ConfigCrud = {
  coleccion: 'celulas',
  titulo: 'Iglesias en el hogar',
  singular: 'Iglesia en el hogar',
  icono: 'cottage',
  modulo: 'miembros',
  descripcion: 'Grupos que se reúnen en casas. Cada servidor tiene asignada su iglesia en el hogar.',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'miembros',
  borrar: 'miembros',
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'lider', etiqueta: 'Líder', tipo: 'texto', enTabla: true },
    { clave: 'anfitrion', etiqueta: 'Anfitrión', tipo: 'texto' },
    { clave: 'dia', etiqueta: 'Día', tipo: 'select', opciones: DIAS, enTabla: true },
    { clave: 'hora', etiqueta: 'Hora', tipo: 'hora', enTabla: true },
    { clave: 'direccion', etiqueta: 'Dirección', tipo: 'texto', completo: true },
    { clave: 'activa', etiqueta: 'Activa', tipo: 'booleano', enTabla: true, defecto: true },
  ],
};

// ═════════ Eventos & Cultos (formulario; la vista es personalizada) ═════════
export const EVENTOS: ConfigCrud = {
  coleccion: 'eventos',
  titulo: 'Eventos & Cultos',
  singular: 'Evento',
  icono: 'event',
  modulo: 'eventos',
  campoPrincipal: 'titulo',
  escribir: TODOS,
  borrar: 'eventos',
  campos: [
    { clave: 'titulo', etiqueta: 'Título', tipo: 'texto', requerido: true, completo: true },
    { clave: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: TIPO_EVENTO },
    { clave: 'estado', etiqueta: 'Estado', tipo: 'select', opciones: ESTADO_EVENTO },
    { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true, defecto: hoy },
    { clave: 'hora', etiqueta: 'Hora', tipo: 'hora' },
    { clave: 'lugar', etiqueta: 'Lugar', tipo: 'texto', completo: true },
    { clave: 'requiereInscripcion', etiqueta: 'Requiere inscripción', tipo: 'booleano' },
    { clave: 'cupo', etiqueta: 'Cupo (0 = sin límite)', tipo: 'numero', visibleSi: (m) => !!m['requiereInscripcion'] },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

// ═════════ Ministerios ═════════
export const MINISTERIOS: ConfigCrud = {
  coleccion: 'ministerios',
  titulo: 'Ministerios',
  singular: 'Ministerio',
  icono: 'volunteer_activism',
  modulo: 'ministerios',
  descripcion: 'Ministerios de la iglesia. Las necesidades se anotan una por una en la pestaña "Necesidades" y las personas que sirven, en "Servidores".',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'ministerios',
  borrar: 'ministerios',
  acciones: [
    { icono: 'priority_high', etiqueta: 'Necesidades', ruta: (r) => ['/ministerios/necesidades', r.id] },
    { icono: 'groups', etiqueta: 'Servidores', ruta: (r) => ['/ministerios/servidores', r.id] },
  ],
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'lider', etiqueta: 'Líder', tipo: 'texto', enTabla: true },
    { clave: 'voluntariosRequeridos', etiqueta: 'Voluntarios requeridos', tipo: 'numero', enTabla: true },
    { clave: 'convocatoriaAbierta', etiqueta: 'Convocatoria abierta', tipo: 'booleano', enTabla: true },
    // Texto general de antes: solo se muestra si tenía algo (ahora las necesidades se anotan una por una).
    {
      clave: 'necesidades',
      etiqueta: 'Necesidades anteriores (texto general)',
      tipo: 'textarea',
      visibleSi: (m) => !!m['necesidades'],
      ayuda: 'Pásalas a la pestaña "Necesidades" (una por una) y borra este texto.',
    },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

// ═════════ Gestión de Recursos ═════════
/** Queda poco (según el stock mínimo de cada artículo) o ya no hay. */
export function stockBajo(r: Registro): boolean {
  const cantidad = Number(r['cantidad']) || 0;
  return cantidad <= 0 || cantidad <= (Number(r['stockMinimo']) || 0);
}

export const INVENTARIO: ConfigCrud = {
  coleccion: 'inventario',
  titulo: 'Inventario',
  singular: 'Artículo',
  icono: 'inventory_2',
  modulo: 'recursos',
  descripcion: 'Insumos y equipos de la iglesia. La cantidad cambia al registrar un ingreso o una entrega.',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'recursos',
  borrar: 'recursos',
  acciones: [
    { clave: 'entrega', icono: 'outbox', etiqueta: 'Entrega', acceso: 'recursos', visibleSi: (r) => Number(r['cantidad']) > 0 },
    { clave: 'ingreso', icono: 'move_to_inbox', etiqueta: 'Ingreso', acceso: 'recursos' },
  ],
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    {
      clave: 'categoria',
      etiqueta: 'Categoría',
      tipo: 'select',
      opciones: opciones({ equipo: 'Equipo', insumo: 'Insumo', mobiliario: 'Mobiliario', instrumento: 'Instrumento', otro: 'Otro' }),
      enTabla: true,
      filtro: true,
    },
    {
      clave: 'cantidad',
      etiqueta: 'Cantidad',
      tipo: 'numero',
      enTabla: true,
      visibleSi: (m) => !m['id'], // al editar no: cambia con los movimientos
      colorCelda: (r) => (Number(r['cantidad']) > 0 ? (stockBajo(r) ? 'ambar' : undefined) : 'rojo'),
      ayuda: 'Cuántos hay ahora. Después cambia con "Ingreso" y "Entrega".',
    },
    {
      clave: 'stockMinimo',
      etiqueta: 'Stock mínimo',
      etiquetaTabla: 'Mínimo',
      tipo: 'numero',
      enTabla: true,
      ayuda: 'Avisa que queda poco cuando haya esta cantidad o menos (0 = avisar solo si se acaba).',
    },
    { clave: 'precio', etiqueta: 'Precio por unidad', etiquetaTabla: 'Precio', tipo: 'moneda', enTabla: true },
    { clave: 'unidad', etiqueta: 'Unidad de medida', etiquetaTabla: 'Unidad', tipo: 'texto', enTabla: true, ayuda: 'En qué se cuenta: cajas, paquetes, kg… Puedes dejarlo vacío.' },
    {
      clave: 'estado',
      etiqueta: 'Estado',
      tipo: 'select',
      opciones: opciones({ bueno: 'Bueno', regular: 'Regular', danado: 'Dañado' }, { bueno: 'verde', regular: 'ambar', danado: 'rojo' }),
      enTabla: true,
      insignia: true,
      filtro: true,
    },
    { clave: 'ubicacion', etiqueta: 'Ubicación', tipo: 'texto', enTabla: true },
    { clave: 'notas', etiqueta: 'Notas', tipo: 'textarea' },
  ],
};

export const ESPACIOS: ConfigCrud = {
  coleccion: 'espacios',
  titulo: 'Espacios y aulas',
  singular: 'Espacio',
  icono: 'meeting_room',
  modulo: 'recursos',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'recursos',
  borrar: 'recursos',
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'capacidad', etiqueta: 'Capacidad (personas)', tipo: 'numero', enTabla: true },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

export const RESERVAS: ConfigCrud = {
  coleccion: 'reservas',
  titulo: 'Reservas de espacios',
  singular: 'Reserva',
  icono: 'event_available',
  modulo: 'recursos',
  campoPrincipal: 'espacioId',
  filtroFecha: true,
  escribir: TODOS,
  borrar: TODOS,
  campos: [
    { clave: 'espacioId', etiqueta: 'Espacio', tipo: 'relacion', relacion: 'espacios', requerido: true, enTabla: true, filtro: true },
    { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true, enTabla: true, defecto: hoy },
    { clave: 'horaInicio', etiqueta: 'Desde', tipo: 'hora', enTabla: true },
    { clave: 'horaFin', etiqueta: 'Hasta', tipo: 'hora', enTabla: true },
    { clave: 'responsable', etiqueta: 'Responsable', tipo: 'texto', enTabla: true },
    { clave: 'motivo', etiqueta: 'Motivo', tipo: 'texto', completo: true, enTabla: true },
  ],
};

export const MANTENIMIENTOS: ConfigCrud = {
  coleccion: 'mantenimientos',
  titulo: 'Mantenimiento de instalaciones',
  singular: 'Mantenimiento',
  icono: 'build',
  modulo: 'recursos',
  campoPrincipal: 'objetivo',
  escribir: TODOS,
  borrar: 'recursos',
  campos: [
    { clave: 'objetivo', etiqueta: 'Instalación / equipo', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: opciones({ preventivo: 'Preventivo', correctivo: 'Correctivo' }), enTabla: true },
    { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true, enTabla: true, defecto: hoy },
    {
      clave: 'estado',
      etiqueta: 'Estado',
      tipo: 'select',
      opciones: opciones(
        { pendiente: 'Pendiente', en_proceso: 'En proceso', completado: 'Completado' },
        { pendiente: 'ambar', en_proceso: 'azul', completado: 'verde' },
      ),
      enTabla: true,
      insignia: true,
      filtro: true,
    },
    { clave: 'responsable', etiqueta: 'Responsable', tipo: 'texto', enTabla: true },
    { clave: 'costo', etiqueta: 'Costo', tipo: 'moneda', enTabla: true },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

// ═════════ Tesorería ═════════
/** Conteo del dinero: quién contó y el testigo que lo acompañó (nombres escritos). */
/** Con el conteo confirmado (Tesorería → Reportes) el ingreso queda cerrado. */
const CONTEO_CERRADO: ConfigCrud['bloqueado'] = {
  si: (r) => r['verificado'] === true,
  motivo: 'El conteo ya está verificado. El administrador puede reabrirlo en Reportes.',
};

/** Se escriben una sola vez, al confirmar el conteo en Reportes: aquí solo se ven en la tabla, no en el formulario. */
const CAMPOS_CONTEO: Campo[] = [
  { clave: 'contador', etiqueta: 'Nombre de quien contó', etiquetaTabla: 'Contó', tipo: 'texto', enTabla: true, visibleSi: () => false },
  { clave: 'testigo', etiqueta: 'Nombre del testigo', etiquetaTabla: 'Testigo', tipo: 'texto', enTabla: true, visibleSi: () => false },
];

export const INGRESOS: ConfigCrud = {
  coleccion: 'ingresos',
  titulo: 'Ofrendas, diezmos e ingresos',
  singular: 'Ingreso',
  icono: 'savings',
  modulo: 'tesoreria',
  descripcion: 'Recolección en culto, online y registro de ingresos por iglesia en el hogar.',
  campoPrincipal: 'tipo',
  filtroFecha: true,
  totalizar: 'monto',
  escribir: 'tesoreria',
  editar: 'tesoreria',
  borrar: 'tesoreria',
  bloqueado: CONTEO_CERRADO,
  tarjetas: {
    grupo: (r, rel) => grupoIngreso(r, rel['origenes-ingreso'], rel['eventos']),
    detalle: resumenIngresos,
    estado: estadoConteo,
  },
  acciones: [{ icono: 'receipt_long', etiqueta: 'Ver recibo', ruta: (r) => ['/tesoreria/recibo', r.id] }],
  campos: [
    { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true, enTabla: true, defecto: hoy },
    ...CAMPOS_TIPO_INGRESO,
    {
      clave: 'origen',
      etiqueta: 'Origen',
      tipo: 'select',
      opciones: ORIGEN_INGRESO,
      opcionesDesde: 'origenes-ingreso',
      enTabla: true,
      filtro: true,
      ayuda: 'Elige "Otro (escribir)" para escribir el origen, o agrega orígenes fijos en la pestaña "Orígenes".',
      // En la tabla se ve lo que se escribió en vez de "Otro".
      textoCelda: (r, t) => (r['origen'] === 'otro' && r['origenDetalle'] ? String(r['origenDetalle']) : t),
    },
    {
      clave: 'origenDetalle',
      etiqueta: 'Escribe el origen',
      tipo: 'texto',
      requerido: true,
      visibleSi: (m) => m['origen'] === 'otro',
      ayuda: 'Ej.: Venta de garaje, Aporte de la misión, Alquiler del salón',
    },
    {
      clave: 'celulaId',
      etiqueta: 'Iglesia en el hogar',
      tipo: 'relacion',
      relacion: 'celulas',
      enTabla: true,
      filtro: true,
      visibleSi: (m) => m['origen'] === 'celula',
    },
    { clave: 'eventoId', etiqueta: 'Culto / evento', tipo: 'relacion', relacion: 'eventos', visibleSi: (m) => m['origen'] === 'culto' },
    { clave: 'metodo', etiqueta: 'Método', tipo: 'select', opciones: METODO_PAGO, enTabla: true },
    { clave: 'monto', etiqueta: 'Monto', tipo: 'moneda', requerido: true, enTabla: true },
    { clave: 'personaId', etiqueta: 'Donante (persona registrada)', tipo: 'relacion', relacion: 'personas' },
    { clave: 'donante', etiqueta: 'Donante (otro / nombre libre)', tipo: 'texto' },
    ...CAMPOS_CONTEO,
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

/**
 * Vista de quien tiene el permiso "hogar" (líder / sub líder): registra los ingresos de SU iglesia en el hogar.
 * El backend fija automáticamente el origen y la iglesia; solo Tesorería puede editar o borrar.
 */
export const INGRESOS_HOGAR: ConfigCrud = {
  coleccion: 'ingresos',
  titulo: 'Ingresos de mi iglesia en el hogar',
  singular: 'Ingreso',
  icono: 'savings',
  modulo: 'tesoreria',
  descripcion: 'Registra las ofrendas y diezmos recogidos en tu iglesia en el hogar. Para corregir un registro, pide ayuda a Tesorería.',
  campoPrincipal: 'tipo',
  filtroFecha: true,
  totalizar: 'monto',
  escribir: 'hogar',
  editar: 'tesoreria',
  borrar: 'tesoreria',
  bloqueado: CONTEO_CERRADO,
  acciones: [{ icono: 'receipt_long', etiqueta: 'Ver recibo', ruta: (r) => ['/tesoreria/recibo', r.id] }],
  campos: [
    { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true, enTabla: true, defecto: hoy },
    ...CAMPOS_TIPO_INGRESO,
    { clave: 'metodo', etiqueta: 'Método', tipo: 'select', opciones: METODO_PAGO, enTabla: true },
    { clave: 'monto', etiqueta: 'Monto', tipo: 'moneda', requerido: true, enTabla: true },
    { clave: 'personaId', etiqueta: 'Donante (persona registrada)', tipo: 'relacion', relacion: 'personas' },
    { clave: 'donante', etiqueta: 'Donante (otro / nombre libre)', tipo: 'texto' },
    ...CAMPOS_CONTEO,
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

export const EGRESOS: ConfigCrud = {
  coleccion: 'egresos',
  titulo: 'Gestión de pagos',
  singular: 'Pago',
  icono: 'payments',
  modulo: 'tesoreria',
  descripcion: 'Proveedores, nómina y gastos. Los pagos que se repiten (alquiler, servicios...) van en Pagos recurrentes.',
  campoPrincipal: 'concepto',
  filtroFecha: true,
  totalizar: 'monto',
  escribir: 'tesoreria',
  borrar: 'tesoreria',
  campos: [
    { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true, enTabla: true, defecto: hoy },
    { clave: 'concepto', etiqueta: 'Concepto', tipo: 'texto', requerido: true, enTabla: true, completo: true },
    { clave: 'categoria', etiqueta: 'Categoría', tipo: 'select', opciones: CATEGORIA_EGRESO, enTabla: true, insignia: true, filtro: true },
    { clave: 'proveedorId', etiqueta: 'Proveedor registrado', tipo: 'relacion', relacion: 'proveedores', filtro: true },
    { clave: 'beneficiario', etiqueta: 'Beneficiario (otro / nombre libre)', tipo: 'texto', enTabla: true },
    {
      clave: 'presupuestoId',
      etiqueta: 'Sale del presupuesto',
      tipo: 'relacion',
      relacion: 'presupuestos',
      ayuda: 'Si este gasto es parte de un presupuesto, elígelo para descontarlo de lo apartado.',
    },
    { clave: 'metodo', etiqueta: 'Método', tipo: 'select', opciones: METODO_PAGO },
    { clave: 'comprobante', etiqueta: 'N.º de comprobante / factura', tipo: 'texto' },
    { clave: 'monto', etiqueta: 'Monto', tipo: 'moneda', requerido: true, enTabla: true },
  ],
};

/** Tipos de ingreso adicionales (además de Diezmo, Ofrenda, Ofrenda especial, Donación y Otro). */
export const TIPOS_INGRESO: ConfigCrud = {
  coleccion: 'tipos-ingreso',
  titulo: 'Tipos de ingreso',
  singular: 'Tipo',
  icono: 'category',
  modulo: 'tesoreria',
  descripcion: 'Agrega más tipos (p. ej. Primicias, Pro templo, Ofrenda misionera). Aparecerán en "Tipo" al registrar un ingreso.',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'tesoreria',
  borrar: 'tesoreria',
  alternar: {
    campo: 'activo',
    si: { icono: 'visibility', etiqueta: 'Visible', aviso: 'El tipo aparece al registrar ingresos' },
    no: { icono: 'visibility_off', etiqueta: 'Oculto', aviso: 'El tipo ya no aparece al registrar ingresos' },
  },
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', enTabla: true, completo: true },
    { clave: 'activo', etiqueta: 'Visible al registrar ingresos', tipo: 'booleano', defecto: true },
  ],
};

/** Orígenes de ingresos adicionales (además de Culto, Online, Iglesia en el hogar y Otro). */
export const ORIGENES_INGRESO: ConfigCrud = {
  coleccion: 'origenes-ingreso',
  titulo: 'Orígenes de ingresos',
  singular: 'Origen',
  icono: 'alt_route',
  modulo: 'tesoreria',
  descripcion: 'Agrega de dónde más llegan ingresos (p. ej. Alquiler del salón, Campaña misionera, Kermés). Aparecerán en "Origen" al registrar un ingreso.',
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'tesoreria',
  borrar: 'tesoreria',
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', enTabla: true, completo: true },
    { clave: 'activo', etiqueta: 'Activo (desmárcalo para ocultarlo al registrar)', tipo: 'booleano', enTabla: true, defecto: true },
  ],
};

/** Proveedores: tesorería y ventas los usan para compras y pagos. */
export const PROVEEDORES: ConfigCrud = {
  coleccion: 'proveedores',
  titulo: 'Proveedores',
  singular: 'Proveedor',
  icono: 'local_shipping',
  modulo: 'tesoreria',
  descripcion: 'Empresas y personas que proveen productos o servicios a la iglesia.',
  campoPrincipal: 'empresa',
  ordenarPor: 'empresa',
  escribir: ['tesoreria', 'ventas'],
  borrar: ['tesoreria', 'ventas'],
  campos: [
    { clave: 'empresa', etiqueta: 'Nombre de la empresa', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'encargado', etiqueta: 'Persona encargada', tipo: 'texto', enTabla: true },
    { clave: 'celular', etiqueta: 'Celular', tipo: 'tel', enTabla: true },
    { clave: 'rubro', etiqueta: 'A qué se dedica', tipo: 'texto', enTabla: true, ayuda: 'Ej.: Venta de garrafas, imprenta, sonido, alimentos' },
    { clave: 'email', etiqueta: 'Correo', tipo: 'email' },
    { clave: 'direccion', etiqueta: 'Dirección', tipo: 'texto', completo: true },
    { clave: 'activo', etiqueta: 'Activo', tipo: 'booleano', enTabla: true, defecto: true },
    { clave: 'notas', etiqueta: 'Notas', tipo: 'textarea' },
  ],
};

// ═════════ Ventas: catálogo de productos (permiso "ventas") ═════════
export const PRODUCTOS: ConfigCrud = {
  coleccion: 'productos',
  titulo: 'Productos',
  singular: 'Producto',
  icono: 'sell',
  modulo: 'ventas',
  descripcion: 'Productos que se pueden vender. Usa el botón Visible / Oculto para quitar un producto de las ventas sin borrar su historial.',
  alternar: {
    campo: 'activo',
    si: { icono: 'visibility', etiqueta: 'Visible', aviso: 'El producto ahora aparece en ventas y pedidos' },
    no: { icono: 'visibility_off', etiqueta: 'Oculto', aviso: 'El producto ya no aparece en ventas ni pedidos' },
  },
  campoPrincipal: 'nombre',
  ordenarPor: 'nombre',
  escribir: 'ventas',
  borrar: 'ventas',
  campos: [
    { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, enTabla: true },
    { clave: 'precio', etiqueta: 'Precio', tipo: 'moneda', requerido: true, enTabla: true },
    { clave: 'costo', etiqueta: 'Costo por unidad (opcional)', tipo: 'moneda', enTabla: true, ayuda: 'Lo que cuesta hacer o comprar cada unidad. Usa "Calcular precio" en Ventas.' },
    { clave: 'activo', etiqueta: 'Visible en ventas y pedidos', tipo: 'booleano', defecto: true },
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea' },
  ],
};

export const PRESUPUESTOS: ConfigCrud = {
  coleccion: 'presupuestos',
  titulo: 'Presupuesto',
  singular: 'Partida',
  icono: 'request_quote',
  modulo: 'tesoreria',
  descripcion: 'Montos planificados por categoría. Mes 0 = todo el año. Usa las mismas categorías que en pagos e ingresos para comparar en Reportes.',
  campoPrincipal: 'concepto',
  totalizar: 'montoPlanificado',
  escribir: 'tesoreria',
  borrar: 'tesoreria',
  campos: [
    { clave: 'concepto', etiqueta: 'Nombre de la partida', tipo: 'texto', enTabla: true, completo: true, ayuda: 'Ej.: Campamento juvenil, Pintura del templo' },
    { clave: 'anio', etiqueta: 'Año', tipo: 'numero', requerido: true, enTabla: true, defecto: () => new Date().getFullYear() },
    { clave: 'mes', etiqueta: 'Mes (0 = anual)', tipo: 'numero', enTabla: true, defecto: 0 },
    { clave: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: opciones({ egreso: 'Egreso', ingreso: 'Ingreso' }, { egreso: 'rojo', ingreso: 'verde' }), enTabla: true, insignia: true, filtro: true },
    {
      clave: 'categoria',
      etiqueta: 'Categoría',
      tipo: 'select',
      opciones: [...CATEGORIA_EGRESO, ...TIPO_INGRESO.filter((o) => o.valor !== 'otro'), { valor: 'ventas', etiqueta: 'Ventas' }],
      opcionesDesde: 'tipos-ingreso',
      enTabla: true,
      filtro: true,
    },
    { clave: 'montoPlanificado', etiqueta: 'Monto planificado', tipo: 'moneda', requerido: true, enTabla: true },
    {
      clave: 'fuente',
      etiqueta: '¿De dónde sale el dinero?',
      tipo: 'select',
      opciones: opciones(
        { planificado: 'Solo presupuesto (meta, aún no se aparta)', fondos: 'De los fondos actuales (se aparta del saldo)' },
        { planificado: 'gris', fondos: 'azul' },
      ),
      enTabla: true,
      insignia: true,
      filtro: true,
      visibleSi: (m) => m['tipo'] !== 'ingreso',
      ayuda: '"De los fondos" reserva ese dinero: deja de contarse como disponible hasta que se gaste o se cierre la partida.',
    },
    { clave: 'cerrado', etiqueta: 'Partida cerrada (libera lo que quedaba apartado)', tipo: 'booleano', enTabla: true },
    { clave: 'notas', etiqueta: 'Notas', tipo: 'textarea' },
  ],
};

// ═════════ Tesorería: pagos recurrentes (vista personalizada con cuenta regresiva) ═════════
export const FRECUENCIAS = opciones({
  semanal: 'Cada semana',
  quincenal: 'Cada 2 semanas',
  mensual: 'Cada mes',
  bimestral: 'Cada 2 meses',
  trimestral: 'Cada 3 meses',
  semestral: 'Cada 6 meses',
  anual: 'Cada año',
});

export const PAGOS_RECURRENTES: ConfigCrud = {
  coleccion: 'pagos-recurrentes',
  titulo: 'Pagos recurrentes',
  singular: 'Pago recurrente',
  icono: 'event_repeat',
  modulo: 'tesoreria',
  descripcion: 'Alquiler, servicios, sueldos... Avisa cuántos días faltan para cada pago.',
  campoPrincipal: 'concepto',
  escribir: 'tesoreria',
  borrar: 'tesoreria',
  campos: [
    { clave: 'concepto', etiqueta: 'Concepto', tipo: 'texto', requerido: true, completo: true },
    { clave: 'monto', etiqueta: 'Monto', tipo: 'moneda', requerido: true },
    { clave: 'frecuencia', etiqueta: 'Se paga', tipo: 'select', opciones: FRECUENCIAS, defecto: 'mensual' },
    { clave: 'proximaFecha', etiqueta: 'Próximo pago', tipo: 'fecha', requerido: true, defecto: hoy },
    { clave: 'diasAviso', etiqueta: 'Avisar con (días de anticipación)', tipo: 'numero', defecto: 5 },
    { clave: 'categoria', etiqueta: 'Categoría', tipo: 'select', opciones: CATEGORIA_EGRESO, defecto: 'servicios' },
    { clave: 'metodo', etiqueta: 'Método', tipo: 'select', opciones: METODO_PAGO },
    { clave: 'beneficiario', etiqueta: 'Beneficiario / proveedor', tipo: 'texto', completo: true },
    { clave: 'activo', etiqueta: 'Activo (desmárcalo para pausar los avisos)', tipo: 'booleano', defecto: true },
    { clave: 'notas', etiqueta: 'Notas', tipo: 'textarea' },
  ],
};
