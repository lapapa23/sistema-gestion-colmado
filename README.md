# Colmado — Sistema de Gestión de Colmado

[![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)](#tecnologías-utilizadas)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)](#tecnologías-utilizadas)
[![Vite 7](https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white)](#tecnologías-utilizadas)
[![Dexie IndexedDB](https://img.shields.io/badge/Offline--First-Dexie%20%2F%20IndexedDB-0f7a5a)](#base-de-datos)
[![Pruebas 76/76](https://img.shields.io/badge/Vitest-76%20pruebas-6e9f18?logo=vitest&logoColor=white)](#pruebas)
[![PWA Listo](https://img.shields.io/badge/PWA-Workbox-5a0fc8)](#arquitectura-general)
[![Licencia Apache 2.0](https://img.shields.io/badge/Licencia-Apache--2.0-blue)](LICENSE)

Aplicación web progresiva (**PWA**) **offline-first** para administrar la operación diaria de colmados y comercios minoristas de República Dominicana: punto de venta (POS), control de inventario, cuentas por cobrar (fiados y abonos), cuadre de caja, reportes financieros, roles de usuario y auditoría de seguridad.

> **Estado del proyecto:** versión `0.1.0` verificada en entorno local y servidor MCP E2E sobre build de producción. Las funciones fiscales DGII (NCF, ITBIS, e-CF) e impresión térmica pertenecen a fases posteriores (ver [docs/phase-scope.md](docs/phase-scope.md)).

---

## Índice

1. [Objetivo y problema que resuelve](#objetivo-y-problema-que-resuelve)
2. [Características verificadas](#características-verificadas)
3. [Capturas de pantalla](#capturas-de-pantalla)
4. [Tecnologías utilizadas](#tecnologías-utilizadas)
5. [Arquitectura general](#arquitectura-general)
6. [Requisitos](#requisitos)
7. [Instalación](#instalación)
8. [Configuración](#configuración)
9. [Ejecución](#ejecución)
10. [Estructura de carpetas](#estructura-de-carpetas)
11. [Base de datos](#base-de-datos)
12. [Pruebas](#pruebas)
13. [Seguridad](#seguridad)
14. [Contribuciones](#contribuciones)
15. [Licencia](#licencia)
16. [Créditos](#créditos)

---

## Objetivo y problema que resuelve

### Problema que resuelve

Muchos colmados y pequeños comercios gestionan sus ventas en efectivo, inventario mínimo y libretas de **fiados** de forma manual o en sistemas que dejan de responder cuando falla la conexión a internet. Esto provoca descuadres de caja al final del turno, pérdida de control sobre abonos parciales, roturas de inventario y falta de visibilidad sobre la ganancia real.

### Objetivo

Ofrecer un sistema liviano, responsive e instalable en computadora, tableta o teléfono móvil que:

- Permita **vender y cobrar sin conexión a internet**, persistiendo cada operación al instante en `IndexedDB`.
- Calcule importes en **centavos enteros (`DOP`)** para evitar errores de redondeo flotante.
- Controle permisos y descuentos por rol (**Dueño**, **Gerente**, **Cajero**).
- Mantenga trazabilidad inmutable de ventas, movimientos de inventario, caja, abonos y eventos de seguridad.
- Pueda sincronizarse opcionalmente entre equipos de la misma red o mediante HTTPS cuando haya conectividad.

---

## Características verificadas

| Módulo | Capacidades comprobadas |
|---|---|
| **Punto de Venta (POS)** | Búsqueda por nombre, SKU o código de barras (`Enter` rápido), escaneo por cámara (`@zxing/browser`) o lector USB/Bluetooth, venta por unidad entera o fracción (ej. libras), descuentos con tope por rol, cobro en **Efectivo** (con cálculo de devuelta), **Transferencia**, **Tarjeta** o **Fiado** (con abono inicial opcional). |
| **Inventario** | Alta, edición y desactivación lógica de productos; SKU automático opcional, validación de código de barras único entre productos activos, costo y precio en DOP, stock mínimo, alertas visuales de reposición, ajustes auditados de entrada/salida/fijar y bitácora de movimientos. |
| **Fiados y clientes** | Cartera de clientes, estado de cuenta cronológico (cargos, abonos y saldo pendiente), abonos parciales o totales (*Pagar todo*) con ingreso automático a caja cuando es efectivo, y bloqueo para impedir desactivar clientes con deuda activa. |
| **Caja** | Apertura con fondo inicial por código de caja (`C1`, `C2`...), registro de entradas y retiros con motivo y validación de saldo disponible, cierre con efectivo contado, cálculo de diferencia (faltante/sobrante) e historial de sesiones. |
| **Panel y reportes** | Resumen diario, gráfico de últimos 7 días, ticket promedio, costo, ganancia estimada, desglose por método de pago, productos más vendidos, stock bajo y cuentas por cobrar por rango de fechas. |
| **Seguridad y acceso** | PBKDF2-SHA256 (`210 000` iteraciones para contraseña, `120 000` para PIN de 6 dígitos), sesión en `sessionStorage` (`12 h`), bloqueo manual y por inactividad, bloqueo por `5` intentos fallidos (`5 min`), cambio obligatorio de clave temporal y auditoría filtrable en `/auditoria`. |
| **PWA, 3D y Multiplataforma** | Escena WebGL interactiva (`three`) en pantalla de acceso y widgets del panel, tema Claro/Oscuro/Sistema, soporte `prefers-reduced-motion`, Service Worker Workbox (`vite-plugin-pwa`) y configuración lista para Capacitor 7 (`Android`/`iOS`). |
| **Servidor Sync + QA MCP** | Servidor Express 5 opcional con almacenamiento JSON atómico, tokens SHA-256 y mezcla LWW/append-only (`server/`). Incluye además `colmado-mcp-server/` para inspección viva y pruebas E2E automatizadas vía Chromium CDP. |

### Alcance excluido en `v0.1.0`

No incluye comprobantes fiscales **NCF**, cálculo/declaración **ITBIS**, facturación electrónica **DGII (e-CF)**, impresión térmica, exportación a PDF/Excel ni anulaciones/notas de crédito. Ver detalle completo en [docs/phase-scope.md](docs/phase-scope.md).

---

## Capturas de pantalla

Todas las capturas provienen del build de producción ejecutado con datos ficticios de demostración (`Colmado La Esquina`).

| Acceso con escena 3D (`/login`) | Panel principal (`/`) |
|---|---|
| ![Pantalla de inicio de sesión](docs/screenshots/inicio-sesion.png) | ![Panel principal](docs/screenshots/panel-principal.png) |

| Punto de venta en escritorio (`/pos`) | Punto de venta en móvil (`390x844`) |
|---|---|
| ![Punto de venta escritorio](docs/screenshots/punto-de-venta.png) | ![Punto de venta móvil](docs/screenshots/pos-movil.png) |

---

## Tecnologías utilizadas

| Capa | Tecnología y versión declarada | Propósito |
|---|---|---|
| **Interfaz Web** | `react` `^19.1.0`, `react-dom` `^19.1.0`, `react-router-dom` `^7.6.0` | SPA declarativa, enrutamiento y vistas responsivas |
| **Lenguaje** | `typescript` `^5.8.3` | Tipado estricto y verificación previa al build (`tsc --noEmit`) |
| **Bundler & PWA** | `vite` `^7.0.0`, `vite-plugin-pwa` `^1.3.0` | Empaquetado modular, inyección CSP en build y Service Worker Workbox |
| **Base local** | `dexie` `^4.0.11`, `dexie-react-hooks` `^1.1.7` | Persistencia `IndexedDB` con transacciones ACID locales y `useLiveQuery` |
| **Gráficos 3D e Iconos** | `three` `^0.187.0`, `lucide-react` `^0.511.0`, `@fontsource-variable/manrope` `^5.2.5` | Escenas WebGL ligeras, iconografía y fuente local sin dependencias externas |
| **Código de barras** | `@zxing/browser` `^0.1.5`, `@zxing/library` `^0.21.3` | Lectura por cámara (carga diferida bajo demanda) |
| **Criptografía** | `@noble/hashes` `^2.4.0` + WebCrypto | PBKDF2-SHA256 consistente entre navegador y entorno de pruebas |
| **Sincronización (opcional)** | `express` `^5.1.0`, `cors` `^2.8.5`, `tsx` `^4.19.4` | API REST `/api/health`, `/api/sync/push`, `/api/sync/pull`, `/api/sync/snapshot` |
| **Empaquetado nativo** | `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios` `^7.2.0` | Contenedor nativo Android/iOS reutilizando `dist/` |
| **Pruebas y QA MCP** | `vitest` `^3.2.0`, `fake-indexeddb` `^6.0.1`, `@modelcontextprotocol/server` `^2.3.1` | Suite de integración sin mocks de tablas + QA en vivo sobre Chrome/Edge CDP |

---

## Arquitectura general

```text
  app/ (Arranque, Router, Guards, Shell)
    │
    ▼
  modules/ (Dominios: auth, sales, inventory, credit, cash-closing, reports, dashboard, settings, audit)
    │
    ├───────────────► shared/ (Modelos compartidos, sale-math, componentes UI y Three.js)
    │                    │
    ▼                    ▼
  core/ (Dexie IndexedDB, PBKDF2, permisos, auditoría, motor sync, tema, utilidades)
```

**Regla estricta de dependencias:** `core/` no importa desde `modules/` ni `app/`; `shared/` no importa desde `modules/`; las páginas delegan todas las validaciones críticas y cálculos monetarios en los servicios dentro de `modules/*/*.service.ts`.

Documentación técnica detallada: [docs/architecture.md](docs/architecture.md) · [docs/technology-decision.md](docs/technology-decision.md) · [docs/offline-sync.md](docs/offline-sync.md).

---

## Requisitos

- **Node.js `>= 20.11`** (probado con Node `24.x`) y **npm**.
- Navegador moderno con soporte para `IndexedDB`, WebCrypto y WebGL (Chrome, Edge, Safari o Firefox).
- **Opcional para Android/iOS:** Android Studio o Xcode (para `Capacitor`).
- **Opcional para QA MCP en vivo:** Google Chrome o Microsoft Edge instalado localmente.

---

## Instalación

```bash
# 1. Clonar el repositorio
git clone https://github.com/lapapa23/sistema-gestion-colmado.git
cd sistema-gestion-colmado

# 2. Instalar dependencias principales
npm install

# 3. Verificar tipos y pruebas en limpio
npm run typecheck
npm test
```

Si vas a usar también el servidor MCP de auditoría QA (`colmado-mcp-server/`):

```bash
npm --prefix colmado-mcp-server install
npm run mcp:build
```

Consulta la guía ampliada en [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Configuración

El sistema **no requiere `.env`** para funcionar de manera local e independiente. Si deseas configurar puertos o el servidor opcional de sincronización:

```bash
cp .env.example .env
```

Variables disponibles en [`.env.example`](.env.example):

| Variable | Valor de ejemplo | Uso |
|---|---|---|
| `VITE_SYNC_URL` | `http://localhost:8787` | URL por defecto precargada en el cliente (en producción usar `https://`) |
| `SYNC_PORT` | `8787` | Puerto HTTP del servidor de sincronización (`server/index.ts`) |
| `SYNC_DATA_FILE` | `server/data/sync-store.json` | Ruta del almacén JSON atómico (ignorado por Git) |
| `CORS_ORIGIN` | `http://localhost:5173` | Origen permitido por CORS (en producción fija el dominio HTTPS exacto) |
| `TRUST_PROXY` | `0` | Cambiar a `1` solo detrás de un proxy inverso de confianza para rate limiting por IP |

---

## Ejecución

| Acción | Comando | Descripción |
|---|---|---|
| Desarrollo | `npm run dev` | Levanta Vite en `http://localhost:5173` |
| Compilar producción | `npm run build` | Ejecuta `tsc --noEmit`, inyecta CSP y genera `dist/` + Service Worker |
| Previsualizar build | `npm run preview` | Sirve `dist/` con CSP y PWA en `http://localhost:4173` |
| Crear negocio en sync | `npm run sync:create -- --name "Mi Colmado"` | Genera clave de negocio y token Bearer único |
| Servidor sync | `npm run sync:server` | Inicia la API Express en `SYNC_PORT` (`8787`) |
| Capacitor Android/iOS | `npm run cap:add:android` / `npm run cap:sync` | Empaqueta `dist/` en proyecto nativo |
| Servidor MCP QA | `npm run mcp:build && npm run mcp:start` | Inicia `colmado-mcp-server` por `stdio` (`npm run mcp:http` para HTTP) |

---

## Estructura de carpetas

```text
sistema-gestion-colmado/
├── app/                     # Punto de entrada React, router, guards RBAC y AppShell
├── core/                    # Config, Dexie (13 tablas), seed demo, seguridad, sync-engine, tema y utilidades
├── modules/                 # Módulos de dominio: audit, auth, cash-closing, credit, dashboard, inventory, reports, sales, settings
├── shared/                  # Modelos globales (types, sale-math) y componentes UI (Modal, BarcodeScanner, Three.js)
├── server/                  # Servidor HTTP opcional de sincronización (Express 5 + JSON atómico)
├── styles/                  # Tokens CSS, temas claro/oscuro y hojas de layout/POS
├── public/                  # Favicon SVG, iconos PWA y theme-boot.js (sin inline scripts)
├── scripts/                 # Generación local de iconos PWA desde SVG (PowerShell)
├── tests/                   # Pruebas unitarias y de integración con fake-indexeddb
├── colmado-mcp-server/      # Servidor MCP v2 para pruebas automatizadas en navegador real vía CDP
├── docs/                    # Arquitectura, seguridad, sync offline, instalación, desarrollo y capturas
└── .github/                 # Plantillas de issues/PR, Dependabot y flujo CI con permisos mínimos
```

---

## Base de datos

La aplicación utiliza **Dexie 4** sobre `IndexedDB` (`colmado-db`) con **13 object stores**:

- **Maestros sincronizables (Last-Write-Wins con borrado lógico `deleted: true`):** `business`, `users`, `products`, `customers`, `cashSessions`.
- **Registros append-only (inmutables):** `sales`, `creditPayments`, `stockMovements`, `cashMovements`, `auditLogs`.
- **Estado estrictamente local del dispositivo:** `outbox`, `counters`, `settings`.

Todos los montos monetarios se guardan como enteros en centavos (`priceCents`, `costCents`, `totalCents`, `amountCents`) y el código de cada caja (`C1`, `C2`, ...) separa secuencias de tickets y cierres. En el servidor opcional (`server/store.ts`), la persistencia usa archivo JSON con escritura atómica (`temp` + `rename`) y cola serializada, ignorando `server/data/` en Git.

---

## Pruebas

```bash
# Verificación estática de tipos
npm run typecheck

# Suite unitaria y de integración (76 pruebas en 6 archivos)
npm test

# Build de producción + PWA + inyección CSP
npm run build

# Smoke test extremo a extremo con navegador real (requiere mcp:build previo)
npm run mcp:build
npm run mcp:smoke
```

Cobertura verificada de la suite actual (**76 pruebas en 6 archivos**):

- `tests/sales.test.ts` (`20`) · `tests/sync.test.ts` (`22`) · `tests/auth.test.ts` (`16`) · `tests/money.test.ts` (`7`) · `tests/permissions.test.ts` (`7`) · `tests/reports.test.ts` (`4`).
- Auditoría de vulnerabilidades en dependencias de producción (`npm audit --omit=dev`): **0 vulnerabilidades**.

Más detalles en [docs/testing.md](docs/testing.md) y [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

---

## Seguridad

- Contraseñas y PIN cifrados mediante **PBKDF2-SHA256** con sal aleatoria y comparación constante (`timingSafeEqual`).
- El PIN del dispositivo no entra en la cola `outbox` ni se sincroniza entre cajas.
- Cada servicio revalida permisos y recarga el actor activo desde la base local antes de mutar registros.
- En el build de producción, Vite inyecta una política **CSP estricta** (`script-src 'self'`, `object` ausente, `base-uri 'self'`) y el rechazo automático de URLs de sincronización `http://` fuera de `localhost`/`127.0.0.1`/`[::1]`.
- Revisa las limitaciones conocidas (sin cifrado en reposo en `IndexedDB` en v1, alcance del token compartido de sync, avisos actuales de `npm audit` en tooling de desarrollo) en [SECURITY.md](SECURITY.md) y [docs/security.md](docs/security.md).

---

## Contribuciones

Las contribuciones son bienvenidas. Antes de abrir un *Pull Request*:

1. Lee la guía en [CONTRIBUTING.md](CONTRIBUTING.md) y el [Código de Conducta](CODE_OF_CONDUCT.md).
2. Verifica `npm run typecheck`, `npm test` y `npm run build` sin errores.
3. No incluyas claves reales, archivos `.env`, datos de clientes reales ni bases de datos locales (`server/data/`).

---

## Licencia

Distribuido bajo la licencia **Apache License 2.0** (`Copyright 2026 lapapa23`). Consulta el texto completo en [LICENSE](LICENSE).

---

## Créditos

- Diseñado y construido sobre software libre del ecosistema **React**, **Vite**, **Dexie**, **Three.js**, **ZXing**, **Noble Hashes**, **Express**, **Capacitor**, **Vitest**, **Lucide** y **Manrope Fontsource**.
- Especificación MCP implementada con el SDK oficial **Model Context Protocol** (`@modelcontextprotocol/server`).
