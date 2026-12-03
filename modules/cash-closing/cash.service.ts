import { PermissionError, ValidationError } from '@core/errors';
import { db, getDeviceCode } from '@core/database/db';
import { loadActor } from '@core/security/actor';
import { enqueueOutbox, logAudit } from '@core/security/audit';
import { can } from '@core/security/permissions';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';
import type { CashMovement, CashSession, User } from '@shared/models/types';

export interface CashSummary {
  session: CashSession;
  movements: CashMovement[];
  openingCents: number;
  salesCashCents: number;
  creditPaymentsCents: number;
  depositsCents: number;
  withdrawalsCents: number;
  expectedCents: number;
}

export async function getOpenSession(deviceCode?: string): Promise<CashSession | undefined> {
  const sessions = await db.cashSessions.where('status').equals('open').toArray();
  if (sessions.length === 0) return undefined;
  const currentDevice = deviceCode ?? (await getDeviceCode());
  const prefix = `${currentDevice}-`;
  const matched = sessions.filter(
    (s) => s.deviceCode === currentDevice || (!s.deviceCode && s.code.startsWith(prefix)),
  );
  if (matched.length === 0) {
    if (deviceCode) return undefined;
    if (sessions.length === 1 && !sessions[0].deviceCode) return sessions[0];
    return undefined;
  }
  return matched.sort((a, b) => b.openedAt.localeCompare(a.openedAt))[0];
}

export async function getSessionSummary(sessionId: string): Promise<CashSummary> {
  const session = await db.cashSessions.get(sessionId);
  if (!session) throw new ValidationError('La sesión de caja no existe.');
  const movements = await db.cashMovements
    .where('sessionId')
    .equals(sessionId)
    .sortBy('createdAt');

  const salesCashCents = movements
    .filter((movement) => movement.type === 'sale')
    .reduce((sum, movement) => sum + movement.amountCents, 0);
  const creditPaymentsCents = movements
    .filter((movement) => movement.type === 'credit_payment')
    .reduce((sum, movement) => sum + movement.amountCents, 0);
  const depositsCents = movements
    .filter((movement) => movement.type === 'deposit')
    .reduce((sum, movement) => sum + movement.amountCents, 0);
  const withdrawalsCents = movements
    .filter((movement) => movement.type === 'withdrawal')
    .reduce((sum, movement) => sum + movement.amountCents, 0);

  return {
    session,
    movements,
    openingCents: session.openingCents,
    salesCashCents,
    creditPaymentsCents,
    depositsCents,
    withdrawalsCents,
    expectedCents:
      session.openingCents +
      salesCashCents +
      creditPaymentsCents +
      depositsCents -
      withdrawalsCents,
  };
}

export async function getOpenSummary(deviceCode?: string): Promise<CashSummary | null> {
  const session = await getOpenSession(deviceCode);
  if (!session) return null;
  return getSessionSummary(session.id);
}

export async function openCashSession(
  actorInput: Pick<User, 'id'>,
  openingCents: number,
  note?: string,
  targetDeviceCode?: string,
): Promise<CashSession> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'cash.open')) {
    throw new PermissionError('No tienes permiso para abrir la caja.');
  }
  if (!Number.isFinite(openingCents) || openingCents < 0) {
    throw new ValidationError('El fondo inicial no puede ser negativo.');
  }

  const deviceCode = targetDeviceCode ?? (await getDeviceCode());

  return db.transaction(
    'rw',
    [db.cashSessions, db.counters, db.auditLogs, db.outbox],
    async () => {
      const open = await getOpenSession(deviceCode);
      if (open) {
        throw new ValidationError('Ya hay una caja abierta. Ciérrala antes de abrir otra.');
      }

      const key = 'cashSession';
      const counter = await db.counters.get(key);
      const next = (counter?.value ?? 0) + 1;
      const timestamp = nowIso();
      await db.counters.put({ key, value: next, updatedAt: timestamp });

      const session: CashSession = {
        id: newId('csh'),
        code: `${deviceCode}-CAJA-${String(next).padStart(4, '0')}`,
        deviceCode,
        openedBy: actor.id,
        openedByName: actor.name,
        openedAt: timestamp,
        openingCents: Math.round(openingCents),
        status: 'open',
        notes: note?.trim().slice(0, 300) || undefined,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      await db.cashSessions.add(session);
      await enqueueOutbox('cashSessions', session.id, 'upsert', session);
      await logAudit({
        user: actor,
        action: 'cash.open',
        entity: 'cashSessions',
        entityId: session.id,
        details: `Caja ${session.code} abierta con fondo ${session.openingCents} centavos.`,
      });
      return session;
    },
  );
}

