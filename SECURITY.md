# Política de Seguridad — Colmado

La seguridad y la integridad de las operaciones comerciales son prioridad en este proyecto. Para el detalle técnico completo del modelo de amenazas y controles implementados, consulta también [docs/security.md](docs/security.md).

---

## Versiones soportadas

| Versión | Estado | Soporte de seguridad |
|---|---|---|
| `0.1.x` (`main`) | Activa | Sí |

---

## Cómo reportar una vulnerabilidad

**No publiques vulnerabilidades ni pruebas de concepto explotables en Issues públicos.**

Cuando el repositorio esté publicado en GitHub:

1. Abre un reporte privado en [Security Advisories](https://github.com/lapapa23/sistema-gestion-colmado/security/advisories/new) (o pestaña **Security** $\rightarrow$ **Report a vulnerability**).
2. Incluye:
   - Descripción clara del problema y módulo afectado (`auth`, `sync-engine`, `server/`, `sales`, CSP, etc.).
   - Pasos reproducibles o escenario de prueba con datos ficticios.
   - Impacto estimado (pérdida de datos, escalada de privilegios, inyección, fuga de token, etc.).

---

## Alcance y límites conocidos de `v0.1.0`

Antes de reportar o desplegar en producción, ten en cuenta las características diseñadas y documentadas en [docs/security.md](docs/security.md):

1. **Almacenamiento local (`IndexedDB`):** en la versión web/PWA los datos residen en el navegador sin cifrado a nivel de registro. Se mitiga mediante bloqueo manual/por inactividad, expiración de sesión (`12 h`), bloqueo por `5` intentos fallidos y cifrado de disco del sistema operativo.
2. **Permisos en cliente sin backend de negocio:** en modo local la aplicación valida roles en sus servicios, pero un usuario con control físico total y herramientas de desarrollo sobre ese navegador puede inspeccionar `IndexedDB`.
3. **Token de sincronización:** identifica y autoriza a un negocio completo frente al servidor `server/`. Debe tratarse como credencial administrativa, enviarse únicamente sobre `https://` en producción y no compartirse con cajeros no autorizados.
4. **Dependencias de desarrollo (`npm audit`):** existen avisos conocidos en herramientas de desarrollo (`vitest`, `vite-plugin-pwa`/`workbox-build`, etc.) que no se incluyen en el bundle `dist/` ni afectan el runtime (`npm audit --omit=dev` reporta `0` vulnerabilidades).

---

## Recomendaciones mínimas para producción

- Servir siempre bajo **HTTPS** tanto la PWA como el servidor de sincronización opcional.
- Configurar `Content-Security-Policy` (incluyendo `frame-ancestors 'none'`) como cabecera HTTP en el servidor web o reverse proxy.
- Fijar `CORS_ORIGIN` al dominio exacto de la aplicación en producción (evitar `*`).
- Realizar respaldos cifrados periódicos de `server/data/sync-store.json` y probar su restauración.
- Limpiar cualquier negocio de prueba antes de operar datos reales.
