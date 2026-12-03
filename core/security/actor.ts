import { AuthError } from '@core/errors';
import { db } from '@core/database/db';
import type { User } from '@shared/models/types';

export async function loadActor(actor: Pick<User, 'id'>): Promise<User> {
  const user = await db.users.get(actor.id);
  if (!user || !user.active || user.deleted) {
    throw new AuthError('La sesión ya no es válida.');
  }
  return user;
}
