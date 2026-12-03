import { db, getSetting, setSetting } from '@core/database/db';
import { newId } from '@core/utils/id';

export async function getDeviceId(): Promise<string> {
  let id = await getSetting<string>('device.id', '');
  if (!id) {
    id = newId('dev');
    await setSetting('device.id', id);
  }
  return id;
}

export async function getDeviceCode(): Promise<string> {
  return getSetting('device.code', 'C1');
}

export async function setDeviceCode(code: string): Promise<void> {
  await setSetting('device.code', code.trim().toUpperCase().slice(0, 8) || 'C1');
}

export async function getBusinessSettings(): Promise<{
  businessId: string;
  deviceCode: string;
  idleMinutes: number;
  theme: 'light' | 'dark' | 'system';
}> {
  const business = await db.business.toCollection().first();
  return {
    businessId: business?.id ?? '',
    deviceCode: await getDeviceCode(),
    idleMinutes: await getSetting<number>('security.idleMinutes', 15),
    theme: await getSetting<'light' | 'dark' | 'system'>('ui.theme', 'system'),
  };
}
