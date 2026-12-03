import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHARACTER_LIMIT = 25_000;
export const DEFAULT_DEV_PORT = 5173;
export const DEFAULT_PREVIEW_PORT = 4173;
export const DEFAULT_CDP_PORT = 9224;
export const DEFAULT_HTTP_MCP_PORT = 3100;

export enum ResponseFormat {
  MARKDOWN = 'markdown',
  JSON = 'json',
}

export type AppMode = 'dev' | 'preview';

export const VIEWPORT_PRESETS = {
  desktop: { width: 1440, height: 900, mobile: false, label: 'Escritorio (1440x900)' },
  laptop: { width: 1280, height: 800, mobile: false, label: 'Portátil (1280x800)' },
  tablet_landscape: { width: 1040, height: 768, mobile: true, label: 'Tablet apaisada (1040x768)' },
  tablet: { width: 768, height: 1024, mobile: true, label: 'Tablet (768x1024)' },
  mobile: { width: 390, height: 844, mobile: true, label: 'Móvil (390x844)' },
} as const;

export const COLMADO_ROUTES = [
  { path: '/', label: 'Panel principal', description: 'Resumen diario, caja, ventas recientes y métricas' },
  { path: '/setup', label: 'Configuración inicial', description: 'Crear negocio nuevo o conectar dispositivo a uno existente' },
  { path: '/login', label: 'Inicio de sesión', description: 'Acceso de dueño, gerente o cajero' },
  { path: '/cambiar-clave', label: 'Cambiar clave', description: 'Cambio obligatorio u opcional de contraseña' },
  { path: '/pos', label: 'Punto de venta', description: 'Catálogo táctil, carrito, escáner, descuentos y cobro' },
  { path: '/historial', label: 'Historial de ventas', description: 'Listado filtrable por fecha, método y recibo detallado' },
  { path: '/inventario', label: 'Inventario', description: 'Productos, categorías, ajustes de stock y movimientos' },
  { path: '/fiados', label: 'Fiados y clientes', description: 'Cuentas por cobrar, estado de cuenta y abonos' },
  { path: '/caja', label: 'Caja', description: 'Apertura, entradas/retiros, arqueo y cierres históricos' },
  { path: '/reportes', label: 'Reportes', description: 'Analítica por período, formas de pago y márgenes' },
  { path: '/ajustes', label: 'Ajustes', description: 'Negocio, usuarios/roles, seguridad/PIN, sync y apariencia/animaciones' },
  { path: '/auditoria', label: 'Auditoría', description: 'Bitácora de accesos, ventas y movimientos de seguridad' },
] as const;

export function resolveProjectRoot(): string {
  if (process.env.COLMADO_ROOT) {
    const candidate = path.resolve(process.env.COLMADO_ROOT);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    throw new Error(`COLMADO_ROOT inválido (no contiene package.json): ${candidate}`);
  }

  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidate = path.resolve(here, '..', '..');
  if (existsSync(path.join(candidate, 'package.json'))) return candidate;

  throw new Error(
    `No se encontró el directorio raíz de Colmado desde ${here}. Define la variable COLMADO_ROOT.`,
  );
}

export const PROJECT_ROOT = resolveProjectRoot();
