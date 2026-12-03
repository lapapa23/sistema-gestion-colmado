import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "worker-src 'self' blob:",
  // frame-ancestors no funciona en un meta: debe ir como cabecera del hosting.
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/**
 * La CSP se inyecta solo en el build: el servidor de desarrollo de Vite usa
 * scripts inline para el refresh y una politica estricta romperia el HMR.
 */
function cspPlugin(): Plugin {
  return {
    name: 'colmado-csp',
    apply: 'build',
    transformIndexHtml(html) {
      // Debe ir antes de cualquier script: un meta CSP solo aplica a lo que
      // se carga despues de leerlo.
      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`,
      );
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    cspPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Colmado - Gestión inteligente',
        short_name: 'Colmado',
        description:
          'Punto de venta, inventario, fiados y cierre de caja para colmados dominicanos. Funciona sin internet.',
        lang: 'es-DO',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#0f7a5a',
        background_color: '#f4f6f2',
        categories: ['business', 'productivity', 'finance'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Nueva venta',
            short_name: 'Vender',
            url: '/pos',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
          {
            name: 'Cierre de caja',
            short_name: 'Caja',
            url: '/caja',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,ico,webmanifest}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'core'),
      '@shared': path.resolve(__dirname, 'shared'),
      '@modules': path.resolve(__dirname, 'modules'),
      '@app': path.resolve(__dirname, 'app'),
    },
  },
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: ['**/.*/**', '**/node_modules/**', '**/dist/**'],
    },
  },
  preview: {
    port: 4173,
    host: true,
  },
  build: {
    rollupOptions: {
      output: {
        // Separa las dependencias estables para que el navegador las cachee
        // entre despliegues y el chunk principal quede mas pequeno.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          data: ['dexie', 'dexie-react-hooks'],
          icons: ['lucide-react'],
          three: ['three'],
        },
      },
    },
  },
});
