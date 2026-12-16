# Sistema de Gestión Integral para Iglesia

Aplicación web responsive (pensada primero para teléfono) con los módulos del diagrama:

| Módulo | Qué incluye |
|---|---|
| **Gestión de iglesia** | **Tareas y reportes**: cualquiera reporta algo (p. ej. "se dañó el micrófono") o se anota una tarea; con el permiso de tareas se asignan a otras personas. Tablero **Por hacer → En progreso → Concluido**. Aviso **"Tienes N tareas pendientes"** debajo del nombre (y campana en el teléfono). Solo quien tiene el permiso puede eliminar. |
| **Miembros & Visitantes** | Registro de personas (con **categoría** —Pastor, Diácono, Líder…, la lista se edita en la pestaña "Categorías"— y **actividad económica**: a qué se dedica), flujo (registro → bautismo/discipulado → integración a iglesia en el hogar / seguimiento de visitante → invitación a actividades), **iglesias en el hogar** con **control de asistencia** (y "añadir a alguien más" en el momento), **cumpleaños** (por mes, próximos 30 días, felicitar por WhatsApp) |
| **Eventos & Cultos** | Planificación, calendario, publicación (WhatsApp / copiar texto para redes), inscripción con cupo, registro de asistencia, servidores asignados, evaluación |
| **Ministerios** | **Necesidades una por una** (cualquiera las anota; quien tiene permiso de Ministerios las marca como resueltas, edita o elimina) con **semáforo en Inicio** por ministerio (rojo: 4 o más pendientes, ámbar: 2–3, verde: 0–1); **servidores** de cada ministerio (añadir personas registradas o registrar nuevas), que luego se asignan a los eventos; convocatoria por ministerio |
| **Gestión de Recursos** | **Inventario** (insumos/equipos) con **ingresos y entregas**: cada entrega resta la cantidad y guarda quién entregó y quién recibió (elegidos de Personas); aviso de **stock bajo** según el mínimo de cada artículo; **reportes** con producto, precio, personas y fecha (imprimir / CSV, anular si hubo un error). Espacios, reservas de aulas, mantenimiento |
| **Tesorería** | Ofrendas/diezmos (culto, online, **por iglesia en el hogar**; se preselecciona la de quien registra), recibos numerados e imprimibles, pagos, **pagos recurrentes** con cuenta regresiva y aviso en Inicio, registro contable con saldo, **tipos y orígenes de ingreso personalizables** (se pueden añadir, ocultar o elegir "Otro" y escribirlo), **presupuesto conectado con las finanzas** (cada partida indica si el dinero sale *de los fondos actuales* —se aparta del saldo— o es *solo presupuesto*; muestra saldo, apartado y **disponible**, y cuánto se gastó de cada partida), **proveedores** (empresa, encargado, celular, a qué se dedica), reportes financieros **por método de pago** (QR, efectivo, transferencia y total). En Inicio, tarjeta con la **comparación con el mes anterior (↑/↓ %)** y **gráfico de barras** de los últimos 6 meses. Los líderes registran los ingresos de su propia iglesia en el hogar. |
| **Ventas** | Catálogo de **productos**, imagen del QR de cobro, ventas con **varios productos a la vez** (se tocan para agregarlos) eligiendo **QR o efectivo** (con cálculo de cambio). **Registro inicial** (cuántas unidades hay al empezar) con **balance** de vendidos/quedan y aviso si se acaba. **Calculadora de precio** (costo total, porciones y % de ganancia → precio sugerido; crea el producto). **Pedidos anticipados** para kermés (cliente, celular, entrega, "por preparar", cobrar → pasa a ventas, aviso por WhatsApp). El **precio no se puede modificar**: lo fija el producto registrado. **Cuadre de caja** por día/periodo (QR, efectivo y por persona) para imprimir / PDF / CSV |
| **Administración** | El admin **crea usuarios con contraseña** (o aprueba los que se registran solos), les **configura los permisos uno por uno**, y sube el **logo**. **Los administradores solo se crean en la base de datos.** |

## Arquitectura

```
Dennis/
├── frontend/   Angular 21 (standalone, signals, zoneless)
├── backend/    Node + Express + TypeScript → se despliega como Netlify Function
└── netlify.toml  (un solo sitio: frontend + /api)
```

- **Base de datos:** Firestore (Firebase), accedida **solo desde el backend** con Firebase Admin.
- **Autenticación:** JWT propio (firmado por el backend, 12 h).
  - Correo + contraseña (bcrypt).
  - Google: el frontend abre el popup de Google con Firebase Auth, envía el ID token al backend, que lo verifica y entrega el JWT de la app.
- **Roles:** el `admin` (solo en la base de datos) controla todo. Los demás usuarios tienen **permisos propios** que el admin elige para cada persona. La **categoría** (Pastor, Anciano, Diácono, Líder…) se asigna en Personas, solo identifica el cargo y no da permisos. Las cuentas que se registran solas (correo o Google) quedan **pendientes** hasta que se aprueban.

### Permisos por usuario

En **Usuarios**, el botón **Permisos** de cada cuenta abre el panel donde el admin marca qué puede controlar.

