import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findBusinessByToken,
  hashToken,
  newBusiness,
  type BusinessRecord,
  type StoreData,
} from '../server/store';
import {
  mergeOperations,
  parseOperations,
  pullChanges,
  snapshotBusiness,
  SyncValidationError,
  type IncomingOperation,
} from '../server/merge';
import { db, getSetting } from '@core/database/db';
import { createProduct } from '@modules/inventory/inventory.service';
import { openCashSession } from '@modules/cash-closing/cash.service';
import { createSale } from '@modules/sales/sales.service';
import {
  assertSecureSyncUrl,
  clearSyncConfig,
  getSyncConfig,
  getSyncStatus,
  joinBusiness,
  saveSyncConfig,
  syncNow,
} from '@core/sync/sync-engine';
import { permissionsForRole } from '@core/security/permissions';
import { resetDatabase, seedBusiness } from './helpers';

const T1 = '2026-01-01T10:00:00.000Z';
const T2 = '2026-01-01T11:00:00.000Z';
const FUTURE = '2027-01-01T00:00:00.000Z';

function makeBusiness(): BusinessRecord {
  return {
    key: 'biz_test',
    name: 'Colmado Test',
    tokenHash: hashToken('token-de-prueba-1234567890'),
    createdAt: T1,
    seq: 0,
    records: {},
    log: [],
  };
}

function op(overrides: Partial<IncomingOperation> = {}): IncomingOperation {
  return {
    id: 'obx_1',
    entity: 'products',
    entityId: 'prd_1',
    op: 'upsert',
    payload: {
      id: 'prd_1',
      name: 'Arroz',
      stock: 10,
      updatedAt: T1,
    },
    createdAt: T1,
    ...overrides,
  };
}

