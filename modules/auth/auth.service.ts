import { ValidationError, AuthError, PermissionError } from '@core/errors';
import { db, getBusiness, setSetting } from '@core/database/db';
import { seedDemoData } from '@core/database/seed';
import { hashPin, hashSecret, verifySecret } from '@core/security/crypto';
import { enqueueOutbox, logAudit } from '@core/security/audit';
import {
  ALL_PERMISSIONS,
  can,
  canManageRole,
  permissionsForRole,
} from '@core/security/permissions';
import { createSession, clearSession, type Session } from '@core/security/session';
import {
  assertValidPassword,
  assertValidPin,
  isValidUsername,
  normalizeUsername,
  requiredText,
} from '@core/utils/validation';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';
import { MAX_LOGIN_ATTEMPTS, LOCKOUT_MINUTES } from '@core/config/app.config';
import type { Role, User } from '@shared/models/types';

export interface SetupInput {
  businessName: string;
  ownerName: string;
  username: string;
  password: string;
  deviceCode: string;
  demoData: boolean;
}

export interface CreateUserInput {
  name: string;
  username: string;
  role: Role;
  password: string;
}

export interface UpdateUserInput {
  name: string;
  role: Role;
  active: boolean;
}

export interface LoginResult {
  user: User;
  session: Session;
  mustChangePassword: boolean;
}

function isRole(value: unknown): value is Role {
  return value === 'owner' || value === 'manager' || value === 'cashier';
}

function deviceLabel(): string {
  return typeof navigator === 'undefined' ? 'servidor' : navigator.platform || 'dispositivo';
}

/**
 * El PIN es un secreto local de desbloqueo: no tiene sentido en otra caja y
 * sincronizarlo permitiria atacarlo offline desde una copia del servidor.
 */
function syncableUser(user: User): User {
  const copy = { ...user };
  delete copy.pinHash;
  delete copy.pinSalt;
  delete copy.pinIterations;
  return copy;
}

async function enqueueUser(user: User): Promise<void> {
  await enqueueOutbox('users', user.id, 'upsert', syncableUser(user));
}

async function recordFailedAttempt(
  user: User,
  action: 'auth.login_failed' | 'auth.unlock_failed',
  details: string,
): Promise<void> {
  const now = new Date();
  const lockedUntil = user.lockedUntil ? new Date(user.lockedUntil) : null;
  // Solo se reinicia el contador cuando habia un bloqueo y ya expiro.
  const lockedExpired = Boolean(lockedUntil && lockedUntil.getTime() <= now.getTime());
  const attempts = (lockedExpired ? 0 : user.failedAttempts) + 1;
  const nextLock =
    attempts >= MAX_LOGIN_ATTEMPTS
      ? new Date(now.getTime() + LOCKOUT_MINUTES * 60000).toISOString()
      : undefined;

  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.update(user.id, {
      failedAttempts: attempts,
      lockedUntil: nextLock,
    });
    const log = {
      id: newId('aud'),
      userId: user.id,
      userName: user.name,
      action,
      entity: 'users',
      entityId: user.id,
      details: `${details} (${attempts} de ${MAX_LOGIN_ATTEMPTS}).`,
      device: deviceLabel(),
      createdAt: now.toISOString(),
    };
    await db.auditLogs.add(log);
    // Los fallos tambien se auditan en el servidor; el contador de bloqueo
    // sigue siendo local para no bloquear la cuenta en todas las cajas.
    await enqueueOutbox('auditLogs', log.id, 'upsert', log);
  });
}

