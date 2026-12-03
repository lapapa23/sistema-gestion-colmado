# Offline y sincronizacion

La app esta disenada para vender sin internet. Este documento explica como se
guardan los datos, como viajan entre cajas y que limites tiene la version 0.1.0.

## Resumen

- **Siempre local**: toda escritura va a IndexedDB (Dexie) y la UI responde de
  inmediato. La red nunca bloquea una venta.
- **Cola de salida (outbox)**: cada cambio se encola con un ID unico y se envia
  al servidor cuando hay conexion.
- **Push idempotente**: el servidor acepta operaciones por ID; reenviar no
  duplica ventas ni movimientos.
- **Pull por cursor**: el cliente pide cambios desde la ultima secuencia recibida.
- **Maestros con last-write-wins**: negocio, usuarios, productos, clientes y
  sesiones de caja.
- **Append-only**: ventas, abonos, movimientos de stock, movimientos de caja y
  auditoria. Nunca se sobrescriben ni se borran.
- **Sin servidor tambien funciona**: si no se configura URL/token, la cola queda
  local y el sistema opera igual.

## Donde vive cada dato

| Dato | Tabla | Se sincroniza |
|---|---|---|
| Negocio | `business` | Si (maestro) |
| Usuarios y hashes | `users` | Si (maestro); el PIN nunca sale del dispositivo |
| Productos | `products` | Si (maestro) |
| Clientes | `customers` | Si (maestro) |
| Sesiones de caja | `cashSessions` | Si (maestro) |
| Ventas | `sales` | Si (append-only) |
| Abonos | `creditPayments` | Si (append-only) |
| Movimientos de stock | `stockMovements` | Si (append-only) |
| Movimientos de caja | `cashMovements` | Si (append-only) |
| Auditoria | `auditLogs` | Si (append-only) |
| Cola de salida | `outbox` | No (es local) |
| Contadores | `counters` | No (secuencias por dispositivo) |
| Ajustes | `settings` | No (preferencias del dispositivo) |

## Ciclo de una escritura

```text
Usuario
  │
  ▼
Servicio del modulo (valida permiso, reglas y transaccion Dexie)
  │
  ├──► Tabla de negocio (sale, product, cashMovement...)
  ├──► auditLogs
  └──► outbox (operacion pendiente)
             │
             ▼
      syncNow() cada 45 s, al volver online o al mostrar la app
             │
             ▼
      POST /api/sync/push  ──► servidor valida token y merge
             │
             ▼
      accepted[] ──► se borran esas operaciones de outbox
```

Si el push falla:

- Se incrementan `attempts` y se guarda `lastError` en cada item.
- La cola **no se borra**; se reintenta en el siguiente ciclo.
- Un 401 se reporta como token invalido y la cola queda intacta.

## Formato de la cola

```ts
interface OutboxItem {
  id: string;              // id unico de la operacion
  entity: SyncEntity;      // tabla logica
  entityId: string;        // id del registro
  op: 'upsert' | 'delete';
  payload: unknown;        // registro completo
  createdAt: string;       // ISO
  attempts: number;
  lastError?: string;
}
```

El servidor responde `{ accepted: string[], applied: number }`. El cliente borra
solo los IDs aceptados. Una operacion duplicada o vieja tambien se acepta para
limpiar la cola, aunque no se vuelva a aplicar.

## Push y pull

### Push

- Lote maximo: 100 operaciones.
- Orden: `createdAt` ascendente.
- Cabecera: `Authorization: Bearer <token>`.
- Body: `{ deviceId, operations[] }` (maximo 1 MB; cada payload, 64 KB).
- El servidor valida entidad, IDs, operacion, tamano y fecha; rechaza lotes
  invalidos con 400 y responde 401 si el token no corresponde a ningun negocio.

### Pull

- `GET /api/sync/pull?since=<cursor>&limit=500`.
- El cliente aplica hasta 10 paginas por ciclo.
- El cursor es la ultima `seq` aplicada y se guarda en `settings`.
- Si un registro falla al aplicarse, se detiene esa pagina y el cursor queda en
  el ultimo cambio aplicado; el resto se reintenta en la siguiente sync.
- Un cambio invalido que no se puede aplicar se reintenta, no se salta: asi no
  se pierde silenciosamente.
- El servidor conserva las ultimas 20 000 entradas del log. Un dispositivo que
  lleve mas tiempo sin sincronizar puede ponerse al dia con `pull` normal, pero
  si necesita una copia completa debe reincorporarse con el token: el join usa
  `/api/sync/snapshot`, que no depende del log.

## Reglas de conflicto

### Last-write-wins (maestros)

