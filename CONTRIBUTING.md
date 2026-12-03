# Guía de Contribución — Colmado

¡Gracias por tu interés en contribuir al **Sistema de Gestión de Colmado**! Este proyecto sigue reglas estrictas de simplicidad arquitectónica, cálculo monetario exacto, idioma español natural (`es-DO`) y seguridad offline-first.

---

## 1. Código de conducta

Al participar en este repositorio aceptas respetar nuestro [Código de Conducta](CODE_OF_CONDUCT.md).

---

## 2. Flujo de trabajo recomendado

1. Haz un *fork* o crea una rama descriptiva desde `main`:
   - `feat/nombre-corto` para funcionalidades.
   - `fix/nombre-corto` para correcciones de errores.
   - `docs/nombre-corto` para documentación.
2. Mantén los cambios enfocados en un solo problema o mejora.
3. Usa mensajes de commit claros en español (preferiblemente imperativos, ej.: `Corregir cálculo de devuelta en carrito vacío`).

---

## 3. Reglas de arquitectura y calidad

Antes de escribir código, revisa [docs/architecture.md](docs/architecture.md) y [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md):

- **Capas estrictas:**
  - `core/` **no** puede importar de `modules/` ni `app/`.
  - `shared/` **no** puede importar de `modules/`.
  - Las páginas UI (`modules/*/pages/*.tsx`) **no** deben duplicar reglas de negocio ni cálculos críticos; deben llamar a los servicios (`modules/*/*.service.ts`).
- **Dinero en centavos:** todos los importes (`priceCents`, `costCents`, `totalCents`, `amountCents`) se calculan y almacenan como enteros en `DOP`. Nunca uses aritmética flotante directa sobre montos.
- **Unidades y cantidades:** los productos con unidad `Unidad` exigen cantidades enteras; los de peso/fracción usan `roundQty` (máximo 3 decimales).
- **Auditoría y outbox:** toda mutación de inventario, ventas, fiados, caja, usuarios o ajustes debe ocurrir dentro de una transacción Dexie junto con su `logAudit(...)` y encolado al `outbox`.
- **Seguridad:** todo servicio debe validar permisos vía `loadActor` / `freshActor`; nunca confíes solo en ocultar un botón en la UI.
- **Idioma:** la interfaz visible, mensajes de error y documentación principal se redactan en español claro y natural adaptado a República Dominicana (`es-DO`).

---

## 4. Verificaciones obligatorias antes del Pull Request

Ejecuta estos comandos desde la raíz del proyecto y confirma que pasen sin errores:

```bash
npm run typecheck
npm test
npm run build
```

Si modificas `colmado-mcp-server/`:

```bash
npm run mcp:build
npm run mcp:smoke
```

Si modificas dependencias:

```bash
npm audit --omit=dev
```

---

## 5. Higiene de privacidad y seguridad en PRs

- **Nunca** incluyas contraseñas reales, tokens, claves API, archivos `.env` ni archivos `server/data/*.json`.
- **Nunca** uses datos reales de negocios o clientes en semillas, capturas o pruebas; usa nombres genéricos y teléfonos del rango `555-01xx`.
- Evita rutas locales absolutas de tu sistema operativo en scripts, configuraciones o documentación.