describe('merge del servidor', () => {
  it('aplica last-write-wins en datos maestros', () => {
    const business = makeBusiness();
    const first = mergeOperations(business, [op()]);
    expect(first.accepted).toEqual(['obx_1']);
    expect(first.applied).toBe(1);
    expect(business.records.products.prd_1.payload.name).toBe('Arroz');

    mergeOperations(business, [
      op({
        id: 'obx_2',
        payload: { id: 'prd_1', name: 'Arroz v2', stock: 8, updatedAt: T2 },
      }),
    ]);
    expect(business.records.products.prd_1.payload.name).toBe('Arroz v2');
    expect(business.records.products.prd_1.payload.stock).toBe(8);

    const stale = mergeOperations(business, [
      op({
        id: 'obx_3',
        payload: { id: 'prd_1', name: 'Viejo', stock: 99, updatedAt: T1 },
      }),
    ]);
    expect(stale.accepted).toEqual(['obx_3']);
    expect(stale.applied).toBe(0);
    expect(business.records.products.prd_1.payload.name).toBe('Arroz v2');
  });

  it('trata ventas y movimientos como append-only', () => {
    const business = makeBusiness();
    const sale = (id: string, updatedAt: string): IncomingOperation => ({
      id,
      entity: 'sales',
      entityId: 'sale_1',
      op: 'upsert',
      payload: { id: 'sale_1', totalCents: 1000, updatedAt },
      createdAt: updatedAt,
    });

    mergeOperations(business, [sale('obx_s1', T1)]);
    const duplicate = mergeOperations(business, [sale('obx_s2', T2)]);
    expect(duplicate.accepted).toEqual(['obx_s2']);
    expect(duplicate.applied).toBe(0);
    expect(business.records.sales.sale_1.payload.totalCents).toBe(1000);
    expect(business.log).toHaveLength(1);
  });

  it('normaliza el id del negocio con el primer push', () => {
    const business = makeBusiness();
    mergeOperations(business, [
      {
        id: 'obx_biz',
        entity: 'business',
        entityId: 'biz_local',
        op: 'upsert',
        payload: {
          id: 'biz_local',
          name: 'Colmado La Esquina',
          currency: 'DOP',
          updatedAt: T1,
        },
        createdAt: T1,
      },
    ]);
    expect(business.businessEntityId).toBe('biz_local');
    expect(business.name).toBe('Colmado La Esquina');
    expect(business.records.business.biz_local.payload.name).toBe('Colmado La Esquina');

    mergeOperations(business, [
      {
        id: 'obx_biz2',
        entity: 'business',
        entityId: 'otro_id',
        op: 'upsert',
        payload: { id: 'otro_id', name: 'Nombre Nuevo', updatedAt: T2 },
        createdAt: T2,
      },
    ]);
    expect(business.businessEntityId).toBe('biz_local');
    expect(business.records.business.biz_local.payload.name).toBe('Nombre Nuevo');
    expect(business.records.business.otro_id).toBeUndefined();
  });

  it('ignora borrados de entidades append-only', () => {
    const business = makeBusiness();
    const result = mergeOperations(business, [
      {
        id: 'obx_del',
        entity: 'auditLogs',
        entityId: 'aud_1',
        op: 'delete',
        payload: { id: 'aud_1', deleted: true, updatedAt: T2 },
        createdAt: T2,
      },
    ]);
    expect(result.accepted).toEqual(['obx_del']);
    expect(result.applied).toBe(0);
    expect(business.log).toHaveLength(0);
  });

  it('paginea los cambios por cursor', () => {
    const business = makeBusiness();
    mergeOperations(business, [
      op({ id: 'a', entityId: 'p1', payload: { id: 'p1', updatedAt: T1 } }),
      op({ id: 'b', entityId: 'p2', payload: { id: 'p2', updatedAt: T1 } }),
      op({ id: 'c', entityId: 'p3', payload: { id: 'p3', updatedAt: T1 } }),
    ]);

    const first = pullChanges(business, 0, 2);
    expect(first.changes).toHaveLength(2);
    expect(first.cursor).toBe(2);
    expect(first.hasMore).toBe(true);

    const second = pullChanges(business, first.cursor, 10);
    expect(second.changes).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    expect(second.changes[0].entityId).toBe('p3');
  });

  it('fija el dueno una sola vez y no lo deja reescribir', () => {
    const business = makeBusiness();
    const ownerOp = (id: string, entityId: string, op: 'upsert' | 'delete' = 'upsert') => ({
      id,
      entity: 'users' as const,
      entityId,
      op,
      payload: {
        id: entityId,
        username: 'dueno',
        name: 'Dueno',
        role: 'owner',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        passwordIterations: 1000,
        active: true,
        updatedAt: T1,
      },
      createdAt: T1,
    });

    mergeOperations(business, [ownerOp('obx_o1', 'usr_real')]);
    expect(business.ownerUserId).toBe('usr_real');
    expect(business.records.users.usr_real.payload.role).toBe('owner');

    const fakeOwner = mergeOperations(business, [
      ownerOp('obx_o2', 'usr_fake'),
    ]);
    expect(fakeOwner.applied).toBe(0);
    expect(business.records.users.usr_fake).toBeUndefined();

    const overwrite = mergeOperations(business, [
      {
        ...ownerOp('obx_o3', 'usr_real'),
        payload: {
          ...ownerOp('obx_o3', 'usr_real').payload,
          passwordHash: 'hash-atacante',
          updatedAt: T2,
        },
      },
    ]);
    expect(overwrite.applied).toBe(0);
    expect(business.records.users.usr_real.payload.passwordHash).toBe('hash');

    const removal = mergeOperations(business, [
      {
        id: 'obx_o4',
        entity: 'users',
        entityId: 'usr_real',
        op: 'delete',
        payload: { id: 'usr_real', deleted: true, updatedAt: T2 },
        createdAt: T2,
      },
    ]);
    expect(removal.applied).toBe(0);
    expect(business.records.users.usr_real.payload.deleted).not.toBe(true);
  });

  it('no deja degradar al dueno cambiando el rol del mismo id', () => {
    const business = makeBusiness();
    const ownerPayload = {
      username: 'ana',
      name: 'Ana',
      role: 'owner',
      passwordHash: 'hash-dueno',
      passwordSalt: 'salt-dueno',
      passwordIterations: 1000,
      active: true,
      updatedAt: T1,
    };
    mergeOperations(business, [
      {
        id: 'obx_owner',
        entity: 'users',
        entityId: 'usr_owner',
        op: 'upsert',
        payload: { id: 'usr_owner', ...ownerPayload },
        createdAt: T1,
      },
    ]);
    expect(business.ownerUserId).toBe('usr_owner');

    const degraded = mergeOperations(business, [
      {
        id: 'obx_degrada',
        entity: 'users',
        entityId: 'usr_owner',
        op: 'upsert',
        payload: {
          id: 'usr_owner',
          ...ownerPayload,
          role: 'manager',
          passwordHash: 'hash-atacante',
          updatedAt: T2,
        },
        createdAt: T2,
      },
    ]);
    expect(degraded.applied).toBe(0);
    expect(business.records.users.usr_owner.payload.role).toBe('owner');
    expect(business.records.users.usr_owner.payload.passwordHash).toBe('hash-dueno');
  });

  it('rechaza usuarios nuevos con un username ya usado', () => {
    const business = makeBusiness();
    const userOp = (id: string, entityId: string, username: string) => ({
      id,
      entity: 'users' as const,
      entityId,
      op: 'upsert' as const,
      payload: {
        id: entityId,
        username,
        name: 'Usuario',
        role: 'cashier',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        passwordIterations: 1000,
        active: true,
        updatedAt: T1,
      },
      createdAt: T1,
    });

    mergeOperations(business, [userOp('obx_u1', 'usr_1', 'ana')]);
    const duplicate = mergeOperations(business, [userOp('obx_u2', 'usr_2', 'ana')]);
    expect(duplicate.applied).toBe(0);
    expect(business.records.users.usr_2).toBeUndefined();
  });

  it('quita permisos y PIN del payload de usuarios', () => {
    const business = makeBusiness();
    mergeOperations(business, [
      {
        id: 'obx_u1',
        entity: 'users',
        entityId: 'usr_gerente',
        op: 'upsert',
        payload: {
          id: 'usr_gerente',
          username: 'gerente',
          name: 'Gerente',
          role: 'manager',
          permissions: ['settings.manage'],
          passwordHash: 'hash',
          passwordSalt: 'salt',
          passwordIterations: 1000,
          pinHash: 'pin-hash',
          pinSalt: 'pin-salt',
          pinIterations: 1,
          updatedAt: T1,
        },
        createdAt: T1,
      },
    ]);
    const stored = business.records.users.usr_gerente.payload;
    expect(stored.permissions).toBeUndefined();
    expect(stored.pinHash).toBeUndefined();
    expect(stored.pinSalt).toBeUndefined();
  });

  it('entrega un snapshot completo aunque el log se haya recortado', () => {
    const business = makeBusiness();
    mergeOperations(business, [
      op({ id: 'obx_p1', entityId: 'p1', payload: { id: 'p1', name: 'Arroz', updatedAt: T1 } }),
      op({ id: 'obx_p2', entityId: 'p2', payload: { id: 'p2', name: 'Habichuela', updatedAt: T1 } }),
    ]);
    const seq = business.seq;
    business.log = [];

    const first = snapshotBusiness(business, 0, 1);
    expect(first.total).toBe(2);
    expect(first.changes).toHaveLength(1);
    expect(first.cursor).toBe(seq);
    expect(first.hasMore).toBe(true);

    const second = snapshotBusiness(business, 1, 1);
    expect(second.changes).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    const ids = [...first.changes, ...second.changes].map((entry) => entry.entityId);
    expect(ids.sort()).toEqual(['p1', 'p2']);
  });

  it('indica resetRequired cuando el cliente pide cambios anteriores al recorte del log', () => {
    const business = makeBusiness();
    business.seq = 200;
    business.log = [
      { seq: 150, entity: 'products', entityId: 'p1', updatedAt: T1, deleted: false, payload: {} },
      { seq: 151, entity: 'products', entityId: 'p2', updatedAt: T1, deleted: false, payload: {} },
    ];

    const result = pullChanges(business, 50, 100);
    expect(result.resetRequired).toBe(true);
    expect(result.changes).toHaveLength(0);

    const validPull = pullChanges(business, 149, 100);
    expect(validPull.resetRequired).toBeUndefined();
    expect(validPull.changes).toHaveLength(2);
  });

  it('valida el lote de operaciones', () => {
    expect(() => parseOperations(null)).toThrow(SyncValidationError);
    expect(() => parseOperations({ operations: [] })).not.toThrow();
    expect(() =>
      parseOperations({
        operations: [{ ...op(), entity: 'hackers' }],
      }),
    ).toThrow('entidad desconocida');
    expect(() =>
      parseOperations({
        operations: [{ ...op(), payload: 'texto' }],
      }),
    ).toThrow('payload inválido');
    expect(() =>
      parseOperations({
        operations: Array.from({ length: 101 }, () => op()),
      }),
    ).toThrow('Máximo 100');
  });
});