Entidades: `business`, `users`, `products`, `customers`, `cashSessions`.

- Se compara `updatedAt` (ISO).
- En el servidor, si el registro existente es mas nuevo, la operacion se acepta
  pero no se aplica.
- En el cliente, si el registro local es igual o mas nuevo, no se sobrescribe.
- Empates: el cliente conserva el local; el servidor aplica el entrante. Evitar
  ediciones simultaneas del mismo registro.

Consecuencia: dos personas editando el mismo producto sin conexion pueden perder
una de las dos ediciones. No hay merge por campo ni CRDT en v1.

### Usuarios y dueno

Los usuarios son maestros, pero con reglas adicionales:

- El servidor fija `ownerUserId` con el primer usuario dueno y desde entonces
  ignora cualquier upsert o delete de ese `entityId` (no se puede degradar).
- Un pull normal no crea duenos: solo el alta inicial (join) importa al dueno.
- A un usuario existente se le aceptan nombre, estado y credenciales; su rol,
  username, permisos y PIN no cambian por sync.
- Los permisos de un usuario nuevo se recalculan desde el rol.
- Los `username` son unicos: el servidor y el cliente rechazan duplicados.
- `passwordIterations` se acota entre 1 000 y 1 000 000.
- `permissions`, `pinHash`, `pinSalt` y `pinIterations` se eliminan del payload
  en el servidor y se vuelven a filtrar en el cliente.

### Append-only (movimientos)

Entidades: `sales`, `creditPayments`, `stockMovements`, `cashMovements`,
`auditLogs`.

- Si el registro no existe localmente, se inserta.
- Si ya existe, se ignora.
- Los `delete` de estas entidades se aceptan en el servidor pero no se aplican.
- Las ventas usan `id` generado en el cliente (`clientId` opcional) para que un
  reintento no cree una venta duplicada.

## Identidad y numeracion

- **ID de negocio**: el primer push de `business` fija `businessEntityId` en el
  servidor; los demas dispositivos reciben ese mismo ID.
- **Codigo de caja**: `device.code` (C1, C2...). Se usa para numerar ventas y
  sesiones: `C1-000001`, `C2-000001`, `C1-CAJA-0001`.
- **Contadores**: locales por dispositivo (`counters`), por eso el codigo de caja
  debe ser distinto en cada uno. Si dos cajas usan C1, pueden repetir numero.
- **Ventas**: `clientId` permite idempotencia si la UI reintenta la operacion.

## Alta de un negocio sincronizado

### 1. Crear el negocio en el servidor

```bash
npm run sync:create -- --name "Colmado La Esquina"
```

Imprime el token una sola vez. Guardalo en un gestor de secretos. El servidor
solo almacena su hash SHA-256.

### 2. Configurar la caja principal

1. Crear el negocio en la app (si aun no existe).
2. Ir a **Ajustes > Sincronizacion**.
3. URL: `http://localhost:8787` en local o `https://sync.tu-dominio` en
   produccion. Fuera de localhost la app rechaza `http://`.
4. Pegar el token y sincronizar.
5. Verificar que la cola baja a cero y que el estado dice "Sincronizado".

### 3. Unir otras cajas

En la pantalla inicial, pestana **Conectar**:

- URL del servidor.
- Token del negocio.
- Codigo de caja distinto (C2, C3...).

La app limpia los datos locales de ese dispositivo, descarga el snapshot actual
del negocio (no depende del log) y deja el cursor en la ultima secuencia. Luego
se inicia sesion con un usuario existente.

> No uses "Conectar" en un dispositivo que ya tenga ventas locales: el flujo
> borra los datos locales antes de descargar. Para migrar una caja con datos,
> sincroniza primero esa caja con el servidor.

## Operacion del servidor

```bash
npm run sync:server
```

Variables:

| Variable | Uso | Default |
|---|---|---|
| `SYNC_PORT` / `PORT` | Puerto HTTP | `8787` |
| `SYNC_DATA_FILE` | Archivo JSON de datos | `server/data/sync-store.json` |
| `CORS_ORIGIN` | Origen permitido | `*` |
| `TRUST_PROXY` | `1` si hay reverse proxy | desactivado |

- El almacen se escribe con archivo temporal + `rename` atomico.
- Las escrituras se serializan en una cola para evitar corrupcion.
- El servidor no tiene interfaz de administracion; el alta se hace con el script.
- Rate limiting propio: 120 peticiones por minuto por IP (`429` con
  `Retry-After`), aplicado antes de parsear el body y tambien a peticiones sin
  token. Aun conviene limitar tambien en el reverse proxy.
