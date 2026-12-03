import { SYNC_INTERVAL_MS } from '@core/config/app.config';
import {
  db,
  getDeviceCode,
  getDeviceId,
  getSetting,
  hasBusiness,
  setSetting,
} from '@core/database/db';
import { nowIso } from '@core/utils/date';
import { permissionsForRole } from '@core/security/permissions';
import type { OutboxItem, SyncEntity, User } from '@shared/models/types';

export interface SyncOperation {
  id: string;
  entity: SyncEntity;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  createdAt: string;
}

export interface RemoteChange {
  entity: SyncEntity;
  entityId: string;
  payload: Record<string, unknown> & { id?: string; updatedAt?: string; deleted?: boolean };
  updatedAt: string;
  deleted: boolean;
  seq: number;
}

export interface SyncStatus {
  configured: boolean;
  online: boolean;
  pending: number;
  lastSyncAt?: string;
  lastError?: string;
  syncing: boolean;
}

interface SyncConfig {
  url: string;
  token: string;
}

const MASTER_ENTITIES = new Set<SyncEntity>([
  'business',
  'users',
  'products',
  'customers',
  'cashSessions',
]);

const ENTITY_TABLES: Record<SyncEntity, string> = {
  business: 'business',
  users: 'users',
  products: 'products',
  stockMovements: 'stockMovements',
  customers: 'customers',
  sales: 'sales',
  creditPayments: 'creditPayments',
  cashSessions: 'cashSessions',
  cashMovements: 'cashMovements',
  auditLogs: 'auditLogs',
};

let syncing = false;
let lastStatus: SyncStatus = {
  configured: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  pending: 0,
  syncing: false,
};

export function normalizeServerUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

const LOCAL_SYNC_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * El token y los hashes de usuarios viajan en cada peticion. Fuera de
 * localhost solo se acepta HTTPS para no exponerlos en la red del colmado.
 */
export function assertSecureSyncUrl(value: string): string {
  const url = normalizeServerUrl(value);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('La dirección del servidor de sincronización no es válida.');
  }
  if (parsed.protocol !== 'https:' && !LOCAL_SYNC_HOSTS.has(parsed.hostname)) {
    throw new Error(
      'El servidor de sincronización debe usar https://. http:// solo se permite en localhost.',
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error('La dirección del servidor no debe incluir usuario ni contraseña.');
  }
  return url;
}

export async function getSyncConfig(): Promise<SyncConfig> {
  const storedUrl = await getSetting<string>('sync.url', '');
  const envUrl = import.meta.env?.VITE_SYNC_URL ?? '';
  const url = normalizeServerUrl(storedUrl || envUrl);
  const token = await getSetting<string>('sync.token', '');
  return { url, token };
}

export async function isSyncConfigured(): Promise<boolean> {
  const config = await getSyncConfig();
  return Boolean(config.url && config.token);
}

export async function saveSyncConfig(url: string, token: string): Promise<void> {
  await setSetting('sync.url', normalizeServerUrl(url));
  await setSetting('sync.token', token.trim());
}

export async function clearSyncConfig(): Promise<void> {
  await setSetting('sync.url', '');
  await setSetting('sync.token', '');
  await setSetting('sync.cursor', 0);
}

export async function getSyncStatus(): Promise<SyncStatus> {
  const config = await getSyncConfig();
  const pending = await db.outbox.count();
  const lastSyncAt = await getSetting<string>('sync.lastAt', '');
  const lastError = await getSetting<string>('sync.lastError', '');
  lastStatus = {
    configured: Boolean(config.url && config.token),
    online: typeof navigator === 'undefined' || navigator.onLine !== false,
    pending,
    lastSyncAt: lastSyncAt || undefined,
    lastError: lastError || undefined,
    syncing,
  };
  return lastStatus;
}

function notify(status: SyncStatus): void {
  lastStatus = status;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('colmado:sync-status', { detail: status }));
  }
}

async function markBatchFailure(items: OutboxItem[], message: string): Promise<void> {
  const updated = items.map((item) => ({
    ...item,
    attempts: item.attempts + 1,
    lastError: message.slice(0, 300),
  }));
  await db.outbox.bulkPut(updated);
}