export async function registerCashMovement(
  actorInput: Pick<User, 'id'>,
  input: {
    sessionId: string;
    type: 'deposit' | 'withdrawal';
    amountCents: number;
    note: string;
  },
): Promise<CashMovement> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'cash.close')) {
    throw new PermissionError('No tienes permiso para mover la caja.');
  }
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) {
    throw new ValidationError('El monto debe ser mayor que cero.');
  }

  return db.transaction(
    'rw',
    [db.cashSessions, db.cashMovements, db.auditLogs, db.outbox],
    async () => {
      const session = await db.cashSessions.get(input.sessionId);
      if (!session || session.status !== 'open') {
        throw new ValidationError('La caja no está abierta.');
      }

      if (input.type === 'withdrawal') {
        const summary = await getSessionSummary(session.id);
        if (input.amountCents > summary.expectedCents) {
          throw new ValidationError(
            'No puedes retirar más efectivo del que hay en caja.',
          );
        }
      }

      const timestamp = nowIso();
      const movement: CashMovement = {
        id: newId('mov'),
        sessionId: session.id,
        type: input.type,
        amountCents: Math.round(input.amountCents),
        note: input.note.trim().slice(0, 200) || undefined,
        userId: actor.id,
        userName: actor.name,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await db.cashMovements.add(movement);
      await enqueueOutbox('cashMovements', movement.id, 'upsert', movement);
      await logAudit({
        user: actor,
        action: input.type === 'deposit' ? 'cash.deposit' : 'cash.withdrawal',
        entity: 'cashMovements',
        entityId: movement.id,
        details: `${input.type === 'deposit' ? 'Entrada' : 'Retiro'} de caja por ${movement.amountCents} centavos.`,
      });
      return movement;
    },
  );
}

export async function closeCashSession(
  actorInput: Pick<User, 'id'>,
  input: { sessionId: string; countedCents: number; notes?: string },
): Promise<CashSession> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'cash.close')) {
    throw new PermissionError('No tienes permiso para cerrar la caja.');
  }
  if (!Number.isFinite(input.countedCents) || input.countedCents < 0) {
    throw new ValidationError('El efectivo contado no puede ser negativo.');
  }

  return db.transaction(
    'rw',
    [db.cashSessions, db.cashMovements, db.auditLogs, db.outbox],
    async () => {
      const session = await db.cashSessions.get(input.sessionId);
      if (!session || session.status !== 'open') {
        throw new ValidationError('La caja ya está cerrada o no existe.');
      }
      if (actor.role === 'cashier' && session.openedBy !== actor.id) {
        const currentDevice = await getDeviceCode();
        const isCurrentDevice =
          session.deviceCode === currentDevice || session.code.startsWith(`${currentDevice}-`);
        if (!isCurrentDevice) {
          throw new PermissionError('Solo quien abrió la caja o un encargado puede cerrarla.');
        }
      }

      const summary = await getSessionSummary(session.id);
      const countedCents = Math.round(input.countedCents);
      const differenceCents = countedCents - summary.expectedCents;
      const timestamp = nowIso();
      const closed: CashSession = {
        ...session,
        status: 'closed',
        closedBy: actor.id,
        closedByName: actor.name,
        closedAt: timestamp,
        expectedCents: summary.expectedCents,
        countedCents,
        differenceCents,
        notes: input.notes?.trim().slice(0, 300) || undefined,
        updatedAt: timestamp,
      };

      await db.cashSessions.put(closed);
      await enqueueOutbox('cashSessions', closed.id, 'upsert', closed);
      await logAudit({
        user: actor,
        action: 'cash.close',
        entity: 'cashSessions',
        entityId: closed.id,
        details: `Caja ${closed.code} cerrada. Esperado ${summary.expectedCents}, contado ${countedCents}, diferencia ${differenceCents}.`,
      });
      return closed;
    },
  );
}

export async function listCashSessions(limit = 30, deviceCode?: string): Promise<CashSession[]> {
  const all = await db.cashSessions.orderBy('openedAt').reverse().limit(limit * 2).toArray();
  if (!deviceCode) return all.slice(0, limit);
  return all
    .filter(
      (s) => s.deviceCode === deviceCode || (!s.deviceCode && s.code.startsWith(`${deviceCode}-`)),
    )
    .slice(0, limit);
}

export async function getCashSession(sessionId: string): Promise<CashSession | undefined> {
  return db.cashSessions.get(sessionId);
}
