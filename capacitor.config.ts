import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Envoltura nativa para Android e iOS.
 * La app web es la misma; Capacitor solo empaqueta el build de Vite.
 *
 *   npm run build
 *   npx cap add android
 *   npx cap add ios
 *   npx cap sync
 */
const config: CapacitorConfig = {
  appId: 'do.colmado.app',
  appName: 'Colmado',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'automatic',
  },
};

export default config;