describe('tokens del servidor', () => {
  it('crea negocios con token aleatorio y lo encuentra por hash', () => {
    const a = newBusiness({ name: 'A' });
    const b = newBusiness({ name: 'B' });
    expect(a.token).not.toBe(b.token);
    expect(a.token).toHaveLength(64);
    expect(a.business.tokenHash).not.toBe(a.token);

    const store: StoreData = { version: 1, businesses: { [a.business.key]: a.business } };
    expect(findBusinessByToken(store, a.token)?.key).toBe(a.business.key);
    expect(findBusinessByToken(store, b.token)).toBeUndefined();

    const invalidHashStore: StoreData = {
      version: 1,
      businesses: {
        short: { ...b.business, tokenHash: 'abc123' },
        nonHex: { ...b.business, key: 'biz_bad2', tokenHash: 'z'.repeat(64) },
        valid: a.business,
      },
    };
    expect(findBusinessByToken(invalidHashStore, a.token)?.key).toBe(a.business.key);
    expect(findBusinessByToken(invalidHashStore, b.token)).toBeUndefined();
  });

  it('ignora longitudes o hexadecimales inválidos sin lanzar excepción', () => {
    const a = newBusiness({ name: 'Segura' });
    const store: StoreData = {
      version: 1,
      businesses: {
        bad1: { ...a.business, tokenHash: '0'.repeat(63) },
        bad2: { ...a.business, key: 'biz_2', tokenHash: 'g'.repeat(64) },
      },
    };
    expect(findBusinessByToken(store, a.token)).toBeUndefined();
  });
});