export async function setupBusiness(input: SetupInput): Promise<User> {
  const existing = await db.business.count();
  if (existing > 0) {
    throw new ValidationError('Este dispositivo ya tiene un negocio configurado.');
  }

  const businessName = requiredText(input.businessName, 'El nombre del negocio', 2, 80);
  const ownerName = requiredText(input.ownerName, 'El nombre del dueño', 2, 80);
  const username = normalizeUsername(input.username);
  if (!isValidUsername(username)) {
    throw new ValidationError(
      'El usuario debe tener entre 3 y 24 caracteres: letras, números, punto, guion o guion bajo.',
    );
  }
  assertValidPassword(input.password);

  const deviceCode = (input.deviceCode.trim() || 'C1').toUpperCase().slice(0, 8);
  const secret = await hashSecret(input.password);
  const timestamp = nowIso();
  const businessId = newId('biz');
  const owner: User = {
    id: newId('usr'),
    name: ownerName,
    username,
    role: 'owner',
    permissions: [...ALL_PERMISSIONS],
    active: true,
    passwordHash: secret.hash,
    passwordSalt: secret.salt,
    passwordIterations: secret.iterations,
    mustChangePassword: false,
    failedAttempts: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const business = {
    id: businessId,
    name: businessName,
    currency: 'DOP' as const,
    ownerId: owner.id,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const demo = input.demoData ? await seedDemoData() : { products: [], customers: [] };

  await db.transaction(
    'rw',
    [db.business, db.users, db.products, db.customers, db.settings, db.auditLogs, db.outbox],
    async () => {
      await db.business.add(business);
      await db.users.add(owner);
      await db.settings.bulkPut([
        { key: 'device.code', value: deviceCode, updatedAt: timestamp },
        { key: 'security.idleMinutes', value: 15, updatedAt: timestamp },
        { key: 'ui.theme', value: 'system', updatedAt: timestamp },
        { key: 'setup.completedAt', value: timestamp, updatedAt: timestamp },
      ]);

      if (demo.products.length > 0) {
        await db.products.bulkAdd(demo.products);
        for (const product of demo.products) {
          await enqueueOutbox('products', product.id, 'upsert', product);
        }
      }
      if (demo.customers.length > 0) {
        await db.customers.bulkAdd(demo.customers);
        for (const customer of demo.customers) {
          await enqueueOutbox('customers', customer.id, 'upsert', customer);
        }
      }

      await enqueueOutbox('business', business.id, 'upsert', business);
      await enqueueUser(owner);
      await logAudit({
        user: owner,
        action: 'business.setup',
        entity: 'business',
        entityId: business.id,
        details: `Negocio "${businessName}" creado con caja ${deviceCode}.`,
      });
    },
  );

  return owner;
}

export async function login(usernameInput: string, password: string): Promise<LoginResult> {
  const username = normalizeUsername(usernameInput);
  if (!username || !password) {
    throw new AuthError('Escribe tu usuario y contraseña.');
  }

  const user = await db.users.where('username').equals(username).first();
  if (!user || !user.active || user.deleted) {
    throw new AuthError('Usuario o contraseña incorrectos.');
  }

  const now = new Date();
  const lockedUntil = user.lockedUntil ? new Date(user.lockedUntil) : null;
  const isLocked = Boolean(lockedUntil && lockedUntil.getTime() > now.getTime());

  // Mientras dure el bloqueo no se verifica la clave: evita un oraculo que
  // distingue clave correcta/incorrecta y convierte el lockout en decorativo.
  if (isLocked && lockedUntil) {
    const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 60000));
    throw new AuthError(
      `La cuenta está bloqueada por intentos fallidos. Espera ${minutes} minuto(s).`,
      'LOCKED',
    );
  }

  const valid = await verifySecret(password, {
    hash: user.passwordHash,
    salt: user.passwordSalt,
    iterations: user.passwordIterations,
  });

  if (!valid) {
    await recordFailedAttempt(
      user,
      'auth.login_failed',
      'Intento fallido de inicio de sesión',
    );
    throw new AuthError('Usuario o contraseña incorrectos.');
  }

  const timestamp = now.toISOString();
  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    // No se toca updatedAt: el login es bookkeeping local y no debe pisar
    // cambios administrativos que lleguen por sincronizacion.
    await db.users.update(user.id, {
      failedAttempts: 0,
      lockedUntil: undefined,
      lastLoginAt: timestamp,
    });
    await logAudit({
      user,
      action: 'auth.login',
      entity: 'users',
      entityId: user.id,
      details: 'Inicio de sesión.',
    });
  });

  const session = createSession(user.id);
  const fresh = (await db.users.get(user.id)) ?? user;
  return { user: fresh, session, mustChangePassword: fresh.mustChangePassword };
}

export async function logout(user: User | null): Promise<void> {
  if (user) {
    await logAudit({
      user,
      action: 'auth.logout',
      entity: 'users',
      entityId: user.id,
      details: 'Cierre de sesión.',
    });
  }
  clearSession();
}

async function freshActor(actor: Pick<User, 'id'>): Promise<User> {
  const fresh = await db.users.get(actor.id);
  if (!fresh || !fresh.active || fresh.deleted) {
    throw new AuthError('La sesión ya no es válida.');
  }
  return fresh;
}

export async function listUsers(): Promise<User[]> {
  const users = await db.users.toArray();
  const order: Record<Role, number> = { owner: 0, manager: 1, cashier: 2 };
  return users
    .filter((user) => !user.deleted)
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
}

