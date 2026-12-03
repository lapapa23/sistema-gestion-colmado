# Pruebas y verificacion

## Comandos

```bash
npm run typecheck   # tsc --noEmit
npm test            # Vitest, una pasada
npm run test:watch  # Vitest en watch
npm run build       # typecheck + build + PWA
```

Estado verificado de la version 0.1.0:

| Comando | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm test` | 76 pruebas en 6 archivos, todas en verde |
| `npm run build` | Build correcto; `dist/sw.js` y precache PWA generados |
| `npm run mcp:smoke` | Suite MCP v2 y auditoría E2E en `preview` (12/12) |

## Configuracion de la suite

- `vitest.config.ts`: entorno `node`, aliases del proyecto, `globals: true`.
- `tests/setup.ts`: carga `fake-indexeddb/auto` y usa `webcrypto` de Node.
- `tests/helpers.ts`: `resetDatabase()` limpia tablas dentro de una transaccion
  (no borra la base, para no romper las referencias de Dexie) y
  `seedBusiness()` crea un negocio de prueba.
- `fileParallelism: false` y `singleFork: true`: IndexedDB simulado comparte
  estado global; ejecutar archivos en paralelo producia carreras.
- Timeout de 20 s por prueba y por hook.

## Cobertura por archivo

| Archivo | Pruebas | Que cubre |
|---|---:|---|
| `tests/auth.test.ts` | 16 | Setup, login, bloqueo por intentos en login y desbloqueo, usuario borrado, no revelar usuario, escalada de rol, ultimo dueno, PIN de 6 digitos, PIN fuera del outbox, cambio de clave, aislamiento del negocio |
| `tests/money.test.ts` | 7 | Parser de montos, formato DOP, redondeo de cantidades, subtotal/descuento/costo/ganancia, limites de descuento |
| `tests/permissions.test.ts` | 7 | Matriz de roles, usuario inactivo, limites de descuento, jerarquia de administracion |
| `tests/reports.test.ts` | 4 | Reporte por periodo, panel del dia, exclusion de ventas fuera de rango, abonos de fiado sin ventas nuevas |
| `tests/sales.test.ts` | 20 | Venta efectivo, stock, devuelta, caja, idempotencia, descuentos, fiado, abono inicial, sobrepago, transferencia/tarjeta, cierre, retiros, ajuste de inventario, unidades enteras, bloqueo de cambio de caja abierta |
| `tests/sync.test.ts` | 22 | Merge LWW, append-only, ID de negocio, borrados, cursor, validacion, tokens (`timingSafeEqual`), dueno inmutable y no degradable, username unico, permisos/PIN saneados, HTTPS obligatorio, pull saneado, snapshot de alta, outbox sin servidor/caido/exitoso/401 |
| **Total** | **76** | |

## Que se prueba de verdad

- **Integracion con Dexie**: las pruebas de ventas, caja, fiados y reportes usan
  la base real simulada, no mocks de tablas.
- **Reglas de negocio**: stock insuficiente, efectivo insuficiente, venta sin
  caja, descuento por rol, abono mayor que la deuda, producto por unidad con
  fraccion, cierre con diferencia y retiro mayor al efectivo.
- **Seguridad**: hash no reversible, comparacion de clave, bloqueo tras 5 fallos
  en login y desbloqueo, permisos por rol, jerarquia de roles, inactividad, PIN de
  6 digitos, PIN fuera del outbox, cambio obligatorio.
- **Sync**: merge en servidor y cola del cliente, incluidos fallos de red y 401;
  proteccion del dueno, saneamiento de usuarios, HTTPS y cursor que no pierde
  cambios.

## Pruebas manuales E2E realizadas

Navegador Chromium con build de desarrollo, datos reales en IndexedDB:

1. **Setup**: negocio "Colmado La Esquina", dueno `ana`, caja C1, datos demo.
2. **Caja**: apertura con RD$500; sesion `C1-CAJA-0001`.
3. **POS**: venta en efectivo de arroz por RD$275, ticket `C1-000001`, devuelta
   correcta y descuento de stock.
4. **Historial**: la venta aparece con fecha, cajero, metodo y total; ganancia
   estimada correcta.
5. **Auditoria**: eventos de negocio, login, caja y venta con usuario, dispositivo
   y detalle.
6. **Usuarios**: creacion de `luis` (cajero) con clave temporal y
   `mustChangePassword`.
7. **Login de cajero**: redireccion forzada a `/cambiar-clave`; cambio de clave y
   entrada al panel.
8. **Permisos**: el cajero no ve Auditoria en el menu y `/auditoria` muestra "No
   tienes acceso"; en Ajustes solo ve Seguridad y Apariencia.
9. **Bloqueo**: bloquear pantalla y desbloquear con la clave nueva.
10. **Consola**: sin errores en las paginas recorridas.

Pruebas de la corrida anterior (misma version, datos recreados despues):
fiado con abono inicial, abono posterior, deuda restante, cierre con faltante de
RD$5, reportes y creacion de usuario. Ver `docs/state.md`.

## Como agregar pruebas

1. Usa `resetDatabase()` en `beforeEach` y `seedBusiness()` si necesitas actor.
2. Para ventas, abre caja con `openCashSession(owner, 50000)`.
3. Crea productos con `createProduct` o inserta directo en `db.products` con
   `costCents`/`priceCents` en centavos.
4. Prueba el servicio, no la pagina, salvo que estes verificando UI.
5. Para sync, usa `mergeOperations` y `newBusiness` del servidor; no levantes
   Express en las pruebas unitarias.
6. Evita depender de la hora real: pasa `from`/`to` o usa fechas fijas.
7. No pongas pruebas que compartan estado entre archivos; la suite ya corre en un
   solo fork por una razon.

## CI sugerido

```yaml
- npm ci
- npm run typecheck
- npm test
- npm run build
```

Agrega `npm audit --omit=dev` para vigilar dependencias de produccion. Los avisos
actuales de `npm audit` estan en tooling de desarrollo (Vitest, Capacitor CLI,
Workbox), no en el bundle publicado.

## Nota sobre el arranque en desarrollo

En `npm run dev`, la primera navegacion dura puede tardar varios segundos porque
Vite transforma cientos de modulos bajo demanda. No es el comportamiento del
build de produccion. Medido con `npm run preview` en esta maquina: primer render
~290 ms y service worker activo. Para medir tiempos reales usa `npm run build` y
`npm run preview`; el service worker precachea el shell y las rutas SPA.