- `pull` lee el archivo sin reescribirlo; solo `push` persiste cambios.
- El log se recorta a 20 000 entradas por negocio.

### Respaldo

```bash
# Copia simple (deten el servidor o usa una copia consistente)
copy server\data\sync-store.json backups\sync-store-2026-11-02.json
```

Programa un respaldo diario y prueba la restauracion. El archivo contiene todos
los negocios y sus tokens hasheados; tratalo como dato sensible.

### API

| Metodo | Ruta | Auth | Descripcion |
|---|---|---|---|
| GET | `/api/health` | No | Estado del servicio |
| POST | `/api/sync/push` | Bearer | Enviar operaciones |
| GET | `/api/sync/pull?since=&limit=` | Bearer | Recibir cambios |
| GET | `/api/sync/snapshot?offset=&limit=` | Bearer | Estado actual completo para un alta (join) |

Ejemplo de push:

```bash
curl -X POST http://localhost:8787/api/sync/push ^
  -H "Authorization: Bearer <token>" ^
  -H "Content-Type: application/json" ^
  -d "{\"deviceId\":\"dev_123\",\"operations\":[]}"
```

## Limitaciones conocidas de v1

1. **Una sola sesion de caja abierta por negocio sincronizado.** `cashSessions`
   se sincroniza como maestro y `getOpenSession()` busca en toda la base local.
   Si dos cajas sincronizadas trabajan a la vez, la segunda vera la sesion de la
   primera y no podra abrir otra. Para operar varias cajas con arqueos separados,
   usen una caja a la vez o mantengan dispositivos sin sincronizar hasta el
   cierre. Es la limitacion funcional mas importante del MVP.
2. **LWW sin merge por campo.** Dos ediciones concurrentes del mismo maestro
   pueden perder una.
3. **Relojes.** `updatedAt` depende del reloj del dispositivo. Mantengan NTP.
4. **Servidor de archivo unico.** Sirve para una pyme y pocas cajas; no para
   cientos de dispositivos. Migrar a PostgreSQL si crece.
5. **Sin cifrado en reposo** en el servidor ni en IndexedDB.
6. **Sin resolucion automatica de numeros repetidos** si dos cajas comparten
   codigo.
7. **Sin rotacion de token in-place.** Hay que crear un negocio nuevo y reconectar.
8. **La cola no se compacta.** Si un producto se edita 50 veces sin conexion se
   envian 50 upserts (el servidor aplica el ultimo). Es aceptable para el volumen
   de un colmado.
9. **Stock absoluto.** El producto viaja con su stock final; si dos cajas venden
   el mismo producto sin conexion, la ultima escritura puede pisar el descuento
   de la otra. Revisar inventario despues de reconciliar.
10. **Abonos offline duplicados.** El mismo abono capturado en dos cajas puede
    registrarse dos veces y sobregirar la deuda. Conciliar el estado de cuenta.
11. **El bloqueo por intentos es local.** Cada caja bloquea su propia copia del
    usuario; no se comparte por sync.

## Diagnostico rapido

| Sintoma | Causa probable | Que hacer |
|---|---|---|
| "Sincronizacion no configurada" | Falta URL o token | Ajustes > Sincronizacion |
| "Token invalido" (401) | Token incorrecto o negocio borrado | Verificar token; recrear negocio |
| La cola no baja | Servidor caido, CORS o red | Revisar `/api/health`, consola y CORS |
| "No se pudo conectar" | URL incorrecta o HTTP bloqueado | Probar la URL en el navegador |
| Los datos no aparecen en otra caja | No se hizo pull o cursor viejo | Sincronizar ahora; revisar `sync.cursor` |
| Ventas duplicadas | Se genero otro `clientId` | No deberia ocurrir desde la UI; revisar integracion |
| Numeros repetidos | Dos cajas con el mismo codigo | Cambiar `device.code` en Ajustes > Negocio |

## Pruebas de sync

`tests/sync.test.ts` cubre:

- LWW en maestros.
- Append-only en ventas y movimientos.
- Normalizacion del ID de negocio.
- Ignorar borrados append-only.
- Paginacion por cursor.
- Validacion de lotes.
- Tokens hasheados.
- Cola local sin servidor, con servidor caido, con exito y con 401.
- Dueno fijado una sola vez y protegido ante reescritura o borrado.
- Eliminacion de permisos y PIN del payload de usuarios.
- Rechazo de `http://` fuera de localhost y de credenciales en la URL.
- Saneamiento de usuarios en el pull: sin dueno remoto, permisos recalculados,
  sin PIN y sin cambio de rol.
- Snapshot de alta independiente del log y union de un dispositivo nuevo.
