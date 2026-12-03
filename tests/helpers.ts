import { db, getBusiness } from '@core/database/db';
import { setupBusiness } from '@modules/auth/auth.service';
import type { Business, User } from '@shared/models/types';

export async function resetDatabase(): Promise<void> {
  if (!db.isOpen()) {
    await db.open();
  }
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()));
  });
}

export async function seedBusiness(options?: {
  businessName?: string;
  ownerName?: string;
  username?: string;
  password?: string;
  deviceCode?: string;
}): Promise<{ owner: User; business: Business }> {
  const owner = await setupBusiness({
    businessName: options?.businessName ?? 'Colmado La Esquina',
    ownerName: options?.ownerName ?? 'Ana Dueno',
    username: options?.username ?? 'ana',
    password: options?.password ?? 'ClaveSegura1',
    deviceCode: options?.deviceCode ?? 'C1',
    demoData: false,
  });
  const business = await getBusiness();
  if (!business) throw new Error('El negocio de prueba no se creo.');
  return { owner, business };
}
