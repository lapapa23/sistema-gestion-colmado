# Seguridad

Documento de la version 0.1.0. Describe lo que **si** esta implementado, las
limitaciones aceptadas y lo que debe hacerse antes de un despliegue real.

## Modelo de confianza

- El dispositivo del negocio es la frontera principal: la app funciona local y
  guarda todo en IndexedDB.
- El servidor de sincronizacion es opcional y se autentica con un token por
  negocio.
- El dueno administra usuarios, permisos y ajustes. Gerente y cajero tienen
  permisos limitados.
- No se asume que el cliente sea confiable para **reglas de negocio**: los
  servicios recargan el actor desde la base y recalculan precios, stock y
  descuentos. La UI solo refleja esas reglas.
- No hay datos de tarjetas ni credenciales bancarias: los pagos con tarjeta se
  registran como metodo, no se procesan.

## Controles implementados

### Contrasenas y PIN

- PBKDF2-SHA256 con 210 000 iteraciones y sal aleatoria de 16 bytes.
- El PIN usa PBKDF2-SHA256 con 120 000 iteraciones.
- Comparacion en tiempo constante (`timingSafeEqual`).
- Nunca se guarda la contrasena ni el PIN en texto plano.
- Politica de contrasena: minimo 8 caracteres, al menos una letra y un numero.
- PIN: exactamente 6 digitos.
- Al crear un usuario o restablecer su clave, `mustChangePassword` obliga a
  cambiarla en el siguiente acceso.
- Cambiar la clave exige la clave actual y que la nueva sea distinta.

### Sesion y bloqueo

- Sesion en `sessionStorage` (se pierde al cerrar la pestana), no en
  `localStorage`.
- Vigencia maxima de 12 horas.
- Bloqueo por inactividad configurable (15 minutos por defecto; rango 1–120).
- Bloqueo manual desde el menu de usuario.
- Desbloqueo con PIN o contrasena, verificado contra el hash.
- Tras 5 intentos fallidos la cuenta se bloquea 5 minutos; el contador se
  reinicia al entrar correctamente o al expirar el bloqueo.
- Los intentos fallidos de login y de desbloqueo se auditan.
- Durante el bloqueo no se verifica la clave: no hay oraculo que distinga clave
  correcta de incorrecta y los intentos bloqueados no reinician el castigo.
- El mensaje de error no revela si el usuario existe antes de agotar los
  intentos; superado el limite se informa el bloqueo con los minutos restantes.
- Un usuario marcado como borrado no puede iniciar sesion, desbloquear ni actuar
  como actor de un servicio.

### Autorizacion

- 14 permisos agrupados por rol (`core/security/permissions.ts`).
- La UI oculta rutas y acciones, y los guards bloquean la navegacion.
- **Ademas**, cada servicio vuelve a validar el permiso y recarga el usuario
  activo desde la base antes de escribir (`loadActor` / `freshActor`).
- Un usuario inactivo no tiene permisos.
- El gerente solo puede administrar cajeros; el dueno administra a todos.
- El rol nuevo se valida contra la jerarquia antes de guardar: un gerente no
  puede ascender a nadie (ni a si mismo) a dueno o gerente.
- Crear o editar usuarios exige un rol valido del catalogo; no se aceptan roles
  arbitrarios ni permisos fuera del rol.
- Nadie puede cambiarse su propio rol ni desactivarse.
- No se puede quedar sin al menos un dueno activo.
- Restablecer la clave ajena respeta la jerarquia de roles.
- El PIN es local del dispositivo: no se incluye en el outbox ni en el payload
  de sincronizacion.

### Matriz de permisos

| Permiso | Dueno | Gerente | Cajero |
|---|:---:|:---:|:---:|
| Ver panel | Si | Si | Si |
| Crear ventas | Si | Si | Si |
| Aplicar descuentos | Si (100%) | Si (30%) | Si (5%) |
| Ver historial | Si | Si | Si |
| Ver inventario | Si | Si | Si |
| Administrar inventario | Si | Si | No |
| Ver fiados | Si | Si | Si |
| Gestionar fiados/abonos | Si | Si | Si |
| Abrir/cerrar caja | Si | Si | Si |
| Ver reportes | Si | Si | No |
| Administrar usuarios | Si | Si (solo cajeros) | No |
| Ajustes del negocio/sync | Si | No | No |
| Ver auditoria | Si | No | No |

### Auditoria

Se registran, entre otros: creacion del negocio, login, logout, fallos de login,
creacion/edicion de usuarios, cambios de clave, PIN, ventas, apertura/cierre de
caja, movimientos de caja, ajustes de inventario, abonos y cambios de ajustes.
Cada registro incluye usuario, accion, entidad, detalle, dispositivo y fecha.

### Aislamiento por negocio

- La app maneja un solo negocio por dispositivo.
- El servidor agrupa los datos por `BusinessRecord`; el token identifica un unico
  negocio y `pull` solo devuelve el log de ese negocio.
