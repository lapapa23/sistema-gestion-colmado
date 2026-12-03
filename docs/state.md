# Estado del proyecto

Fecha: 2026-11-03. Version: 0.1.0 (MVP). Rama de trabajo: `main`.

## Resumen

El MVP esta implementado y verificado en navegador. Cubre el ciclo diario del
colmado: configuracion, usuarios y roles, POS, inventario, fiados, caja,
reportes, auditoria, offline y sincronizacion opcional.

## Implementado

### Base

- [x] Proyecto Vite + React 19 + TypeScript con aliases `@core`, `@shared`,
  `@modules`, `@app`.
- [x] Esquema Dexie con 13 tablas e indices.
- [x] Modelos de dominio y matematica de ventas.
- [x] Utilidades de dinero, fechas, IDs y validacion.
- [x] Tema claro/oscuro/sistema y movimiento reducido.
- [x] PWA con manifest, iconos, service worker y atajos.

### Seguridad y cuentas

- [x] Hash PBKDF2-SHA256 con sal e iteraciones.
- [x] Sesion en `sessionStorage`, expiracion y bloqueo por inactividad.
- [x] Bloqueo por intentos fallidos en login y desbloqueo, sin revelar el estado.
- [x] Roles y 14 permisos; guards de ruta y validacion en servicios.
- [x] Jerarquia de roles validada al crear y editar usuarios.
- [x] PIN de 6 digitos, local y fuera de la sincronizacion.
- [x] Cambio obligatorio de clave temporal.
- [x] Auditoria de acciones.
- [x] Aislamiento por negocio en app y servidor.
- [x] Sanitizacion de usuarios remotos y proteccion del dueno en sync.
- [x] CSP en el build y URL de sync solo por HTTPS (salvo localhost).

### Operacion

- [x] POS con busqueda, escaner, carrito, descuentos y 4 metodos de pago.
- [x] Inventario con ajustes y alertas.
- [x] Fiados con clientes, abonos y estado de cuenta.
- [x] Caja con apertura, movimientos, cierre y diferencia.
- [x] Reportes por periodo y panel.
- [x] Historial de ventas y detalle.
- [x] Ajustes de negocio, usuarios, seguridad, sync y apariencia.
- [x] Pagina de auditoria con filtros.

### Offline y sync

- [x] Outbox idempotente y reintentos.
- [x] Push por lote y pull por cursor.
- [x] LWW para maestros y append-only para movimientos.
- [x] Servidor Express con token hasheado y escritura atomica.
- [x] Rate limiting y pull sin reescritura del almacen.
- [x] Alta de negocio por script.
- [x] Union de dispositivos por token con validacion previa de la URL.

### Calidad

- [x] 76 pruebas automatizadas en 6 archivos.
- [x] Typecheck limpio (`tsc --noEmit`).
- [x] Build de produccion con PWA (`dist/sw.js`).
- [x] Suite QA E2E automatizada en navegador real via `colmado-mcp-server` (`mcp:smoke` y `release-bug-hunt.ts`).
- [x] Documentacion completa y plantillas Open Source listas para GitHub.

## Verificacion

| Comando | Resultado | Evidencia |
|---|---|---|
| `npm run typecheck` | Sin errores | `tsc --noEmit` termino con codigo 0 |
| `npm test` | 76/76 en 6 archivos | Vitest 3.2.7 sin fallos |
| `npm run build` | Correcto | Build completo, `dist/sw.js` y precache PWA; chunks separados `react`, `data`, `icons`, `three` |
| `npm run mcp:smoke` | Superado (12/12) | Validacion MCP v2, venta POS en vivo y QA completo sobre `preview` |
| `release-bug-hunt.ts` | Superado (35/35) | Cobertura E2E de roles, POS, fiados, caja, auditoria, `LockScreen`, PWA y 0 errores CSP/red |
| CSP del build | Presente | `dist/index.html` incluye `Content-Security-Policy` antes de los scripts |

### E2E manual

Datos usados en el navegador (solo IndexedDB local, no estan en el repo):

- Negocio: Colmado La Esquina.
- Dueno: `ana` / `ClaveSegura1`.
- Cajero: `luis` / clave cambiada a `NuevaClave123`.
- Caja: `C1-CAJA-0001`, fondo RD$500, abierta.
- Venta: `C1-000001`, arroz RD$275, efectivo.
- Auditoria: eventos de negocio, login, caja y venta (y despues los de usuarios
  y accesos adicionales).

