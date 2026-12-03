# Guía de Instalación — Colmado

Esta guía explica cómo poner en marcha el **Sistema de Gestión de Colmado** desde una instalación limpia para desarrollo, previsualización de producción, sincronización multi-dispositivo y pruebas automatizadas.

---

## 1. Requisitos del sistema

| Componente | Requisito mínimo | Notas |
|---|---|---|
| **Node.js** | `>= 20.11` | Probado en Node `24.x` con npm incluido |
| **Git** | `>= 2.x` | Para clonar y gestionar el repositorio |
| **Navegador** | Chrome, Edge, Firefox o Safari moderno | Debe soportar `IndexedDB`, WebCrypto y WebGL |
| **Opcional (Capacitor)** | Android Studio / Xcode (macOS) | Solo si vas a generar binarios nativos Android/iOS |
| **Opcional (MCP QA)** | Google Chrome o Microsoft Edge | Para pruebas automatizadas en navegador vivo CDP |

---

## 2. Instalación limpia de la aplicación web / PWA

```bash
# Clonar el repositorio
git clone https://github.com/lapapa23/sistema-gestion-colmado.git
cd sistema-gestion-colmado

# Instalar dependencias exactas desde el lockfile
npm ci

# Validar tipos de TypeScript y pruebas
npm run typecheck
npm test
```

Si vas a generar el build optimizado para producción (incluye inyección de CSP y Service Worker PWA):

```bash
npm run build
npm run preview
```

Abre `http://localhost:4173` para validar el build de producción o `http://localhost:5173` con `npm run dev` en desarrollo.

---

## 3. Instalación del servidor opcional de sincronización (`server/`)

La aplicación web funciona **100% offline sin servidor**. Si deseas compartir datos entre varias cajas:

1. Crea una copia opcional de configuración si necesitas cambiar puerto o ruta del almacén:

   ```bash
   cp .env.example .env
   ```

2. Crea el negocio y guarda el token generado (no se vuelve a mostrar):

   ```bash
   npm run sync:create -- --name "Colmado Mi Negocio"
   ```

3. Inicia el servidor Express:

   ```bash
   npm run sync:server
   ```

4. Conecta tus dispositivos siguiendo [docs/offline-sync.md](offline-sync.md) y recuerda usar **HTTPS** y un `CORS_ORIGIN` exacto en entornos de producción.

---

## 4. Instalación del servidor MCP de pruebas (`colmado-mcp-server/`)

```bash
npm --prefix colmado-mcp-server ci
npm run mcp:build
npm run mcp:smoke
```

El comando `mcp:smoke` valida las 12 herramientas MCP, levanta el build en un perfil limpio de Chromium headless, ejecuta una venta real en `/pos` y corre la suite QA completa sobre `preview`.

---

## 5. Empaquetado nativo con Capacitor (opcional)

```bash
npm run build
npm run cap:add:android   # o npm run cap:add:ios en macOS
npm run cap:sync
```

Las carpetas `android/` e `ios/` se generan localmente y están excluidas en `.gitignore`.

---

## 6. Regeneración de iconos PWA (Windows PowerShell)

Si modificas la identidad visual del SVG base:

```bash
npm run icons
```

Ejecuta `scripts/generate-icons.ps1` sobre Windows (`System.Drawing`) sin dependencias npm adicionales.
