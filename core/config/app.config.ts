export const APP_NAME = 'Colmado';
export const APP_VERSION = '0.1.0';
export const APP_DESCRIPTION =
  'Punto de venta, inventario, fiados y cierre de caja para colmados dominicanos.';

export const CURRENCY = 'DOP';
export const LOCALE = 'es-DO';
export const TIMEZONE = 'America/Santo_Domingo';

export const SESSION_HOURS = 12;
export const DEFAULT_IDLE_MINUTES = 15;
export const MAX_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 5;

export const PBKDF2_ITERATIONS = import.meta.env?.MODE === 'test' ? 1000 : 210_000;
export const PIN_ITERATIONS = import.meta.env?.MODE === 'test' ? 1000 : 120_000;

export const DEFAULT_MIN_STOCK = 5;
export const DEFAULT_DEVICE_CODE = 'C1';
export const MAX_SYNC_BATCH = 100;
export const SYNC_INTERVAL_MS = 45_000;
export const SYNC_PULL_LIMIT = 500;