async function pushOutbox(config: SyncConfig): Promise<number> {
  const items = await db.outbox.orderBy('createdAt').limit(100).toArray();
  if (items.length === 0) return 0;

  const operations: SyncOperation[] = items.map((item) => ({
    id: item.id,
    entity: item.entity,
    entityId: item.entityId,
    op: item.op,
    payload: item.payload,
    createdAt: item.createdAt,
  }));

  let response: Response;
  try {
    response = await fetch(`${config.url}/api/sync/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({ deviceId: await getDeviceId(), operations }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sin conexión con el servidor.';
    await markBatchFailure(items, message);
    throw new Error('No se pudo conectar con el servidor de sincronización.');
  }

  if (!response.ok) {
    const message =
      response.status === 401
        ? 'Token de sincronización inválido.'
        : `El servidor respondió ${response.status}.`;
    await markBatchFailure(items, message);
    throw new Error(message);
  }

  const data = (await response.json()) as { accepted?: string[] };
  const accepted = new Set(data.accepted ?? []);
  if (accepted.size > 0) {
    await db.outbox.bulkDelete(Array.from(accepted));
  }
  return accepted.size;
}

const REMOTE_USERNAME = /^[a-z0-9._-]{3,24}$/;
const MIN_PASSWORD_ITERATIONS = 1_000;
const MAX_PASSWORD_ITERATIONS = 1_000_000;

function isValidIterations(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_PASSWORD_ITERATIONS &&
    value <= MAX_PASSWORD_ITERATIONS
  );
}

/**
 * Un dispositivo con el token de sync no debe poder crear duenos ni cambiar
 * roles o permisos por la espalda. El alta inicial (join) es la unica ruta
 * autorizada para importar al dueno y su hash.
 */
function sanitizeRemoteUser(
  payload: Record<string, unknown>,
  id: string,
  existing: User | undefined,
  updatedAt: string,
  allowOwnerImport: boolean,
): Record<string, unknown> | null {
  const role = payload.role;
  if (role !== 'owner' && role !== 'manager' && role !== 'cashier') return null;

  if (!allowOwnerImport) {
    if (role === 'owner') return null;

    if (existing) {
      if (existing.role === 'owner') return null;
      // Se aceptan cambios de clave y estado, pero no rol, permisos ni PIN.
      return {
        ...existing,
        name:
          typeof payload.name === 'string' && payload.name.trim()
            ? payload.name.trim().slice(0, 80)
            : existing.name,
        active: typeof payload.active === 'boolean' ? payload.active : existing.active,
        deleted: typeof payload.deleted === 'boolean' ? payload.deleted : existing.deleted,
        passwordHash:
          typeof payload.passwordHash === 'string'
            ? payload.passwordHash
            : existing.passwordHash,
        passwordSalt:
          typeof payload.passwordSalt === 'string'
            ? payload.passwordSalt
            : existing.passwordSalt,
        passwordIterations: isValidIterations(payload.passwordIterations)
          ? payload.passwordIterations
          : existing.passwordIterations,
        mustChangePassword:
          typeof payload.mustChangePassword === 'boolean'
            ? payload.mustChangePassword
            : existing.mustChangePassword,
        updatedAt,
      };
    }
  }

  const username =
    typeof payload.username === 'string' ? payload.username.trim().toLowerCase() : '';
  if (!REMOTE_USERNAME.test(username)) return null;
  if (
    typeof payload.passwordHash !== 'string' ||
    typeof payload.passwordSalt !== 'string' ||
    !isValidIterations(payload.passwordIterations)
  ) {
    return null;
  }

  return {
    id,
    name:
      typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim().slice(0, 80)
        : username,
    username,
    role,
    permissions: permissionsForRole(role),
    active: payload.active !== false,
    passwordHash: payload.passwordHash,
    passwordSalt: payload.passwordSalt,
    passwordIterations: payload.passwordIterations,
    mustChangePassword: payload.mustChangePassword === true,
    failedAttempts: 0,
    createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : updatedAt,
    updatedAt,
  };
}

async function applyRemoteChange(
  change: RemoteChange,
  allowOwnerImport = false,
): Promise<void> {
  const tableName = ENTITY_TABLES[change.entity];
  if (!tableName) return;
  const table = db.table(tableName);
  const payload = change.payload;
  const id = (payload?.id as string | undefined) ?? change.entityId;
  if (!id) return;

  const existing = (await table.get(id)) as
    | (Record<string, unknown> & { updatedAt?: string })
    | undefined;

  if (MASTER_ENTITIES.has(change.entity)) {
    const localUpdated = existing?.updatedAt ?? '';
    const remoteUpdated = change.updatedAt || (payload.updatedAt as string | undefined) || '';
    if (localUpdated && remoteUpdated && localUpdated >= remoteUpdated) return;

    if (change.entity === 'users') {
      const sanitized = sanitizeRemoteUser(
        payload,
        id,
        existing as User | undefined,
        remoteUpdated,
        allowOwnerImport,
      );
      if (!sanitized) return;
      const username = String(sanitized.username);
      const clash = await db.users.where('username').equals(username).first();
      if (clash && clash.id !== id) return;
      await table.put(sanitized);
      return;
    }

    await table.put({ ...(payload as object), id });
    return;
  }

  if (!existing) {
    await table.put({ ...(payload as object), id });
  }
}

async function pullChanges(config: SyncConfig): Promise<number> {
  let cursor = await getSetting<number>('sync.cursor', 0);
  let applied = 0;

  for (let page = 0; page < 10; page += 1) {
    const response = await fetch(
      `${config.url}/api/sync/pull?since=${cursor}&limit=500`,
      {
        headers: { Authorization: `Bearer ${config.token}` },
      },
    );

    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? 'Token de sincronización inválido.'
          : `El servidor respondió ${response.status}.`,
      );
    }

    const data = (await response.json()) as {
      changes?: RemoteChange[];
      cursor?: number;
      hasMore?: boolean;
      resetRequired?: boolean;
    };

    if (data.resetRequired) {
      const snapshotImported = await importSnapshot(config);
      return applied + snapshotImported;
    }

    let lastApplied = cursor;
    let failed = false;
    for (const change of data.changes ?? []) {
      try {
        await applyRemoteChange(change);
        lastApplied = change.seq;
        applied += 1;
      } catch {
        // No avanzar el cursor mas alla del cambio fallido: se reintenta en
        // la proxima sincronizacion en vez de perderlo para siempre.
        failed = true;
        break;
      }
    }

    cursor = lastApplied;
    await setSetting('sync.cursor', cursor);
    if (failed || !data.hasMore) break;
  }

  return applied;
}

export async function syncNow(): Promise<{ ok: boolean; message: string; pushed: number; pulled: number }> {
  if (syncing) {
    return { ok: false, message: 'Ya hay una sincronización en curso.', pushed: 0, pulled: 0 };
  }

  const config = await getSyncConfig();
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!config.url || !config.token) {
    notify({
      configured: false,
      online,
      pending: await db.outbox.count(),
      syncing: false,
      lastSyncAt: (await getSetting<string>('sync.lastAt', '')) || undefined,
    });
    return { ok: false, message: 'Sincronización no configurada.', pushed: 0, pulled: 0 };
  }
  try {
    assertSecureSyncUrl(config.url);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Dirección de sync inválida.';
    await setSetting('sync.lastError', message);
    return { ok: false, message, pushed: 0, pulled: 0 };
  }
  if (!online) {
    return { ok: false, message: 'Sin conexión a internet.', pushed: 0, pulled: 0 };
  }

  syncing = true;
  notify({
    configured: true,
    online,
    pending: await db.outbox.count(),
    syncing: true,
    lastSyncAt: (await getSetting<string>('sync.lastAt', '')) || undefined,
  });

  try {
    const pushed = await pushOutbox(config);
    const pulled = await pullChanges(config);
    const timestamp = nowIso();
    await setSetting('sync.lastAt', timestamp);
    await setSetting('sync.lastError', '');
    const status = await getSyncStatus();
    notify(status);
    return {
      ok: true,
      message: `Sincronizado: ${pushed} enviados, ${pulled} recibidos.`,
      pushed,
      pulled,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Error desconocido de sincronización.';
    await setSetting('sync.lastError', message);
    const status = await getSyncStatus();
    notify(status);
    return { ok: false, message, pushed: 0, pulled: 0 };
  } finally {
    syncing = false;
  }
}

export async function clearLocalDataForJoin(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.business,
      db.users,
      db.products,
      db.stockMovements,
      db.customers,
      db.sales,
      db.creditPayments,
      db.cashSessions,
      db.cashMovements,
      db.auditLogs,
      db.outbox,
      db.counters,
    ],
    async () => {
      await Promise.all([
        db.business.clear(),
        db.users.clear(),
        db.products.clear(),
        db.stockMovements.clear(),
        db.customers.clear(),
        db.sales.clear(),
        db.creditPayments.clear(),
        db.cashSessions.clear(),
        db.cashMovements.clear(),
        db.auditLogs.clear(),
        db.outbox.clear(),
        db.counters.clear(),
      ]);
    },
  );
}

/**
 * Descarga el estado actual completo. Es la unica ruta que importa al dueno y
 * sus hashes, porque la base local se limpia antes y el usuario debe poder
 * iniciar sesion en la caja nueva.
 */
async function importSnapshot(config: SyncConfig): Promise<number> {
  let offset = 0;
  let imported = 0;
  let cursor = 0;
  let complete = false;

  for (let page = 0; page < 200; page += 1) {
    const response = await fetch(
      `${config.url}/api/sync/snapshot?offset=${offset}&limit=500`,
      { headers: { Authorization: `Bearer ${config.token}` } },
    );
    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? 'Token de sincronización inválido.'
          : `El servidor respondió ${response.status}.`,
      );
    }
    const data = (await response.json()) as {
      changes?: RemoteChange[];
      cursor?: number;
      hasMore?: boolean;
    };
    const changes = data.changes ?? [];
    for (const change of changes) {
      // Solo esta descarga inicial puede importar al dueno y sus hashes.
      await applyRemoteChange(change, true);
      imported += 1;
    }
    offset += changes.length;
    // Se conserva el cursor de la primera pagina: el pull posterior recupera
    // cualquier cambio ocurrido mientras se paginaba el snapshot.
    if (page === 0 && typeof data.cursor === 'number') cursor = data.cursor;
    if (!data.hasMore || changes.length === 0) {
      complete = true;
      break;
    }
  }

  if (!complete) {
    throw new Error('El negocio tiene demasiados datos para descargarlo en una sola unión.');
  }
  await setSetting('sync.cursor', cursor);
  return imported;
}

/**
 * Une este dispositivo a un negocio existente. Descarga el estado actual
 * (incluidos usuarios y hashes) y deja el cursor en la ultima secuencia.
 */
export async function joinBusiness(input: {
  url: string;
  token: string;
  deviceCode: string;
}): Promise<void> {
  if (await hasBusiness()) {
    throw new Error('Este dispositivo ya tiene un negocio configurado.');
  }

  // Validar antes de borrar nada: si la URL es insegura no se toca la base local.
  const url = assertSecureSyncUrl(input.url);

  await clearLocalDataForJoin();
  await saveSyncConfig(url, input.token);
  await setSetting('sync.cursor', 0);
  await setSetting('device.code', input.deviceCode || (await getDeviceCode()));

  try {
    await importSnapshot(await getSyncConfig());
    const result = await syncNow();
    if (!result.ok) throw new Error(result.message);
    if (!(await hasBusiness())) {
      throw new Error('El servidor no devolvió datos del negocio. Verifica el token.');
    }
  } catch (error) {
    // No dejar datos a medias ni una configuracion que apunte a un negocio
    // que no se pudo descargar.
    await clearLocalDataForJoin();
    await clearSyncConfig();
    throw error;
  }
}

export function startSyncLoop(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const run = () => {
    void syncNow();
  };

  const handleOnline = () => run();
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') run();
  };

  window.addEventListener('online', handleOnline);
  document.addEventListener('visibilitychange', handleVisibility);
  const timer = window.setInterval(run, SYNC_INTERVAL_MS);

  return () => {
    window.removeEventListener('online', handleOnline);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.clearInterval(timer);
  };
}

export function getLastSyncStatus(): SyncStatus {
  return lastStatus;
}
