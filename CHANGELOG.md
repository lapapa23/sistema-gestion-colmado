# Historial de Cambios (Changelog)

Todos los cambios relevantes de este proyecto se documentan en este archivo siguiendo la estructura de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [0.1.0] — Versión inicial verificada (MVP)

### Añadido

- **Punto de venta (`modules/sales`):** catálogo táctil, búsqueda por nombre/SKU/código de barras (`Enter` rápido), soporte de lector USB/Bluetooth y cámara (`@zxing/browser`), carrito con cantidades enteras/fraccionarias, descuentos limitados por rol (`100%` dueño, `30%` gerente, `5%` cajero), pagos en efectivo con devuelta, transferencia, tarjeta y fiado con abono inicial.
- **Inventario (`modules/inventory`):** gestión de productos, categorías dinámicas, códigos SKU autogenerables opcionales, validación de códigos de barras únicos en catálogo activo, alertas de stock bajo, ajustes con motivo y bitácora de movimientos.
- **Fiados (`modules/credit`):** cartera de clientes, registro de cargos y abonos parciales o totales (*Pagar todo*), estado de cuenta y bloqueo de desactivación para clientes con deuda activa.
- **Caja (`modules/cash-closing`):** apertura con fondo inicial por código de dispositivo (`C1`, `C2`, ...), entradas y retiros con validación de efectivo disponible, cierre con arqueo y diferencia, e historial detallado.
- **Panel y Reportes (`modules/dashboard`, `modules/reports`):** resumen diario, gráfico de últimos 7 días, márgenes estimados, desglose de métodos de pago, top de productos y métricas de inventario/fiados.
- **Seguridad y Auditoría (`modules/auth`, `modules/audit`, `core/security`):** PBKDF2-SHA256 (`210 000` iteraciones contraseña, `120 000` PIN), sesiones en `sessionStorage`, bloqueo automático por inactividad y por `5` intentos fallidos, cambio obligatorio de clave temporal, RBAC de `14` permisos en UI + servicios y bitácora filtrable en `/auditoria`.
- **Offline-first y Sincronización (`core/database`, `core/sync`, `server/`):** esquema Dexie (`IndexedDB`) de 13 tablas, cola `outbox` idempotente, mezcla LWW para maestros y append-only para movimientos, servidor Express 5 con escritura JSON atómica, limitación de tasa (`120 req/min`) y protección de usuario dueño.
- **PWA, Diseño y WebGL (`shared/components/Three*.tsx`, `styles/`):** tema Claro/Oscuro/Sistema, soporte `prefers-reduced-motion`, escenas 3D ligeras en Three.js, Service Worker Workbox (`vite-plugin-pwa`) y configuración Capacitor 7 para Android/iOS.
- **Servidor MCP QA (`colmado-mcp-server/`):** servidor Model Context Protocol v2 con 12 herramientas, recursos y prompts para inspección DOM/CSP/WebGL, pruebas E2E automatizadas sobre Chrome/Edge CDP (`mcp:smoke` y `release-bug-hunt.ts`).

### Corregido en auditoría y endurecimiento previo a publicación

- Validación del cambio de código de dispositivo (`Settings`) bloqueada si hay una caja abierta en ese equipo.
- Limpieza del token de sincronización en formulario al desactivar sync y protección frente a autoedición de rol/estado propio.
- Ocultamiento de acciones de abono cuando un cliente tiene saldo `0` y refuerzo de unidades enteras en altas/ajustes de inventario.
- Corrección de cálculo de descuento al reducir el carrito por rol en POS, foco en modales con `Enter`, y resiliencia de fechas vacías/inválidas en Historial y Reportes.
- Inclusión de eventos `users.*` en el filtro **Accesos** de `/auditoria`.
- Redirección correcta al panel en `RequirePermission` y cierre limpio de cámara al alternar `BarcodeScanner`.
- Sincronización asíncrona determinística de pruebas E2E en `colmado-mcp-server` y saneamiento de rutas locales en documentación.
- Comparación en tiempo constante (`timingSafeEqual`) para tokens de negocio en `server/store.ts` y bloqueo de `CORS_ORIGIN=*` en `NODE_ENV=production`.
- Documentación Open Source completa bajo licencia **Apache-2.0**, plantillas GitHub y flujo CI.
