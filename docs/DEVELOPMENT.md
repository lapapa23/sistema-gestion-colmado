# Guía de Desarrollo — Colmado

Documento técnico para desarrolladores que mantienen o extienden el **Sistema de Gestión de Colmado**. Complementa [docs/architecture.md](architecture.md) y [docs/testing.md](testing.md).

---

## 1. Mapa de módulos y regla de dependencias

```text
app/ ──► modules/ ──► shared/ ──► core/
```

- `core/`: base de datos Dexie (`db.ts`), criptografía PBKDF2 (`crypto.ts`), matriz RBAC (`permissions.ts`), sesión (`session.ts`), auditoría (`audit.ts`), motor de sincronización (`sync-engine.ts`), tema (`ThemeProvider.tsx`) y utilidades puras (`money.ts`, `date.ts`, `validation.ts`, `id.ts`). **Nunca importa desde `modules/` ni `app/`.**
- `shared/`: tipos globales (`models/types.ts`), matemática de ventas (`models/sale-math.ts`) y componentes reutilizables (`Modal`, `Button`, `FormField`, `SearchInput`, `BarcodeScanner`, `ThreeHeroCanvas`, `ThreeCoinWidget`). **Nunca importa desde `modules/`.**
- `modules/`: cada dominio encapsula su servicio transaccional (`*.service.ts`) y páginas (`pages/*.tsx`):
  - `auth`, `sales`, `inventory`, `credit`, `cash-closing`, `reports`, `dashboard`, `settings`, `audit`.
- `app/`: router (`router.tsx`), protección de acceso (`guards.tsx`), shell visual (`shell/AppShell.tsx`) y definición de menú (`shell/nav.ts`).

Aliases configurados en [tsconfig.json](../tsconfig.json), [vite.config.ts](../vite.config.ts) y [vitest.config.ts](../vitest.config.ts):
`@core/*`, `@shared/*`, `@modules/*`, `@app/*`.

---

## 2. Convenciones críticas de código

1. **Importes en centavos enteros:** usa siempre `parseMoneyToCents` y `formatMoney` de `@core/utils/money`. No almacenes precios ni saldos en decimales flotantes.
2. **Transacciones Dexie:** envuelve mutaciones multi-tabla con `db.transaction('rw', [...], async () => { ... })`. Resuelve preferencias locales (como `getDeviceCode()`) antes de abrir la transacción si no forman parte de las tablas bloqueadas.
3. **Actor y permisos:** valida permisos dentro del servicio llamando a `loadActor` / `freshActor` antes de escribir.
4. **Inmutabilidad:** nunca edites ni borres registros de `sales`, `creditPayments`, `stockMovements`, `cashMovements` ni `auditLogs`. Para catálogos maestros (`products`, `customers`, `users`) usa borrado lógico (`deleted: true`, `active: false`).
5. **Escenas 3D y movimiento reducido:** `ThreeHeroCanvas` y `ThreeCoinWidget` respetan el atributo `data-motion="reduced"` y `prefers-reduced-motion`, deteniendo su bucle de animación cuando el usuario prefiere menos movimiento.

---

## 3. Flujo de trabajo con el servidor MCP QA

Además de Vitest (`tests/`), el proyecto incluye `colmado-mcp-server/` para verificar la interfaz real en Chromium headless:

```bash
# Compilar cambios en el servidor MCP
npm run mcp:build

# Ejecutar smoke test y suite QA (12/12 en preview)
npm run mcp:smoke

# Ejecutar cacería de bugs E2E completa contra build preview
npm run build
npm --prefix colmado-mcp-server exec -- tsx colmado-mcp-server/scripts/release-bug-hunt.ts
```

Para conectarlo como servidor MCP externo por `stdio` o Streamable HTTP (`npm run mcp:http`), revisa [colmado-mcp-server/README.md](../colmado-mcp-server/README.md).

---

## 4. Lista rápida antes de abrir un Pull Request

1. `npm run typecheck` termina con código `0`.
2. `npm test` pasa todas las pruebas sin advertencias nuevas.
3. `npm run build` genera `dist/` sin errores.
4. No quedan archivos `.mcp-screenshots/`, `.env` locales ni datos de prueba en `server/data/`.
5. La documentación relevante en `docs/` o `README.md` se actualiza si cambiaste contratos, rutas o scripts.