| Permiso | Qué permite |
|---|---|
| Personas e iglesias en el hogar | Eliminar personas, gestionar categorías, crear/editar iglesias en el hogar, asistencia de todas |
| Su iglesia en el hogar | Asistencia e ingresos de la iglesia en el hogar asignada (lo normal para líderes y sub líderes) |
| Eventos y cultos | Eliminar eventos |
| Ministerios | Gestionar ministerios, resolver/editar/eliminar necesidades, añadir o quitar servidores |
| Recursos | Inventario (artículos, ingresos, entregas y sus reportes), espacios, eliminar mantenimientos |
| Tesorería | Toda la tesorería |
| Ventas y productos | Productos y precios, imagen del QR, editar/eliminar ventas |
| Cuadre de caja | Ver todas las ventas de cada día (QR, efectivo y por persona) |
| Usuarios | Crear cuentas, aprobarlas, cambiar contraseñas, asignar iglesia en el hogar, gestionar categorías |
| Gestión de iglesia (tareas) | Asignar tareas a otras personas, ver todas las tareas y reportes, eliminarlas |

- **Funciones básicas** (todos los usuarios aprobados): ver la información y registrar personas, eventos, necesidades, reservas, mantenimientos y ventas (cada vendedor ve solo sus ventas).
- Solo el admin configura permisos, así nadie puede darse más. Quien tiene "Usuarios" no puede modificar a usuarios que tienen permisos (ni a sí mismo).
- Los cambios de permisos aplican **al instante** (el backend los lee de la base en cada petición).
- La lista de permisos está en `backend/src/lib/permisos.ts` y `frontend/src/app/core/permisos.ts` (deben coincidir).

### Seguridad

- **Bloqueo por intentos fallidos:** 5 contraseñas incorrectas seguidas bloquean la cuenta 15 minutos (el admin puede desbloquearla restableciendo la contraseña).
- **Sesiones revocables:** cada petición comprueba en la base que la cuenta siga activa. Al desactivar una cuenta, cambiar o restablecer la contraseña, o usar "Cerrar sesión en todos los dispositivos" (Mi perfil), los tokens anteriores dejan de servir al instante.
- **Registro de actividad** (Administración, solo admin): eliminaciones (con copia de los datos para recuperarlos), cambios de permisos, cuentas creadas/desactivadas, contraseñas restablecidas y bloqueos.
- **Encabezados de seguridad** (`netlify.toml`): Content-Security-Policy, HSTS (solo HTTPS), X-Frame-Options, Permissions-Policy. Si se agrega un servicio externo (p. ej. analítica), hay que permitir su dominio en la CSP.
- Firestore solo se usa desde el backend: las reglas de Firestore deben **bloquear todo** acceso directo (`allow read, write: if false;`).


---

## 1. Configurar Firebase (una sola vez)

1. Crea un proyecto en <https://console.firebase.google.com> (plan **Spark**, gratis).
2. **Firestore Database** → Crear base de datos → modo producción → región cercana (p. ej. `southamerica-east1`).
   - Reglas: deja todo bloqueado (el backend usa Admin SDK, que ignora las reglas):
     ```
     rules_version = '2';
     service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if false; } } }
     ```
3. **Authentication** → Método de acceso → habilita **Google**.
   - En *Configuración → Dominios autorizados* agrega tu dominio de Netlify (ej. `mi-iglesia.netlify.app`).
4. **Configuración del proyecto → Tus apps → Web (`</>`)** → copia `apiKey`, `authDomain`, `projectId`, `appId` en `frontend/src/environments/environment.ts`.
5. **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada** → descarga el JSON (¡no lo subas a git!).

## 2. Desarrollo local

```bash
# Backend
cd backend
npm install
cp .env.example .env        # completa JWT_SECRET y los 3 datos FIREBASE_* del JSON
npm run dev                 # http://localhost:3000/api

# Frontend (otra terminal)
cd frontend
npm install
npm start                   # http://localhost:4200  (proxy /api → :3000)
```

## 3. Crear el primer administrador

Los admins **no** se pueden crear desde la web:

```bash
cd backend
npm run crear-admin pastor@iglesia.com "Pastor Juan" "UnaClaveSegura123"
```

Sin `--password` el admin entra solo con Google (mismo correo).
También puedes crearlo a mano en la consola de Firestore: colección `usuarios`, ID del documento = correo en minúsculas, campos `email`, `nombre`, `rol: "admin"`, `estado: "activo"`.

## 4. Desplegar en Netlify

1. Sube el proyecto a GitHub (el `.gitignore` ya excluye `.env` y claves).
2. Netlify → *Add new site → Import from Git* → elige el repo. `netlify.toml` ya define build, carpeta publicada y funciones.
3. *Site configuration → Environment variables*:

   | Variable | Valor |
   |---|---|
   | `JWT_SECRET` | cadena larga aleatoria (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
   | `FIREBASE_PROJECT_ID` | del JSON de la cuenta de servicio |
   | `FIREBASE_CLIENT_EMAIL` | del JSON |
   | `FIREBASE_PRIVATE_KEY` | del JSON, completa, con los `\n` tal cual |

4. Deploy. Agrega el dominio de Netlify en los **Dominios autorizados** de Firebase Authentication.

## Moneda y nombre

El **logo** y el **nombre** se cambian desde la app: **Administración → Configuración** (solo admin). El nombre por defecto y la `moneda` (`BOB` / `es-BO`) están en `frontend/src/environments/environment.ts`.
