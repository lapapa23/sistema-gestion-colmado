import {
  MASTER_ENTITIES,
  SYNC_ENTITIES,
  type BusinessRecord,
  type LogEntry,
  type StoredRecord,
  type SyncEntity,
} from './store.js';

export interface IncomingOperation {
  id: string;
  entity: SyncEntity;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface MergeResult {
  accepted: string[];
  applied: number;
}

export class SyncValidationError extends Error {}

const ENTITY_SET = new Set<string>(SYNC_ENTITIES);
const MAX_OPERATIONS = 100;
const MAX_PAYLOAD_BYTES = 64_000;
/** Retencion del log por negocio para acotar el tamano del archivo JSON. */
export const MAX_LOG_ENTRIES = 20_000;
const USERNAME_PATTERN = /^[a-z0-9._-]{3,24}$/;
const MIN_PASSWORD_ITERATIONS = 1_000;
const MAX_PASSWORD_ITERATIONS = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIsoDate(value: string): boolean {
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

/**
 * El token de sync es compartido por todas las cajas. Por eso el servidor no
 * confia en el rol/permisos del payload: valida el rol, exige credenciales y
 * elimina permisos y PIN. El cliente vuelve a sanitizar al aplicar el pull.
 */
function sanitizeUserPayload(payload: Record<string, unknown>): Record<string, unknown> | null {
  const role = payload.role;
  if (role !== 'owner' && role !== 'manager' && role !== 'cashier') return null;
  if (typeof payload.username !== 'string' || !USERNAME_PATTERN.test(payload.username)) return null;
  if (
    typeof payload.passwordHash !== 'string' ||
    typeof payload.passwordSalt !== 'string' ||
    typeof payload.passwordIterations !== 'number' ||
    !Number.isInteger(payload.passwordIterations) ||
    payload.passwordIterations < MIN_PASSWORD_ITERATIONS ||
    payload.passwordIterations > MAX_PASSWORD_ITERATIONS
  ) {
    return null;
  }
  const clean = { ...payload };
  delete clean.permissions;
  delete clean.pinHash;
  delete clean.pinSalt;
  delete clean.pinIterations;
  return clean;
}

export function parseOperations(body: unknown): IncomingOperation[] {
  if (!isRecord(body)) throw new SyncValidationError('El cuerpo debe ser un objeto JSON.');
  const operations = body.operations;
  if (!Array.isArray(operations)) {
    throw new SyncValidationError('Falta la lista de operaciones.');
  }
  if (operations.length > MAX_OPERATIONS) {
    throw new SyncValidationError(`Máximo ${MAX_OPERATIONS} operaciones por lote.`);
  }

  return operations.map((raw, index) => {
    if (!isRecord(raw)) throw new SyncValidationError(`Operación ${index} inválida.`);
    const { id, entity, entityId, op, payload, createdAt } = raw;
    if (typeof id !== 'string' || id.length < 1 || id.length > 120) {
      throw new SyncValidationError(`Operación ${index}: id inválido.`);
    }
    if (typeof entity !== 'string' || !ENTITY_SET.has(entity)) {
      throw new SyncValidationError(`Operación ${index}: entidad desconocida.`);
    }
    if (typeof entityId !== 'string' || entityId.length < 1 || entityId.length > 120) {
      throw new SyncValidationError(`Operación ${index}: entityId inválido.`);
    }
    if (op !== 'upsert' && op !== 'delete') {
      throw new SyncValidationError(`Operación ${index}: operación desconocida.`);
    }
    if (!isRecord(payload)) {
      throw new SyncValidationError(`Operación ${index}: payload inválido.`);
    }
    if (JSON.stringify(payload).length > MAX_PAYLOAD_BYTES) {
      throw new SyncValidationError(`Operación ${index}: payload demasiado grande.`);
    }
    if (typeof createdAt !== 'string' || !isIsoDate(createdAt)) {
      throw new SyncValidationError(`Operación ${index}: fecha inválida.`);
    }
    return {
      id,
      entity: entity as SyncEntity,
      entityId,
      op,
      payload,
      createdAt,
    };
  });
}

function normalizePayload(
  operation: IncomingOperation,
  entityId: string,
): Record<string, unknown> {
  const updatedAt =
    typeof operation.payload.updatedAt === 'string' && isIsoDate(operation.payload.updatedAt)
      ? operation.payload.updatedAt
      : operation.createdAt;
  return {
    ...operation.payload,
    id: entityId,
    updatedAt,
    ...(operation.op === 'delete' ? { deleted: true } : {}),
  };
}

function appendLog(
  business: BusinessRecord,
  entity: SyncEntity,
  entityId: string,
  record: StoredRecord,
): void {
  business.seq += 1;
  const entry: LogEntry = {
    seq: business.seq,
    entity,
    entityId,
    updatedAt: record.updatedAt,
    deleted: record.deleted,
    payload: record.payload,
  };
  business.log.push(entry);
  if (!business.records[entity]) business.records[entity] = {};
  business.records[entity][entityId] = record;
}

/**
 * LWW para datos maestros y append-only para movimientos. Una operacion
 * duplicada o vieja se marca como aceptada para que el cliente limpie su
 * cola, pero no se vuelve a aplicar.
 */
export function mergeOperations(
  business: BusinessRecord,
  operations: IncomingOperation[],
): MergeResult {
  const accepted: string[] = [];
  let applied = 0;

  for (const operation of operations) {
    let entityId = operation.entityId;
    if (operation.entity === 'business') {
      if (!business.businessEntityId) {
        business.businessEntityId = entityId;
        if (typeof operation.payload.name === 'string' && operation.payload.name.trim()) {
          business.name = operation.payload.name.trim().slice(0, 100);
        }
      }
      entityId = business.businessEntityId;
    }

    if (operation.entity === 'users') {
      // Migracion de almacenes creados antes de existir ownerUserId.
      if (!business.ownerUserId) {
        const legacyOwner = Object.entries(business.records.users ?? {}).find(
          ([, record]) => record.payload.role === 'owner',
        );
        if (legacyOwner) business.ownerUserId = legacyOwner[0];
      }

      // Una vez fijado, el dueno es inmutable desde sync: ni upsert ni delete.
      if (business.ownerUserId === entityId) {
        accepted.push(operation.id);
        continue;
      }

      if (operation.op !== 'delete') {
        const sanitized = sanitizeUserPayload(operation.payload);
        if (!sanitized) {
          accepted.push(operation.id);
          continue;
        }

        if (sanitized.role === 'owner') {
          // Solo el primer dueno puede entrar por sync. No se crean otros.
          if (business.ownerUserId) {
            accepted.push(operation.id);
            continue;
          }
          business.ownerUserId = entityId;
          // El primer dueno queda activo y no borrado; de lo contrario el
          // negocio podria quedar sin administrador desde el primer push.
          sanitized.deleted = false;
          sanitized.active = true;
        } else {
          const existingUser = business.records.users?.[entityId]?.payload;
          if (existingUser) {
            // Un cambio remoto no puede degradar a un usuario existente ni
            // cambiar su identificador de acceso.
            sanitized.role = existingUser.role;
            sanitized.username = existingUser.username;
          }
        }

        const username = String(sanitized.username).toLowerCase();
        const duplicate = Object.entries(business.records.users ?? {}).some(
          ([id, record]) =>
            id !== entityId &&
            String(record.payload.username).toLowerCase() === username,
        );
        if (duplicate) {
          accepted.push(operation.id);
          continue;
        }

        operation.payload = sanitized;
      }
    }

    const payload = normalizePayload(operation, entityId);
    const updatedAt =
      typeof payload.updatedAt === 'string' ? payload.updatedAt : operation.createdAt;
    const deleted = payload.deleted === true;

    if (operation.op === 'delete' && !MASTER_ENTITIES.has(operation.entity)) {
      accepted.push(operation.id);
      continue;
    }

    const bucket = business.records[operation.entity] ?? {};
    const existing = bucket[entityId];

    if (operation.entity === 'business' && !business.records.business) {
      business.records.business = {};
    }

    const isMaster = MASTER_ENTITIES.has(operation.entity);
    if (isMaster) {
      const existingUpdated = existing?.updatedAt ?? '';
      if (existing && existingUpdated > updatedAt) {
        accepted.push(operation.id);
        continue;
      }
      appendLog(business, operation.entity, entityId, {
        id: entityId,
        updatedAt,
        deleted,
        payload,
      });
      applied += 1;
      accepted.push(operation.id);
      continue;
    }

    if (existing) {
      accepted.push(operation.id);
      continue;
    }

    appendLog(business, operation.entity, entityId, {
      id: entityId,
      updatedAt,
      deleted,
      payload,
    });
    applied += 1;
    accepted.push(operation.id);
  }

  if (business.log.length > MAX_LOG_ENTRIES) {
    // El log se recorta, pero el join no depende de el: descarga un snapshot
    // con el estado actual de todos los registros.
    business.log = business.log.slice(-MAX_LOG_ENTRIES);
  }

  return { accepted, applied };
}

/**
 * Estado actual completo para el alta de un dispositivo. No usa el log: asi
 * el recorte del log no deja datos inaccesibles para una caja nueva.
 */
export function snapshotBusiness(
  business: BusinessRecord,
  offset: number,
  limit: number,
): { changes: LogEntry[]; cursor: number; hasMore: boolean; total: number } {
  const safeOffset = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;
  const safeLimit = Math.min(Math.max(Math.floor(limit) || 500, 1), 1000);
  const entries: LogEntry[] = [];

  for (const entity of Object.keys(business.records).sort()) {
    const bucket = business.records[entity];
    if (!bucket) continue;
    for (const entityId of Object.keys(bucket).sort()) {
      const record = bucket[entityId];
      entries.push({
        seq: 0,
        entity: entity as SyncEntity,
        entityId,
        updatedAt: record.updatedAt,
        deleted: record.deleted,
        payload: record.payload,
      });
    }
  }

  const changes = entries.slice(safeOffset, safeOffset + safeLimit);
  return {
    changes,
    cursor: business.seq,
    hasMore: safeOffset + changes.length < entries.length,
    total: entries.length,
  };
}

export function pullChanges(
  business: BusinessRecord,
  since: number,
  limit: number,
): { changes: LogEntry[]; cursor: number; hasMore: boolean; resetRequired?: boolean } {
  const safeSince = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;
  const safeLimit = Math.min(Math.max(Math.floor(limit) || 500, 1), 1000);

  // Si el cliente pide desde un cursor anterior al log recortado, necesita resincronizar
  const oldestEntry = business.log[0];
  if (safeSince > 0 && oldestEntry && safeSince < oldestEntry.seq - 1) {
    return { changes: [], cursor: safeSince, hasMore: false, resetRequired: true };
  }

  const changes = business.log.filter((entry) => entry.seq > safeSince).slice(0, safeLimit);
  const cursor = changes.length > 0 ? changes[changes.length - 1].seq : safeSince;
  const hasMore = business.log.some((entry) => entry.seq > cursor);
  return { changes, cursor, hasMore };
}