export async function createUser(actorInput: Pick<User, 'id'>, input: CreateUserInput): Promise<User> {
  const actor = await freshActor(actorInput);
  if (!can(actor, 'users.manage')) {
    throw new PermissionError('No puedes administrar usuarios.');
  }
  if (!isRole(input.role)) {
    throw new ValidationError('Rol inválido.');
  }
  if (!canManageRole(actor.role, input.role)) {
    throw new PermissionError('Tu rol no puede crear usuarios con ese rol.');
  }

  const name = requiredText(input.name, 'El nombre', 2, 80);
  const username = normalizeUsername(input.username);
  if (!isValidUsername(username)) {
    throw new ValidationError('El usuario debe tener entre 3 y 24 caracteres válidos.');
  }
  assertValidPassword(input.password);

  const duplicate = await db.users.where('username').equals(username).first();
  if (duplicate) {
    throw new ValidationError('Ese usuario ya existe.');
  }

  const secret = await hashSecret(input.password);
  const timestamp = nowIso();
  const user: User = {
    id: newId('usr'),
    name,
    username,
    role: input.role,
    permissions: permissionsForRole(input.role),
    active: true,
    passwordHash: secret.hash,
    passwordSalt: secret.salt,
    passwordIterations: secret.iterations,
    mustChangePassword: true,
    failedAttempts: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.add(user);
    await enqueueUser(user);
    await logAudit({
      user: actor,
      action: 'users.create',
      entity: 'users',
      entityId: user.id,
      details: `Usuario "${username}" creado con rol ${input.role}.`,
    });
  });

  return user;
}

export async function updateUser(
  actorInput: Pick<User, 'id'>,
  userId: string,
  input: UpdateUserInput,
): Promise<User> {
  const actor = await freshActor(actorInput);
  if (!can(actor, 'users.manage')) {
    throw new PermissionError('No puedes administrar usuarios.');
  }
  if (!isRole(input.role)) {
    throw new ValidationError('Rol inválido.');
  }
  if (!canManageRole(actor.role, input.role)) {
    throw new PermissionError('Tu rol no puede asignar ese rol.');
  }
  const target = await db.users.get(userId);
  if (!target) throw new ValidationError('El usuario no existe.');
  if (target.role === 'owner' && actor.role !== 'owner') {
    throw new PermissionError('Solo el dueño puede modificar al dueño.');
  }
  if (!canManageRole(actor.role, target.role) && actor.id !== target.id) {
    throw new PermissionError('Tu rol no puede modificar a ese usuario.');
  }
  if (actor.id === target.id && input.role !== target.role) {
    throw new ValidationError('No puedes cambiar tu propio rol.');
  }
  if (actor.id === target.id && !input.active) {
    throw new ValidationError('No puedes desactivar tu propia cuenta.');
  }
  if (target.role === 'owner' && (!input.active || input.role !== 'owner')) {
    const owners = await db.users.where('role').equals('owner').toArray();
    if (owners.filter((user) => user.active && !user.deleted).length <= 1) {
      throw new ValidationError('Debe existir al menos un dueño activo.');
    }
  }

  const name = requiredText(input.name, 'El nombre', 2, 80);
  const roleChanged = target.role !== input.role;
  const next: User = {
    ...target,
    name,
    role: input.role,
    active: input.active,
    permissions: roleChanged ? permissionsForRole(input.role) : target.permissions,
    updatedAt: nowIso(),
  };

  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.put(next);
    await enqueueUser(next);
    await logAudit({
      user: actor,
      action: 'users.update',
      entity: 'users',
      entityId: next.id,
      details: `Usuario "${next.username}" actualizado (rol ${next.role}, activo ${next.active}).`,
    });
  });

  return next;
}

export async function resetUserPassword(
  actorInput: Pick<User, 'id'>,
  userId: string,
  newPassword: string,
): Promise<void> {
  const actor = await freshActor(actorInput);
  if (!can(actor, 'users.manage')) {
    throw new PermissionError('No puedes administrar usuarios.');
  }
  const target = await db.users.get(userId);
  if (!target) throw new ValidationError('El usuario no existe.');
  if (target.role === 'owner' && actor.id !== target.id) {
    throw new PermissionError('Solo el dueño puede cambiar su propia contraseña.');
  }
  if (target.role !== 'owner' && !canManageRole(actor.role, target.role) && actor.id !== target.id) {
    throw new PermissionError('Tu rol no puede cambiar esa contraseña.');
  }
  assertValidPassword(newPassword);
  const secret = await hashSecret(newPassword);
  const updated: User = {
    ...target,
    passwordHash: secret.hash,
    passwordSalt: secret.salt,
    passwordIterations: secret.iterations,
    mustChangePassword: true,
    failedAttempts: 0,
    lockedUntil: undefined,
    updatedAt: nowIso(),
  };
  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.put(updated);
    await enqueueUser(updated);
    await logAudit({
      user: actor,
      action: 'users.reset_password',
      entity: 'users',
      entityId: updated.id,
      details: 'Contraseña restablecida por un administrador.',
    });
  });
}