- El token se guarda hasheado (SHA-256) en el servidor; el valor en claro solo se
  muestra al crearlo.
- El archivo `server/data/sync-store.json` esta ignorado por Git.
- El dueno se fija una sola vez en el servidor (`ownerUserId`). A partir de ahi
  se ignoran todos los upsert y delete dirigidos a ese `entityId`, aunque el
  payload lo intente degradar a gerente o cajero. Al cargar almacenes viejos se
  migra `ownerUserId` desde el primer usuario con rol `owner`.
- El servidor elimina `permissions`, `pinHash`, `pinSalt` y `pinIterations` del
  payload de usuarios. El cliente vuelve a sanear al aplicar el pull: rechaza
  duenos remotos, recalcula permisos desde el rol y conserva el PIN local.
- En un pull normal, a un usuario existente solo se le aceptan nombre, estado y
  credenciales; rol, permisos, username y PIN quedan como estaban.
- Los usuarios nuevos no pueden reutilizar un `username` existente, ni en el
  servidor ni al aplicar el pull.
- `passwordIterations` se acota entre 1 000 y 1 000 000 para evitar hashes
  debiles o un PBKDF2 costoso inyectado por sync.
- Solo el alta inicial (join) importa al dueno y sus hashes, porque la base local
  se limpia antes. El join usa `/api/sync/snapshot`, no el log.
- El log del servidor se conserva con un maximo de 20 000 entradas; el snapshot
  de alta no depende de el.

### Validacion de entrada

- Texto obligatorio con longitud y trim (`requiredText`).
- Usuario: `^[a-z0-9._-]{3,24}$`.
- Telefono: 7–15 digitos.
- Codigo de barras: 4–64 caracteres seguros.
- Montos: enteros no negativos en centavos; el parser acepta formatos humanos.
- Cantidades: hasta 3 decimales; unidad entera para productos por unidad.
- Stock, descuento, abono inicial y efectivo recibido se validan en el servicio.
- El servidor limita el lote a 100 operaciones, el body a 1 MB, cada payload a
  64 KB y valida entidad, IDs, tipo de operacion y fecha ISO.
- La URL de sincronizacion debe usar `https://`; `http://` solo se acepta en
  `localhost`, `127.0.0.1` o `[::1]`. Se rechazan credenciales embebidas en la URL.
- La validacion se aplica al guardar el ajuste, al unirse a un negocio y en cada
  sincronizacion (tambien si la URL viene de `VITE_SYNC_URL`).

### Servidor de sincronizacion

