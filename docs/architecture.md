# Arquitectura

Version 0.1.0. Documento de referencia para mantener y extender el sistema.

## Principios

1. **Offline primero**: toda operacion de negocio escribe primero en IndexedDB y
   responde al usuario sin esperar red.
2. **Una sola fuente de verdad local**: Dexie es la base operativa. El servidor es
   un punto de encuentro opcional, no un requisito para vender.
3. **Logica de negocio fuera de la UI**: las paginas llaman a servicios de modulo;
   los servicios validan permisos, reglas y transacciones.
4. **Dinero en centavos**: nunca se usan flotantes para almacenar importes.
5. **Historial inmutable**: ventas, abonos, movimientos de stock, movimientos de
   caja y auditoria se agregan; no se editan ni se borran.
6. **Multiplataforma con un solo codigo**: el mismo build web se publica como PWA
   y se empaqueta con Capacitor.

## Capas

```text
app/  ─────────────►  modules/  ─────────────►  shared/  ─────────────►  core/
 Router, guards,       Servicios y paginas       Modelos y componentes    DB, seguridad,
 shell, providers      por dominio               reutilizables            sync, utilidades
```

Regla: `core` no importa `modules`; `shared` no importa `modules`; `app` compone
todo. Las dependencias circulares se evitan pasando tipos y funciones puras a
`shared/models` y `core/utils`.

### `app/`

- `main.tsx`: monta React, registra el service worker y carga estilos/fuente.
- `App.tsx`: providers en orden: tema, toasts, error boundary, auth, router.
- `router.tsx`: rutas publicas (`/setup`, `/login`) y privadas dentro de `AppShell`.
- `guards.tsx`: exige negocio, sesion, desbloqueo, cambio de clave y permiso.
- `shell/AppShell.tsx`: sidebar, topbar, navegacion movil, sync y menu de usuario.
- `shell/nav.ts`: definicion unica de la navegacion y permisos por item.

### `core/`

- `config/app.config.ts`: constantes de negocio, tiempo y seguridad.
- `database/db.ts`: esquema Dexie, contadores, ajustes y dispositivo.
- `database/seed.ts`: productos y clientes de ejemplo opcionales.
- `security/`: hash, sesion, permisos, auditoria y carga del actor.
- `sync/sync-engine.ts`: outbox, push/pull, cursor y union a un negocio.
- `theme/ThemeProvider.tsx`: tema claro/oscuro/sistema y movimiento reducido.
- `hooks/useApp.ts`: estado online, sync, numeros animados e instalacion PWA.
- `utils/`: dinero, fechas, IDs y validacion.

### `shared/`

- `models/types.ts`: contrato de datos de toda la app.
- `models/sale-math.ts`: matematica pura de carrito, descuento, costo y ganancia.
- `components/`: botones, campos, modales, tablas, badges, escaner, escenas 3D ligeras (`ThreeHeroCanvas`, `ThreeCoinWidget`), toasts, etc.

### `modules/`

Cada modulo agrupa su servicio y sus paginas:

| Modulo | Servicio | Responsabilidad |
|---|---|---|
| `auth` | `auth.service.ts` | Setup, login, usuarios, claves, PIN, sesion |
| `sales` | `sales.service.ts` | Ventas, numeracion, stock, caja, fiado |
| `inventory` | `inventory.service.ts` | Productos, categorias, ajustes, stock bajo |
| `credit` | `credit.service.ts` | Clientes, deudas, abonos, estado de cuenta |
| `cash-closing` | `cash.service.ts` | Apertura, movimientos, cierre y cuadre |
| `reports` | `reports.service.ts` | Reportes por periodo y resumen del panel |
| `dashboard` | — | Composicion visual del resumen |
| `settings` | `settings.service.ts` | Negocio, dispositivo, sync, seguridad |
| `audit` | — | Bitacora filtrable de seguridad y operacion |

### `server/`

- `index.ts`: API Express (`/api/health`, `/api/sync/push`, `/api/sync/pull`).
- `store.ts`: almacen JSON con escritura atomica y token por negocio.
- `merge.ts`: validacion, last-write-wins y append-only.
- `scripts/create-business.ts`: alta de negocio y token.

## Modelo de datos

| Tabla | Clave | Indices principales | Naturaleza |
|---|---|---|---|
| `business` | `id` | — | Maestro |
| `users` | `id` | `username`, `role`, `updatedAt` | Maestro |
| `products` | `id` | `sku`, `barcode`, `name`, `category` | Maestro |
| `customers` | `id` | `name`, `phone` | Maestro |
| `cashSessions` | `id` | `status`, `openedAt`, `closedAt` | Maestro con cierre |
| `sales` | `id` | `number`, `customerId`, `createdAt` | Append-only |
| `creditPayments` | `id` | `customerId`, `saleId`, `createdAt` | Append-only |
| `stockMovements` | `id` | `productId`, `type`, `createdAt` | Append-only |
| `cashMovements` | `id` | `sessionId`, `type`, `createdAt` | Append-only |
| `auditLogs` | `id` | `userId`, `action`, `createdAt` | Append-only |
| `outbox` | `id` | `entity`, `createdAt` | Cola local |
| `counters` | `key` | — | Secuencias locales |
| `settings` | `key` | — | Preferencias locales |

