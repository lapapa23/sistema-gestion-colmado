import { db, describeDevice } from '@core/database/db';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';
import type { SyncEntity, User } from '@shared/models/types';

export interface AuditInput {
  user: Pick<User, 'id' | 'name'>;
  action: string;
  entity: string;
  entityId?: string;
  details?: string;
}

export async function logAudit(input: AuditInput): Promise<void> {
  const log = {
    id: newId('aud'),
    userId: input.user.id,
    userName: input.user.name,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId,
    details: input.details,
    device: describeDevice(),
    createdAt: nowIso(),
  };
  await db.auditLogs.add(log);
  await enqueueOutbox('auditLogs', log.id, 'upsert', log);
}

export async function enqueueOutbox(
  entity: SyncEntity,
  entityId: string,
  op: 'upsert' | 'delete',
  payload: unknown,
): Promise<void> {
  await db.outbox.add({
    id: newId('obx'),
    entity,
    entityId,
    op,
    payload,
    createdAt: nowIso(),
    attempts: 0,
  });
}

export async function auditList(limit = 200): Promise<Array<{
  id: string;
  userId: string;
  userName: string;
  action: string;
  entity: string;
  entityId?: string;
  details?: string;
  device: string;
  createdAt: string;
}>> {
  return db.auditLogs.orderBy('createdAt').reverse().limit(limit).toArray();
}
