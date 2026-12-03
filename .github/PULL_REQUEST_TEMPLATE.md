## Descripción del cambio

Resume claramente qué problema resuelve este Pull Request o qué funcionalidad añade.

## Tipo de cambio

- [ ] Corrección de error (`fix`)
- [ ] Nueva funcionalidad (`feat`)
- [ ] Documentación (`docs`)
- [ ] Seguridad o pruebas (`security` / `test`)
- [ ] Mantenimiento / Refactor (`chore`)

## Lista de verificación obligatoria

- [ ] `npm run typecheck` pasa sin errores
- [ ] `npm test` pasa todas las pruebas (`vitest run`)
- [ ] `npm run build` genera `dist/` correctamente
- [ ] Si se tocó `colmado-mcp-server/`, `npm run mcp:build` y `npm run mcp:smoke` pasan
- [ ] Se respetó la regla de capas (`core/` no importa de `modules/` ni `app/`)
- [ ] Los importes monetarios usan centavos enteros
- [ ] Confirmado que **no** se incluyen secretos, tokens, `.env`, rutas personales ni datos reales