Flujos verificados: setup, caja, venta, historial, auditoria, creacion de cajero,
login forzado a cambio de clave, restriccion de permisos (menu y URL directa a
`/reportes` y `/auditoria`), bloqueo/desbloqueo y consola sin errores.

En la corrida anterior con datos equivalentes se verificaron ademas: fiado con
abono inicial, abono posterior, deuda restante, cierre con faltante, reportes y
creacion de usuario desde Ajustes.

## Problemas conocidos

| # | Problema | Gravedad | Estado |
|---|---|---|---|
| 1 | La sesion de caja abierta es global por negocio sincronizado; dos cajas simultaneas comparten sesion y la segunda no puede abrir la suya | Alta para multi-caja | Documentado; requiere disenar caja por dispositivo en v2 |
| 2 | LWW puede perder una edicion concurrente del mismo maestro | Media | Aceptado en v1 |
| 3 | IndexedDB y el archivo del servidor no estan cifrados en reposo | Media | Mitigado con bloqueo de dispositivo; documentado |
| 4 | `npm audit` reporta 2 criticas y 11 moderadas en tooling de desarrollo (Vitest, Capacitor CLI, Workbox) | Media en CI | No afecta `dist/`; actualizar toolchain |
| 5 | El bloqueo por intentos fallidos es local de cada dispositivo, no se comparte entre cajas | Media | Documentado; rate limiting del servidor como mitigacion |
| 6 | El token de sync es una credencial de confianza compartida por las cajas | Media | No puede tocar al dueno ni degradar roles existentes; si puede crear usuarios no dueno o restablecer claves, por diseno. Rotarlo si se filtra |
| 7 | El primer dueno se fija con el primer push de sync | Media | Configurar sync con el dueno real antes de repartir el token |
| 8 | El log del servidor se recorta a 20 000 entradas; el join usa snapshot y no depende de el | Baja | Documentado en `docs/offline-sync.md` |
| 9 | Un abono capturado dos veces offline puede sobregirar la deuda | Media | Conciliar estado de cuenta; idempotencia por dispositivo en v2 |
| 10 | El primer arranque en `npm run dev` tarda varios segundos por transformacion de Vite | Baja | Solo desarrollo; en `preview` el primer render fue ~290 ms |
| 11 | No hay exportacion PDF/Excel ni impresion | Fuera de alcance | Fase posterior |
| 12 | No hay rotacion de token in-place | Baja | Recrear negocio y reconectar |

## Pendientes recomendados

### Antes de produccion

1. Resolver la sesion de caja por dispositivo si se van a usar varias cajas
   sincronizadas a la vez.
2. Configurar HTTPS y `Content-Security-Policy` como cabecera, fijar CORS exacto
   y poner rate limiting en el reverse proxy (la app ya limita en origen).
3. Programar respaldo y prueba de restauracion del servidor.
4. Actualizar Vitest/Capacitor CLI/Workbox y revisar `npm audit`.
5. Medir tiempos en `npm run preview` y en un telefono de gama media.

### Fase 2

- NCF, ITBIS, DGII y facturacion electronica.
- Impresion termica y PDF/Excel.
- Anulaciones y notas de credito.
- Proveedores, compras y cuentas por pagar.
- Multi-sucursal.
- Etiquetas, balanzas y perifericos.
- Pagos con tarjeta.

## Como retomar

1. `npm install` si es un clon nuevo.
2. `npm run dev` y abrir `http://localhost:5173`.
3. Para sync: `npm run sync:create -- --name "..."` y `npm run sync:server`.
4. Antes de cambiar codigo: `npm run typecheck && npm test`.
5. Antes de entregar: `npm run build` y revisar `dist/sw.js`.

## Archivos de referencia

- `README.md` — vision general y comandos.
- `docs/architecture.md` — capas, modelo y flujos.
- `docs/security.md` — controles y riesgos.
- `docs/offline-sync.md` — outbox, conflictos y operacion.
- `docs/testing.md` — suite y checklist E2E.
- `docs/phase-scope.md` — alcance v1 y fases excluidas.
- `docs/technology-decision.md` — decision de stack.
