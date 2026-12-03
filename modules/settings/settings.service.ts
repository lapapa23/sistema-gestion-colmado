import { db, getBusiness, getDeviceCode, getSetting, setSetting } from '@core/database/db';
import { getOpenSession } from '@modules/cash-closing/cash.service';
import { PermissionError, ValidationError } from '@core/errors';
import { loadActor } from '@core/security/actor';
import { enqueueOutbox, logAudit } from '@core/security/audit';
import { can } from '@core/security/permissions';
import {
  assertSecureSyncUrl,
  clearSyncConfig,
  getSyncConfig,
  saveSyncConfig,
  syncNow,
} from '@core/sync/sync-engine';
import { nowIso } from '@core/utils/date';
import { requiredText } from '@core/utils/validation';
import type { Business, User } from '@shared/models/types';

export interface BusinessInput {
  name: string;
  slogan?: string;
  address?: string;
  phone?: string;
}

function assertSettings(actor: User): void {
  if (!can(actor, 'settings.manage')) {
    throw new PermissionError('Solo el dueño puede cambiar la configuración del negocio.');
  }
}

export async function updateBusiness(
  actorInput: Pick<User, 'id'>,
  input: BusinessInput,
): Promise<Business> {
  const actor = await loadActor(actorInput);
  assertSettings(actor);
  const current = await getBusiness();
  if (!current) throw new ValidationError('El negocio no está configurado.');

  const name = requiredText(input.name, 'El nombre del negocio', 2, 80);
  const phone = (input.phone ?? '').trim();
  if (phone && !/^[\d\s()+-]{7,20}$/.test(phone)) {
    throw new ValidationError('El teléfono del negocio no tiene un formato válido.');
  }

  const next: Business = {
    ...current,
    name,
    slogan: input.slogan?.trim().slice(0, 120) || undefined,
    address: input.address?.trim().slice(0, 200) || undefined,
    phone: phone || undefined,
    updatedAt: nowIso(),
  };

  await db.transaction('rw', [db.business, db.auditLogs, db.outbox], async () => {
    await db.business.put(next);
    await enqueueOutbox('business', next.id, 'upsert', next);
    await logAudit({
      user: actor,
      action: 'settings.business_update',
      entity: 'business',
      entityId: next.id,
      details: `Datos del negocio actualizados: "${next.name}".`,
    });
  });

  return next;
}

export async function updateDeviceCode(
  actorInput: Pick<User, 'id'>,
  codeInput: string,
): Promise<string> {
  const actor = await loadActor(actorInput);
  assertSettings(actor);
  const code = codeInput.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,8}$/.test(code)) {
    throw new ValidationError(
      'El código de caja debe tener de 1 a 8 letras o números, sin espacios.',
    );
  }
  const currentCode = await getDeviceCode();
  if (code !== currentCode) {
    const openSession = await getOpenSession(currentCode);
    if (openSession) {
      throw new ValidationError(
        `Cierra primero la caja abierta (${openSession.code}) antes de cambiar el código de este dispositivo.`,
      );
    }
  }
  await setSetting('device.code', code);
  await logAudit({
    user: actor,
    action: 'settings.device_code',
    entity: 'settings',
    details: `Código de caja cambiado a ${code}.`,
  });
  return code;
}

export async function configureSync(
  actorInput: Pick<User, 'id'>,
  urlInput: string,
  tokenInput: string,
): Promise<void> {
  const actor = await loadActor(actorInput);
  assertSettings(actor);
  const token = tokenInput.trim() || (await getSyncConfig()).token;
  let url: string;
  try {
    url = assertSecureSyncUrl(urlInput);
  } catch (error) {
    throw new ValidationError(
      error instanceof Error ? error.message : 'La dirección del servidor no es válida.',
    );
  }
  if (token.length < 16) {
    throw new ValidationError('El token de sincronización debe tener al menos 16 caracteres.');
  }
  await saveSyncConfig(url, token);
  await logAudit({
    user: actor,
    action: 'settings.sync_configure',
    entity: 'settings',
    details: `Servidor de sincronización configurado en ${url}.`,
  });
}

export async function disableSync(actorInput: Pick<User, 'id'>): Promise<void> {
  const actor = await loadActor(actorInput);
  assertSettings(actor);
  await clearSyncConfig();
  await logAudit({
    user: actor,
    action: 'settings.sync_disable',
    entity: 'settings',
    details: 'Sincronización desactivada en este dispositivo.',
  });
}

export async function runSyncTest(): Promise<{ ok: boolean; message: string; pushed: number; pulled: number }> {
  return syncNow();
}

export async function getSyncSettings(): Promise<{ url: string; hasToken: boolean }> {
  const config = await getSyncConfig();
  return { url: config.url, hasToken: Boolean(config.token) };
}

export async function getSecuritySettings(): Promise<{
  idleMinutes: number;
  deviceCode: string;
}> {
  return {
    idleMinutes: await getSetting('security.idleMinutes', 15),
    deviceCode: await getSetting('device.code', 'C1'),
  };
}
