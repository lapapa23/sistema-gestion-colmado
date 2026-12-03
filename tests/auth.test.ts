import { beforeEach, describe, expect, it } from 'vitest';
import { db, getBusiness, getSetting } from '@core/database/db';
import {
  changeOwnPassword,
  createUser,
  login,
  removeOwnPin,
  setOwnPin,
  setIdleMinutes,
  setupBusiness,
  updateUser,
  verifyUnlockPassword,
  verifyUnlockPin,
} from '@modules/auth/auth.service';
import { AuthError, PermissionError } from '@core/errors';
import { resetDatabase, seedBusiness } from './helpers';

beforeEach(async () => {
  await resetDatabase();
});

describe('configuracion del negocio', () => {
  it('crea el negocio y el dueno con la clave cifrada', async () => {
    const { owner, business } = await seedBusiness();
    expect(business.name).toBe('Colmado La Esquina');
    expect(owner.role).toBe('owner');
    expect(owner.passwordHash).not.toContain('ClaveSegura1');
    expect(owner.passwordHash.length).toBeGreaterThan(20);
    expect(owner.failedAttempts).toBe(0);
    expect(await getSetting('device.code', '')).toBe('C1');
    expect(await getSetting('security.idleMinutes', 0)).toBe(15);
  });

  it('impide configurar dos veces el mismo dispositivo', async () => {
    await seedBusiness();
    await expect(
      setupBusiness({
        businessName: 'Otro',
        ownerName: 'Otro Dueno',
        username: 'otro',
        password: 'ClaveSegura1',
        deviceCode: 'C2',
        demoData: false,
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(await db.business.count()).toBe(1);
  });
});

describe('inicio de sesion', () => {
  it('entra con la clave correcta y rechaza la incorrecta', async () => {
    await seedBusiness();
    const result = await login('ANA', 'ClaveSegura1');
    expect(result.user.username).toBe('ana');
    expect(result.session.userId).toBe(result.user.id);
    expect(result.mustChangePassword).toBe(false);

    await expect(login('ana', 'incorrecta')).rejects.toMatchObject({
      name: 'AuthError',
    });
  });

  it('bloquea la cuenta tras cinco intentos fallidos', async () => {
    const { owner } = await seedBusiness();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(login('ana', 'mala')).rejects.toThrow('Usuario o contraseña incorrectos.');
    }

    const locked = await db.users.get(owner.id);
    expect(locked?.failedAttempts).toBe(5);
    expect(locked?.lockedUntil).toBeTruthy();

    // Durante el bloqueo no se verifica la clave, ni siquiera la correcta.
    await expect(login('ana', 'ClaveSegura1')).rejects.toMatchObject({ code: 'LOCKED' });
    await expect(login('ana', 'otra-mala')).rejects.toMatchObject({ code: 'LOCKED' });
    expect((await db.users.get(owner.id))?.failedAttempts).toBe(5);
  });

  it('no revela si el usuario existe', async () => {
    await seedBusiness();
    await expect(login('nadie', 'ClaveSegura1')).rejects.toThrow(
      'Usuario o contraseña incorrectos.',
    );
  });

  it('rechaza el login de un usuario borrado', async () => {
    const { owner } = await seedBusiness();
    await db.users.update(owner.id, { deleted: true });
    await expect(login('ana', 'ClaveSegura1')).rejects.toThrow(
      'Usuario o contraseña incorrectos.',
    );
  });
});

describe('gestion de usuarios', () => {
  it('el dueno crea un cajero que debe cambiar la clave', async () => {
    const { owner } = await seedBusiness();
    const cashier = await createUser(owner, {
      name: 'Luis Cajero',
      username: 'luis',
      role: 'cashier',
      password: 'Temporal123',
    });
    expect(cashier.mustChangePassword).toBe(true);
    expect(cashier.permissions).toContain('sales.create');
    expect(cashier.permissions).not.toContain('reports.view');

    const session = await login('luis', 'Temporal123');
    expect(session.mustChangePassword).toBe(true);

    await changeOwnPassword(cashier, 'Temporal123', 'NuevaClave123');
    await expect(login('luis', 'Temporal123')).rejects.toBeInstanceOf(AuthError);
    const fresh = await login('luis', 'NuevaClave123');
    expect(fresh.mustChangePassword).toBe(false);
  });

  it('el cajero no puede administrar usuarios ni cambiar ajustes', async () => {
    const { owner } = await seedBusiness();
    const cashier = await createUser(owner, {
      name: 'Luis Cajero',
      username: 'luis',
      role: 'cashier',
      password: 'Temporal123',
    });

    await expect(
      createUser(cashier, {
        name: 'Intruso',
        username: 'intruso',
        role: 'cashier',
        password: 'Temporal123',
      }),
    ).rejects.toBeInstanceOf(PermissionError);

    await expect(setIdleMinutes(cashier, 5)).rejects.toBeInstanceOf(PermissionError);
    await expect(setIdleMinutes(owner, 10)).resolves.toBeUndefined();
    expect(await getSetting('security.idleMinutes', 0)).toBe(10);
  });

  it('evita eliminar al ultimo dueno activo', async () => {
    const { owner } = await seedBusiness();
    await expect(
      updateUser(owner, owner.id, { name: owner.name, role: 'owner', active: false }),
    ).rejects.toThrow('No puedes desactivar tu propia cuenta.');
  });

  it('el gerente no puede ascender a nadie a dueno ni tocar al dueno', async () => {
    const { owner } = await seedBusiness();
    const manager = await createUser(owner, {
      name: 'Gerente',
      username: 'gerente',
      role: 'manager',
      password: 'Temporal123',
    });
    const cashier = await createUser(owner, {
      name: 'Luis Cajero',
      username: 'luis',
      role: 'cashier',
      password: 'Temporal123',
    });

    await expect(
      updateUser(manager, cashier.id, {
        name: cashier.name,
        role: 'owner',
        active: true,
      }),
    ).rejects.toBeInstanceOf(PermissionError);

    await expect(
      updateUser(manager, owner.id, {
        name: owner.name,
        role: 'owner',
        active: true,
      }),
    ).rejects.toBeInstanceOf(PermissionError);

    const untouched = await db.users.get(cashier.id);
    expect(untouched?.role).toBe('cashier');
  });
});

describe('PIN y contrasena', () => {
  it('configura y verifica el PIN sin guardarlo en texto plano', async () => {
    const { owner } = await seedBusiness();
    await setOwnPin(owner, '123456');
    const fresh = await db.users.get(owner.id);
    expect(fresh?.pinHash).toBeTruthy();
    expect(fresh?.pinHash).not.toBe('123456');
    expect(await verifyUnlockPin(owner.id, '123456')).toBe(true);
    expect(await verifyUnlockPin(owner.id, '999999')).toBe(false);

    await removeOwnPin(owner);
    expect(await verifyUnlockPin(owner.id, '123456')).toBe(false);
  });

  it('no envia el PIN en la cola de sincronizacion', async () => {
    const { owner } = await seedBusiness();
    await setOwnPin(owner, '123456');
    const queued = await db.outbox.where('entity').equals('users').toArray();
    const mine = queued.filter((item) => item.entityId === owner.id);
    expect(mine.length).toBeGreaterThan(0);
    for (const item of mine) {
      expect(item.payload).not.toHaveProperty('pinHash');
      expect(item.payload).not.toHaveProperty('pinSalt');
      expect(item.payload).not.toHaveProperty('pinIterations');
    }
  });

  it('bloquea el desbloqueo tras cinco fallos y lo audita', async () => {
    const { owner } = await seedBusiness();
    await setOwnPin(owner, '123456');

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(await verifyUnlockPin(owner.id, '000000')).toBe(false);
    }

    const locked = await db.users.get(owner.id);
    expect(locked?.failedAttempts).toBe(5);
    expect(locked?.lockedUntil).toBeTruthy();
    // Ni siquiera el PIN correcto desbloquea mientras dure el castigo.
    expect(await verifyUnlockPin(owner.id, '123456')).toBe(false);

    const failedLogs = await db.auditLogs.where('action').equals('auth.unlock_failed').count();
    expect(failedLogs).toBe(5);
  });

  it('verifica la clave para desbloquear', async () => {
    const { owner } = await seedBusiness();
    expect(await verifyUnlockPassword(owner.id, 'ClaveSegura1')).toBe(true);
    expect(await verifyUnlockPassword(owner.id, 'otra')).toBe(false);
  });

  it('rechaza PIN con formato invalido', async () => {
    const { owner } = await seedBusiness();
    await expect(setOwnPin(owner, '12')).rejects.toThrow('exactamente 6 dígitos');
    await expect(setOwnPin(owner, '1234')).rejects.toThrow('exactamente 6 dígitos');
    await expect(setOwnPin(owner, 'abcdef')).rejects.toThrow('exactamente 6 dígitos');
  });
});

describe('aislamiento del negocio', () => {
  it('el negocio guardado tiene un solo registro y divisa DOP', async () => {
    await seedBusiness();
    const business = await getBusiness();
    expect(business?.currency).toBe('DOP');
    expect(await db.business.count()).toBe(1);
  });
});