- Token Bearer obligatorio, longitud 16–256 caracteres.
- Comparacion por hash SHA-256 del token en tiempo constante (`timingSafeEqual`).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` y
  `Cache-Control: no-store`.
- CORS configurable por `CORS_ORIGIN` (`NODE_ENV=production` exige definir un
  origen exacto distinto de `*`, salvo `ALLOW_WILDCARD_CORS=1`).
- Escritura atomica del almacen (archivo temporal + `rename`) y cola serializada
  para evitar corrupcion por concurrencia.
- No se expone `x-powered-by`.
- `trust proxy` solo si se activa explicitamente.
- Rate limiting en memoria: 120 peticiones por minuto por IP, con `429` y
  `Retry-After`. Se aplica antes de parsear el body y tambien a peticiones sin
  token, para que un 401 o un 400 repetido no salga gratis.
- `/api/pull` y `/api/sync/snapshot` leen el almacen sin reescribir el archivo;
  solo las escrituras persisten.

### Build y repositorio

- `.env` y `.env.*` ignorados, salvo `.env.example`.
- `server/data/` ignorado.
- Tokens y claves no se incluyen en el repositorio.
- HTTPS es obligatorio en produccion; el token viaja en cada peticion.
- El build inyecta una CSP estricta (`script-src 'self'`, sin scripts inline) y
  el bootstrap de tema vive en `public/theme-boot.js`.
- La CSP del `index.html` es una defensa adicional; `frame-ancestors` no aplica
  en un `meta` y debe enviarse como cabecera del hosting o reverse proxy.

## Riesgos y limitaciones

| Riesgo | Estado | Impacto | Mitigacion |
|---|---|---|---|
| IndexedDB sin cifrado en reposo | Aceptado en v1 | Quien tenga el dispositivo desbloqueado puede leer los datos | Bloqueo del SO, sesion corta, PIN, disco cifrado (BitLocker/FileVault), no compartir el equipo |
| Permisos solo en el cliente | Aceptado en v1 | Un atacante con control del navegador puede saltarse la UI | No hay API de negocio expuesta; el servidor solo sincroniza. Para multi-tenant real, mover autorizacion al backend |
| Token de sync en IndexedDB | Aceptado en v1 | Robo del dispositivo podria extraer el token | HTTPS, rotacion de token, almacenamiento seguro en la envoltura nativa |
| El token es una credencial de confianza | Aceptado en v1 | Quien tenga el token puede sincronizar datos y crear/restablecer usuarios no dueno (la UI no es una frontera contra un cliente modificado) | Tratarlo como secreto de administrador, rotarlo si se filtra, no compartirlo |
| Primer dueno por sync | Aceptado en v1 | Si el token se filtra antes del primer push del dueno, el atacante podria reclamar `ownerUserId` | Configurar sync con el dueno real antes de repartir el token; rotar token si hay duda |
| Crecimiento de registros por negocio | Aceptado en v1 | Un token puede llenar el disco del servidor con productos, clientes o ventas | Cotas por bytes y migracion a PostgreSQL para volumen alto; respaldos y monitoreo de disco |
| Bloqueo de cuenta local | Aceptado en v1 | El contador de intentos no se comparte entre cajas; cada una bloquea por su cuenta | Rate limiting del servidor y claves fuertes; bloqueo compartido en v2 |
| LWW por `updatedAt` | Aceptado | Relojes desfasados o ediciones simultaneas pueden perder un cambio maestro | Sincronizar relojes; ventas y movimientos son append-only |
| Stock absoluto en sync | Aceptado | Dos cajas que venden el mismo producto sin conexion pueden pisar el stock al reconciliar | Revisar inventario tras sync; disenar movimientos incrementales en v2 |
| Abono duplicado offline | Aceptado | El mismo abono capturado en dos cajas puede registrarse dos veces y sobregirar la deuda | Conciliar contra el estado de cuenta; idempotencia por dispositivo en v2 |
| `CORS_ORIGIN=*` en desarrollo | Mitigado en prod | Cualquier origen podría llamar la API en desarrollo local si conoce el token | `NODE_ENV=production` bloquea `*` y exige definir `CORS_ORIGIN` al dominio exacto |
| CSP solo en el HTML | Mitigado parcialmente | La cabecera del hosting tiene prioridad y cubre respuestas que el meta no | Configurar tambien `Content-Security-Policy` en el reverse proxy |
| Dependencias de desarrollo con avisos | Conocido | `npm audit` reporta 3 criticas, 2 altas y 6 moderadas en tooling (`vitest`, `vite-plugin-pwa`/`workbox-build`, etc.) | No se publican en `dist/` (`npm audit --omit=dev` = 0); actualizar toolchain antes de exponer CI a PRs no confiables |
| Sin recuperacion de clave por correo | Diseno | Si se pierde la clave del ultimo dueno, no hay autoservicio | Otro dueno puede restablecerla; mantener respaldo del negocio |
| Auditoria local | Aceptado | Un atacante con el dispositivo puede alterar IndexedDB | Los registros tambien se sincronizan al servidor si esta configurado |
| Service worker con `autoUpdate` | Aceptado | Una version nueva se activa al recargar | Probar builds antes de publicar; el cache se limpia con `cleanupOutdatedCaches` |

## Endurecimiento recomendado antes de produccion

1. **HTTPS obligatorio** en la app y en el servidor de sync. Redirigir HTTP a
   HTTPS y usar HSTS.
2. **CSP** tambien como cabecera del hosting: `default-src 'self'; script-src
   'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
   media-src 'self' blob:; connect-src 'self' https://sync.tu-dominio;
   font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`.
   El build ya inyecta una politica equivalente en el HTML.
3. **CORS exacto**: `CORS_ORIGIN=https://app.tu-dominio` y nunca `*` en
   produccion.
4. **Rate limiting** adicional y timeout en el reverse proxy para `/api/sync/*`
   (la app ya limita a 120 req/min por IP en memoria).
5. **Respaldo diario** de `server/data/sync-store.json` y prueba de restauracion.
6. **Rotacion de token** si se sospecha filtracion: crear negocio nuevo en el
   servidor, conectar la caja principal y volver a unir las demas. No hay comando
   de rotacion in-place en v1.
7. **Bloqueo de dispositivo** y disco cifrado en cajas y PCs.
8. **Actualizar Vitest/Capacitor CLI/Workbox** cuando haya versiones compatibles
   sin avisos; revisar `npm audit` en CI.
9. **Revisar dependencias** antes de agregar plugins de Capacitor o librerias de
   terceros.
10. **No reutilizar el token** entre negocios ni compartirlo por chat/email.

## Checklist de despliegue

- [ ] `npm run typecheck`, `npm test` y `npm run build` en verde.
- [ ] Build publicado en HTTPS con fallback SPA.
- [ ] `CORS_ORIGIN` fijado al dominio real.
- [ ] `Content-Security-Policy` como cabecera en el hosting.
- [ ] Token de sync creado y guardado en un gestor de secretos.
- [ ] Respaldo automatico del archivo del servidor.
- [ ] Relojes de cajas y servidor sincronizados (NTP).
- [ ] Dueno con clave fuerte y PIN configurado.
- [ ] Cajeros creados con clave temporal y `mustChangePassword`.
- [ ] Prueba de venta, fiado, abono y cierre en una caja de prueba.
- [ ] Prueba de restauracion de respaldo.
