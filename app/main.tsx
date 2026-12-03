import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/manrope';
import '../styles/index.css';
import { App } from './App';

registerSW({
  immediate: true,
  onOfflineReady() {
    console.info('Colmado listo para funcionar sin internet.');
  },
  onNeedRefresh() {
    console.info('Hay una versión nueva de Colmado disponible.');
  },
});

const container = document.getElementById('root');
if (!container) throw new Error('No se encontró el nodo raíz.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