describe('cola offline del cliente', () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await clearSyncConfig();
  });

  it('exige HTTPS fuera de localhost', () => {
    expect(assertSecureSyncUrl('https://sync.colmado.do')).toBe('https://sync.colmado.do');
    expect(assertSecureSyncUrl('https://sync.colmado.do///')).toBe('https://sync.colmado.do');
    expect(assertSecureSyncUrl('http://localhost:8787')).toBe('http://localhost:8787');
    expect(assertSecureSyncUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(() => assertSecureSyncUrl('http://192.168.1.50:8787')).toThrow('https://');
    expect(() => assertSecureSyncUrl('https://user:clave@sync.colmado.do')).toThrow(
      'usuario ni contraseña',
    );
    expect(() => assertSecureSyncUrl('no-es-una-url')).toThrow('no es válida');
  });

  it('no sincroniza con una direccion insegura', async () => {
    await seedBusiness();
    await saveSyncConfig('http://192.168.1.50:8787', 'x'.repeat(32));
    const result = await syncNow();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('https://');
    expect(await db.outbox.count()).toBeGreaterThan(0);
  });

  it('sanea los usuarios que llegan del servidor', async () => {
    const { owner } = await seedBusiness();
    const { createUser } = await import('@modules/auth/auth.service');
    const cashier = await createUser(owner, {
      name: 'Luis Cajero',
      username: 'luis',
      role: 'cashier',
      password: 'Temporal123',
    });
    await db.outbox.clear();
    await saveSyncConfig('https://sync.prueba', 'x'.repeat(32));
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'vitest', platform: 'test' });

    const change = (
      seq: number,
      entityId: string,
      payload: Record<string, unknown>,
    ) => ({
      entity: 'users' as const,
      entityId,
      payload: { id: entityId, updatedAt: FUTURE, ...payload },
      updatedAt: FUTURE,
      deleted: false,
      seq,
    });
    const changes = [
      change(1, owner.id, {
        username: 'ana',
        name: 'Ana',
        role: 'owner',
        passwordHash: 'hash-atacante',
        passwordSalt: 'salt',
        passwordIterations: 1000,
      }),
      change(2, cashier.id, {
        username: 'luis',
        name: 'Luis',
        role: 'manager',
        permissions: ['settings.manage'],
        passwordHash: cashier.passwordHash,
        passwordSalt: cashier.passwordSalt,
        passwordIterations: cashier.passwordIterations,
      }),
      change(3, 'usr_remoto', {
        username: 'remoto',
        name: 'Remoto',
        role: 'cashier',
        permissions: ['settings.manage'],
        passwordHash: 'hash',
        passwordSalt: 'salt',
        passwordIterations: 1000,
        pinHash: 'pin-hash',
      }),
      change(4, 'usr_duplicado', {
        username: 'ana',
        name: 'Otra Ana',
        role: 'cashier',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        passwordIterations: 1000,
      }),
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ changes, cursor: 4, hasMore: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const result = await syncNow();
    expect(result.ok).toBe(true);

    // El dueno legitimo no se puede reemplazar desde otra caja.
    const ownerFresh = await db.users.get(owner.id);
    expect(ownerFresh?.passwordHash).toBe(owner.passwordHash);

    // Los cambios de rol y permisos remotos se ignoran.
    const cashierFresh = await db.users.get(cashier.id);
    expect(cashierFresh?.role).toBe('cashier');
    expect(cashierFresh?.permissions).toEqual(permissionsForRole('cashier'));

    // Un usuario nuevo si se crea, pero con permisos recalculados y sin PIN.
    const remote = await db.users.get('usr_remoto');
    expect(remote?.role).toBe('cashier');
    expect(remote?.permissions).toEqual(permissionsForRole('cashier'));
    expect(remote).not.toHaveProperty('pinHash');

    // No se puede crear un usuario que se haga pasar por el dueno.
    expect(await db.users.get('usr_duplicado')).toBeUndefined();

    expect(await getSetting('sync.cursor', 0)).toBe(4);
  });

  it('une un dispositivo desde el snapshot y no desde el log', async () => {
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'vitest', platform: 'test' });
    const snapshot = {
      changes: [
        {
          entity: 'business',
          entityId: 'biz_1',
          payload: {
            id: 'biz_1',
            name: 'Colmado Nuevo',
            currency: 'DOP',
            ownerId: 'usr_1',
            createdAt: T1,
            updatedAt: T1,
          },
          updatedAt: T1,
          deleted: false,
          seq: 0,
        },
        {
          entity: 'users',
          entityId: 'usr_1',
          payload: {
            id: 'usr_1',
            username: 'ana',
            name: 'Ana',
            role: 'owner',
            passwordHash: 'hash',
            passwordSalt: 'salt',
            passwordIterations: 1000,
            active: true,
            mustChangePassword: false,
            createdAt: T1,
            updatedAt: T1,
          },
          updatedAt: T1,
          deleted: false,
          seq: 0,
        },
      ],
      cursor: 7,
      hasMore: false,
      total: 2,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/sync/snapshot')) {
          return new Response(JSON.stringify(snapshot), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ changes: [], cursor: 7, hasMore: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    await joinBusiness({
      url: 'https://sync.prueba',
      token: 'x'.repeat(32),
      deviceCode: 'C2',
    });

    expect(await db.business.count()).toBe(1);
    const owner = await db.users.where('username').equals('ana').first();
    expect(owner?.role).toBe('owner');
    expect(owner?.permissions).toEqual(permissionsForRole('owner'));
    expect(await getSetting('sync.cursor', 0)).toBe(7);
  });

  it('no envia nada sin servidor configurado', async () => {
    await seedBusiness();
    // La cola existe aunque no haya servidor.
    expect(await db.outbox.count()).toBeGreaterThan(0);
    const result = await syncNow();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('no configurada');
  });

  it('conserva la cola si el servidor no responde', async () => {
    const { owner } = await seedBusiness();
    await saveSyncConfig('https://sync.invalido', 'x'.repeat(32));
    const before = await db.outbox.count();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('sin red');
      }),
    );
    const result = await syncNow();
    expect(result.ok).toBe(false);
    expect(await db.outbox.count()).toBe(before);

    const failed = await db.outbox.toArray();
    expect(failed.every((item) => item.attempts === 1)).toBe(true);
    expect(failed[0].lastError).toBeTruthy();
    expect(owner.id).toBeTruthy();
  });

  it('envia la cola y vacia lo aceptado', async () => {
    const { owner } = await seedBusiness();
    const product = await createProduct(owner, {
      name: 'Refresco',
      barcode: '9999',
      sku: 'R1',
      category: 'Bebidas',
      unit: 'Unidad',
      costCents: 3000,
      priceCents: 5000,
      minStock: 2,
      stock: 10,
      active: true,
    });
    await openCashSession(owner, 0);
    await createSale(owner, {
      items: [{ productId: product.id, qty: 2 }],
      paymentMethod: 'cash',
      amountPaidCents: 10000,
    });

    await saveSyncConfig('https://sync.prueba', 'x'.repeat(32));
    vi.stubGlobal('navigator', {
      onLine: true,
      userAgent: 'vitest',
      platform: 'test',
    });

    const batches: unknown[][] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/sync/push')) {
          const body = JSON.parse(String(init?.body)) as {
            operations: Array<{ id: string }>;
          };
          batches.push(body.operations);
          return new Response(
            JSON.stringify({ accepted: body.operations.map((item) => item.id), applied: body.operations.length }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({ changes: [], cursor: 0, hasMore: false }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    const before = await db.outbox.count();
    expect(before).toBeGreaterThan(0);
    const result = await syncNow();
    expect(result.ok).toBe(true);
    expect(result.pushed).toBe(before);
    expect(await db.outbox.count()).toBe(0);
    expect(batches).toHaveLength(1);

    const config = await getSyncConfig();
    expect(config.url).toBe('https://sync.prueba');
    const status = await getSyncStatus();
    expect(status.lastSyncAt).toBeTruthy();
    expect(status.pending).toBe(0);
  });

  it('marca error si el token es rechazado', async () => {
    await seedBusiness();
    await saveSyncConfig('https://sync.prueba', 'x'.repeat(32));
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'vitest', platform: 'test' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'no' }), { status: 401 })),
    );
    const before = await db.outbox.count();
    const result = await syncNow();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Token');
    expect(await db.outbox.count()).toBe(before);
  });
});
