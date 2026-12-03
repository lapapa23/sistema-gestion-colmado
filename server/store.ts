import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const SYNC_ENTITIES = [
  'business',
  'users',
  'products',
  'stockMovements',
  'customers',
  'sales',
  'creditPayments',
  'cashSessions',
  'cashMovements',
  'auditLogs',
] as const;

export type SyncEntity = (typeof SYNC_ENTITIES)[number];

export const MASTER_ENTITIES: ReadonlySet<SyncEntity> = new Set<SyncEntity>([
  'business',
  'users',
  'products',
  'customers',
  'cashSessions',
]);

export interface StoredRecord {
  id: string;
  updatedAt: string;
  deleted: boolean;
  payload: Record<string, unknown>;
}

export interface LogEntry {
  seq: number;
  entity: SyncEntity;
  entityId: string;
  updatedAt: string;
  deleted: boolean;
  payload: Record<string, unknown>;
}

export interface BusinessRecord {
  /** Clave interna del servidor; no cambia nunca. */
  key: string;
  /** Nombre visible para el operador del servidor. */
  name: string;
  tokenHash: string;
  createdAt: string;
  /**
   * Id del negocio en la app. Se fija con el primer push que incluya la
   * entidad "business", para que todos los dispositivos usen el mismo id.
   */
  businessEntityId?: string;
  /**
   * Id del usuario dueno. Se fija con el primer push de "users" y no cambia:
   * impide que un dispositivo con el token invente otro dueno.
   */
  ownerUserId?: string;
  seq: number;
  records: Record<string, Record<string, StoredRecord>>;
  log: LogEntry[];
}

export interface StoreData {
  version: 1;
  businesses: Record<string, BusinessRecord>;
}

const DATA_FILE =
  process.env.SYNC_DATA_FILE?.trim() ||
  path.join(process.cwd(), 'server', 'data', 'sync-store.json');

let cache: StoreData | null = null;
let queue: Promise<unknown> = Promise.resolve();

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateToken(): string {
  return randomBytes(32).toString('hex');
}

function emptyStore(): StoreData {
  return { version: 1, businesses: {} };
}

async function loadStore(): Promise<StoreData> {
  if (cache) return cache;
  try {
    const raw = await readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    if (!parsed || parsed.version !== 1 || typeof parsed.businesses !== 'object') {
      throw new Error('El archivo de sincronización tiene un formato inválido.');
    }
    cache = parsed;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      cache = emptyStore();
    } else {
      throw error;
    }
  }
  return cache;
}

async function persist(store: StoreData): Promise<void> {
  const directory = path.dirname(DATA_FILE);
  await mkdir(directory, { recursive: true });
  const temp = `${DATA_FILE}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temp, JSON.stringify(store), 'utf8');
  await rename(temp, DATA_FILE);
}

/**
 * Serializa todas las escrituras y guarda de forma atomica (archivo temporal
 * + rename) para que un corte de luz no deje el almacen a medias.
 */
export function withStore<T>(mutator: (store: StoreData) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const store = await loadStore();
    const result = await mutator(store);
    await persist(store);
    return result;
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Lectura serializada con las escrituras pero SIN reescribir el archivo.
 * `pull` se llama cada 45 s por cada caja; reescribir el JSON completo en
 * cada lectura multiplica la CPU y el desgaste del disco sin necesidad.
 */
export function readStore<T>(reader: (store: StoreData) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => reader(await loadStore()));
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function equalDigestHex(storedHex: string, expectedDigest: Buffer): boolean {
  if (typeof storedHex !== 'string' || storedHex.length !== expectedDigest.length * 2) {
    return false;
  }
  const storedBuf = Buffer.from(storedHex, 'hex');
  if (storedBuf.length !== expectedDigest.length) {
    return false;
  }
  return timingSafeEqual(storedBuf, expectedDigest);
}

export function findBusinessByToken(store: StoreData, token: string): BusinessRecord | undefined {
  const expectedDigest = createHash('sha256').update(token).digest();
  let matched: BusinessRecord | undefined;
  for (const business of Object.values(store.businesses)) {
    if (equalDigestHex(business.tokenHash, expectedDigest)) {
      matched = business;
    }
  }
  return matched;
}

export function newBusiness(input: { name: string; token?: string }): {
  business: BusinessRecord;
  token: string;
} {
  const token = input.token?.trim() || generateToken();
  const key = `biz_${randomBytes(9).toString('base64url')}`;
  const now = new Date().toISOString();
  return {
    token,
    business: {
      key,
      name: input.name,
      tokenHash: hashToken(token),
      createdAt: now,
      seq: 0,
      records: {},
      log: [],
    },
  };
}

export function storePath(): string {
  return DATA_FILE;
}