export async function changeOwnPassword(
  actorInput: Pick<User, 'id'>,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const actor = await freshActor(actorInput);
  const valid = await verifySecret(currentPassword, {
    hash: actor.passwordHash,
    salt: actor.passwordSalt,
    iterations: actor.passwordIterations,
  });
  if (!valid) throw new AuthError('La contraseña actual no es correcta.');
  assertValidPassword(newPassword);
  if (currentPassword === newPassword) {
    throw new ValidationError('La nueva contraseña debe ser diferente.');
  }
  const secret = await hashSecret(newPassword);
  const updated: User = {
    ...actor,
    passwordHash: secret.hash,
    passwordSalt: secret.salt,
    passwordIterations: secret.iterations,
    mustChangePassword: false,
    updatedAt: nowIso(),
  };
  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.put(updated);
    await enqueueUser(updated);
    await logAudit({
      user: actor,
      action: 'auth.password_change',
      entity: 'users',
      entityId: actor.id,
      details: 'Contraseña actualizada por el usuario.',
    });
  });
}

export async function setOwnPin(actorInput: Pick<User, 'id'>, pin: string): Promise<void> {
  const actor = await freshActor(actorInput);
  assertValidPin(pin);
  const secret = await hashPin(pin);
  const updated: User = {
    ...actor,
    pinHash: secret.hash,
    pinSalt: secret.salt,
    pinIterations: secret.iterations,
    updatedAt: nowIso(),
  };
  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.put(updated);
    await enqueueUser(updated);
    await logAudit({
      user: actor,
      action: 'auth.pin_set',
      entity: 'users',
      entityId: actor.id,
      details: 'PIN de desbloqueo configurado.',
    });
  });
}

export async function removeOwnPin(actorInput: Pick<User, 'id'>): Promise<void> {
  const actor = await freshActor(actorInput);
  const updated: User = {
    ...actor,
    pinHash: undefined,
    pinSalt: undefined,
    pinIterations: undefined,
    updatedAt: nowIso(),
  };
  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    await db.users.put(updated);
    await enqueueUser(updated);
    await logAudit({
      user: actor,
      action: 'auth.pin_remove',
      entity: 'users',
      entityId: actor.id,
      details: 'PIN de desbloqueo eliminado.',
    });
  });
}

async function verifyUnlockSecret(
  userId: string,
  secret: string,
  mode: 'pin' | 'password',
): Promise<boolean> {
  const user = await db.users.get(userId);
  if (!user || !user.active || user.deleted) return false;

  const now = new Date();
  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > now.getTime()) {
    return false;
  }

  const hash = mode === 'pin' ? user.pinHash : user.passwordHash;
  const salt = mode === 'pin' ? user.pinSalt : user.passwordSalt;
  const iterations = mode === 'pin' ? user.pinIterations : user.passwordIterations;
  if (!hash || !salt || !iterations) return false;

  const valid = await verifySecret(secret, { hash, salt, iterations });
  if (!valid) {
    await recordFailedAttempt(
      user,
      'auth.unlock_failed',
      `Intento fallido de desbloqueo con ${mode === 'pin' ? 'PIN' : 'contraseña'}`,
    );
    return false;
  }

  const timestamp = now.toISOString();
  await db.transaction('rw', [db.users, db.auditLogs, db.outbox], async () => {
    // Igual que el login: no se toca updatedAt para no pisar cambios remotos.
    await db.users.update(user.id, { failedAttempts: 0, lockedUntil: undefined });
    const log = {
      id: newId('aud'),
      userId: user.id,
      userName: user.name,
      action: 'auth.unlock',
      entity: 'users',
      entityId: user.id,
      details: `Desbloqueo con ${mode === 'pin' ? 'PIN' : 'contraseña'}.`,
      device: deviceLabel(),
      createdAt: timestamp,
    };
    await db.auditLogs.add(log);
    await enqueueOutbox('auditLogs', log.id, 'upsert', log);
  });

  return true;
}

export async function verifyUnlockPin(userId: string, pin: string): Promise<boolean> {
  return verifyUnlockSecret(userId, pin, 'pin');
}

export async function verifyUnlockPassword(userId: string, password: string): Promise<boolean> {
  return verifyUnlockSecret(userId, password, 'password');
}

export async function setIdleMinutes(
  actorInput: Pick<User, 'id'>,
  minutes: number,
): Promise<void> {
  const actor = await freshActor(actorInput);
  if (!can(actor, 'settings.manage')) {
    throw new PermissionError('Solo el dueño puede cambiar la seguridad.');
  }
  await setSetting('security.idleMinutes', Math.max(1, Math.min(120, Math.round(minutes))));
  await logAudit({
    user: actor,
    action: 'settings.update',
    entity: 'settings',
    details: `Bloqueo por inactividad: ${minutes} minutos.`,
  });
}

export async function getOwner(): Promise<User | undefined> {
  return db.users.where('role').equals('owner').first();
}

export async function getCurrentBusiness() {
  return getBusiness();
}
