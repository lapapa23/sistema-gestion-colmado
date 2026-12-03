# Decision tecnica: stack multiplataforma

Fecha: 2026-10-31
Estado: aprobada para la version 1

## Requisitos que mandan

- Android, iPhone, Windows y web con la mayor cantidad de codigo compartido.
- Offline real: vender, fiar, abonar y cerrar caja sin internet.
- Rendimiento en celulares de gama media y PCs basicas.
- Escaneo de codigos de barras con camara y con lector USB/Bluetooth (teclado).
- Equipo pequeno, mantenimiento barato, iteracion rapida.
- Fase 2 exigira impresoras termicas Bluetooth, balanzas y pagos: la arquitectura
  debe poder envolverse de forma nativa sin reescribir el producto.

## Opciones evaluadas

| Opcion | Android | iPhone | Windows | Web | Codigo compartido | Offline | Coste de mantener |
|---|---|---|---|---|---|---|---|
| Flutter | Si | Si | Si | Si (Wasm) | ~95% | SQLite/Drift | SDK grande, 2 toolchains nativas |
| React Native + Expo | Si | Si | No nativo | Si (RN Web) | ~80% | SQLite | 3 renderers distintos |
| .NET MAUI | Si | Si | Si | No (Blazor aparte) | ~60% | SQLite | 2 stacks (C# + web) |
| **PWA + React + Capacitor** | **Si** | **Si** | **Si (PWA/Edge)** | **Si** | **~98%** | **IndexedDB + service worker** | **Un solo stack TypeScript** |

Notas de la evaluacion:

- **Flutter** es tecnicamente excelente y seria la eleccion si el equipo ya lo domina.
  En esta maquina no hay SDK de Flutter ni Visual Studio, y montar dos cadenas
  nativas (Android/iOS) para una v1 encarece la entrega sin mejorar nada visible
  para el colmado.
- **React Native + Expo** no cubre Windows de forma nativa y obliga a mantener
  tres renderers. Para formularios, tablas y POS no aporta ventaja.
- **.NET MAUI** no cubre web y separa el codigo en dos mundos.
- **PWA + Capacitor** permite una sola base TypeScript/React, se instala desde el
  navegador en Android, iPhone y Windows, y Capacitor la empaqueta como app nativa
  cuando se necesiten plugins (camara, Bluetooth, biometria) en fases posteriores.

## Decision

**Aplicacion web progresiva (PWA) con React 19 + TypeScript + Vite, offline-first
sobre IndexedDB (Dexie), empaquetable con Capacitor para Android/iOS y ejecutable
como PWA instalada en Windows.**

Piezas:

- UI: React + CSS propio con tokens de diseno (sin framework pesado).
- Estado de datos: Dexie (`useLiveQuery`) para reactividad local.
- Offline: IndexedDB + service worker (Workbox via `vite-plugin-pwa`).
- Sincronizacion: cola de salida (outbox) idempotente + servidor HTTP opcional
  incluido en `server/`.
- Camara: `@zxing/browser`, cargado solo al abrir el escaner.
- Pruebas: Vitest + `fake-indexeddb`.
- Nativo: Capacitor 7 (`android/`, `ios/` se generan con `npx cap add`).

## Por que cumple

- **Un solo codigo** para las cuatro plataformas; el mismo build de `dist/` se
  publica en web, se instala como PWA en Windows y se empaqueta con Capacitor.
- **Offline de verdad**: los datos viven en IndexedDB; el service worker cachea
  la app. Una venta nunca depende de la red.
- **Rendimiento**: bundle pequeño, sin librerias de graficos pesadas, animaciones
  CSS y respeto a `prefers-reduced-motion`.
- **Bajo coste**: sin app stores obligatorias, actualizaciones instantaneas en web
  y PWA; las tiendas quedan como canal opcional con Capacitor.
- **Fase 2 viable**: Bluetooth, impresoras termicas y biometria entran por plugins
  de Capacitor sin tocar la logica de negocio.

## Trade-offs aceptados

- En iOS, el escaneo por camara dentro de Safari/PWA depende de permisos y de la
  version de iOS; el lector USB/Bluetooth y la entrada manual siempre funcionan.
- El cifrado en reposo de IndexedDB no es equivalente al Keychain/Keystore nativo.
  Se mitiga con sesion corta, PIN, bloqueo por inactividad y ausencia de datos
  sensibles innecesarios. En la envoltura nativa se migrara a almacenamiento
  seguro para tokens.
- Windows se cubre como PWA instalada (Edge/Chrome). Si en el futuro se exige
  instalador MSI y acceso a hardware serial, se anade Tauri o Capacitor Desktop
  reutilizando el mismo frontend.
- La sincronizacion multi-dispositivo usa last-write-wins para datos maestros y
  registros append-only para ventas, abonos y movimientos. No es un CRDT; se
  documenta el modelo y sus limites en `docs/offline-sync.md`.

## Cuando cambiar de decision

- Si se necesita facturacion electronica DGII con impresion fiscal certificada,
  Bluetooth intensivo o rendimiento grafico alto: evaluar Flutter o una app nativa
  solo para esos modulos, manteniendo el backend y la logica compartida.
- Si el equipo crece y domina Flutter, la logica de dominio esta aislada en
  `core/` y `modules/*/services`, lo que permite portarla sin rehacer la arquitectura.
