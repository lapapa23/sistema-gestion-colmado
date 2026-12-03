# colmado-mcp-server

Servidor **Model Context Protocol (MCP v2)** para probar, inspeccionar y auditar la aplicación web **Colmado** en tiempo real sobre Chromium/Edge (CDP) y Vite (`dev` o `preview`).

## Herramientas incluidas

| Herramienta | Función |
|---|---|
| `colmado_start_app` | Inicia `vite dev` o `vite preview` (o se adjunta a `attach_url`) y conecta Chromium con WebGL y captura CDP en vivo (`headless: false` permite ver la ejecución en pantalla). |
| `colmado_stop_app` | Cierra navegador y servidor iniciados por el MCP. |
| `colmado_get_status` | Estado en tiempo real de servidor, URL LAN/local, navegador, viewport y contadores de errores. |
| `colmado_get_logs` | Consulta paginada de errores de consola, excepciones JS, violaciones CSP, respuestas HTTP `>= 400` y logs de Vite. |
| `colmado_run_checks` | Ejecuta `typecheck`, `test` (Vitest) y/o `build` en la raíz del proyecto. |
| `colmado_navigate` | Navega a cualquier ruta (`/setup`, `/login`, `/pos`, `/inventario`, `/fiados`, `/caja`, `/reportes`, `/ajustes`, `/auditoria`) e informa errores nuevos. |
| `colmado_inspect_page` | Inspecciona la vista activa: tipo de pantalla, tema, caja abierta, carrito, canvas 3D, overflow responsive y botones/campos visibles. |
| `colmado_interact` | Clic por texto o selector, escritura con eventos React, pulsación de teclas y cambio de viewport (`desktop`, `laptop`, `tablet_landscape`, `tablet`, `mobile`). |
| `colmado_take_screenshot` | Guarda captura PNG en `.mcp-screenshots/` (y opcionalmente la devuelve como imagen MCP). |
| `colmado_seed_and_login` | Ejecuta onboarding `/setup` con datos demo/personalizados, inicio de sesión o cierre de sesión. |
| `colmado_run_pos_sale_test` | Prueba completa en vivo de apertura de caja + venta en `/pos` con cantidad y descuento. |
| `colmado_run_full_qa_suite` | Ejecuta la auditoría E2E integral (Setup, 3D WebGL, Caja, POS, Fiados, Inventario, Viewports, 0 errores). |

## Recursos y Prompts

- `colmado://status` — Estado en vivo JSON.
- `colmado://routes` — Mapa de rutas disponibles.
- `colmado://logs/recent` — Últimos 100 eventos de consola/red/servidor.
- Prompt `colmado_qa_audit` — Guía rápida de inspección según enfoque (`completa`, `rapida`, `responsive`, `seguridad`).

## Compilar y verificar

Desde la raíz del proyecto:

```bash
npm run mcp:build
npm run mcp:smoke
```

## Conectar en Antigravity / Claude Desktop / OpenCode (stdio)

Primero compila el servidor con `npm run mcp:build` y reemplaza `<RUTA_AL_REPOSITORIO>` por la ruta local donde clonaste el proyecto:

```json
{
  "mcpServers": {
    "colmado-qa": {
      "command": "node",
      "args": ["<RUTA_AL_REPOSITORIO>/colmado-mcp-server/dist/index.js"],
      "env": {
        "COLMADO_ROOT": "<RUTA_AL_REPOSITORIO>"
      }
    }
  }
}
```

## Modo Streamable HTTP local

```bash
npm run mcp:http
```

Expone `http://127.0.0.1:3100/mcp` (variables opcionales: `PORT`, `MCP_HOST`, `MCP_AUTH_TOKEN`).