### Convenciones

- **Dinero**: entero de centavos (`priceCents`, `totalCents`, `amountCents`).
  Formato con `Intl.NumberFormat('es-DO', { currency: 'DOP' })`.
- **Cantidades**: numero con hasta 3 decimales (`roundQty`). Los productos con
  unidad `Unidad` exigen cantidades enteras.
- **Fechas**: ISO 8601 en UTC; la UI muestra hora local `America/Santo_Domingo`.
- **IDs**: prefijo por entidad (`biz_`, `usr_`, `prd_`, `sale_`, `csh_`, `aud_`...)
  y sufijo aleatorio; no se reutilizan.
- **Borrado**: los maestros usan `deleted: true` para sincronizar la baja. Los
  append-only no se borran.

## Flujos principales

### Configuracion inicial

1. `setupBusiness` valida negocio, dueno, usuario y clave.
2. Hashea la clave con PBKDF2-SHA256 (210 000 iteraciones, sal de 16 bytes).
3. En una sola transaccion crea negocio, dueno, ajustes, datos demo opcionales,
   auditoria y operaciones de outbox.
4. `AuthProvider` inicia sesion y el router entra al panel.

### Venta

1. El POS arma el carrito y calcula totales con `calcSaleTotals`.
2. `createSale` carga el actor fresco y verifica `sales.create`.
3. Si llega `clientId` y la venta ya existe, la devuelve (idempotencia).
4. En una transaccion: exige caja abierta, valida stock y unidad, recalcula
   precios desde la base (no confia en el cliente), aplica descuento y limite por
   rol, descuenta stock, crea `Sale`, `StockMovement` y `CashMovement` si es
   efectivo, registra abono inicial y `CreditPayment` si es fiado, actualiza
   contador de venta, auditoria y outbox.
5. Numero de venta: `${deviceCode}-${secuencia}` con 6 digitos, por dispositivo.

### Fiado y abonos

- La deuda de un cliente es `sum(ventas a credito) - sum(abonos)`.
- Un abono no puede superar la deuda ni ser cero; actualiza el estado de cuenta.
- El abono inicial de una venta a credito descuenta la deuda en el acto y, si es
  efectivo, entra a la caja como movimiento `sale` (no como `credit_payment`),
  para no duplicar el origen del dinero.
- Los abonos posteriores en efectivo entran a la caja como `credit_payment`.

### Caja

- Solo puede existir una caja abierta en la base local. Al sincronizar, esa
  sesion se comparte con las demas cajas del negocio; ver la limitacion de
  multi-caja en `docs/offline-sync.md`.
- Codigo: `${deviceCode}-CAJA-${secuencia}`.
- Esperado = fondo inicial + ventas en efectivo + abonos en efectivo + entradas
  − retiros.
- Al cerrar se guarda esperado, contado, diferencia y notas; la sesion pasa a
  `closed` y no admite mas movimientos.

### Reportes

- Se calculan desde ventas locales del periodo, no desde agregados.
- Ventas por dia, tickets, promedio, costo, ganancia, descuentos, medios de pago,
  top de productos, stock bajo y cuentas por cobrar.
- El panel reutiliza el mismo servicio con el rango de hoy y los ultimos 7 dias.

### Auditoria

- `logAudit` agrega un registro con usuario, accion, entidad, detalle, dispositivo
  y fecha; tambien lo encola para sync.
- Acciones cubiertas: setup, login/logout/fallos, usuarios, claves, PIN, ventas,
  caja, inventario, fiados y ajustes.
- La pagina `/auditoria` exige `audit.view` (solo dueno).

## Transacciones y consistencia

Las operaciones que tocan varias tablas usan `db.transaction('rw', [...], ...)`.
Dentro de una transaccion Dexie no se deben lanzar operaciones fuera de las tablas
declaradas; por eso `getDeviceCode()` se resuelve antes de abrir la transaccion de
caja. Las pruebas de integracion cubren venta, stock, caja, fiado y cierre.

## PWA y empaquetado

- `vite-plugin-pwa` genera `sw.js` y precachea HTML, JS, CSS, iconos y fuente.
- `registerType: 'autoUpdate'`, `skipWaiting` y `clientsClaim` para actualizar sin
  intervencion; el aviso se registra en consola.
- Manifest con nombre, colores, iconos `any`/`maskable` y atajos a POS y Caja.
- `navigateFallback: '/index.html'` para rutas SPA.
- Capacitor usa `webDir: 'dist'`; no cambia la logica ni el almacenamiento.

## Decisiones y limites

- **Sin framework CSS**: tokens propios para controlar tema y tamano del bundle.
- **Sin estado global extra**: `useLiveQuery` observa Dexie; `AuthProvider` guarda
  sesion y negocio. No hay Redux/Zustand.
- **Servidor de sync simple**: archivo JSON atomico, adecuado para una pyme y
  pocas cajas. Para mayor escala se debe migrar a PostgreSQL y agregar bloqueo
  optimista o CRDT.
- **LWW en maestros**: dos ediciones simultaneas del mismo producto pueden perder
  la mas antigua. Las ventas y movimientos no se pierden porque son append-only.
- **Sin cifrado en reposo**: IndexedDB queda legible para quien controle el
  dispositivo. Ver `docs/security.md`.
