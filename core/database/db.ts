import Dexie, { type Table } from 'dexie';
import { newId } from '@core/utils/id';
import type {
  AuditLog,
  Business,
  CashMovement,
  CashSession,
  Counter,
  CreditPayment,
  Customer,
  OutboxItem,
  Product,
  Sale,
  SettingRecord,
  StockMovement,
  User,
} from '@shared/models/types';

export class ColmadoDatabase extends Dexie {
  business!: Table<Business, string>;
  users!: Table<User, string>;
  products!: Table<Product, string>;
  stockMovements!: Table<StockMovement, string>;
  customers!: Table<Customer, string>;
  sales!: Table<Sale, string>;
  creditPayments!: Table<CreditPayment, string>;
  cashSessions!: Table<CashSession, string>;
  cashMovements!: Table<CashMovement, string>;
  auditLogs!: Table<AuditLog, string>;
  settings!: Table<SettingRecord, string>;
  outbox!: Table<OutboxItem, string>;
  counters!: Table<Counter, string>;

  constructor() {
    super('colmado-db');
    this.version(1).stores({
      business: 'id',
      users: 'id, username, role, updatedAt',
      products: 'id, sku, barcode, name, category, updatedAt',
      stockMovements: 'id, productId, type, referenceId, createdAt',
      customers: 'id, name, phone, updatedAt',
      sales: 'id, number, customerId, userId, cashSessionId, paymentMethod, status, createdAt, updatedAt',
      creditPayments: 'id, customerId, saleId, method, createdAt',
      cashSessions: 'id, status, deviceCode, openedAt, closedAt, updatedAt',
      cashMovements: 'id, sessionId, type, referenceId, createdAt',
      auditLogs: 'id, userId, action, entity, createdAt',
      settings: 'key',
      outbox: 'id, entity, entityId, createdAt',
      counters: 'key',
    });
  }
}

export const db = new ColmadoDatabase();

export async function getBusiness(): Promise<Business | undefined> {
  return db.business.toCollection().first();
}

export async function hasBusiness(): Promise<boolean> {
  return (await db.business.count()) > 0;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const record = await db.settings.get(key);
  return record === undefined ? fallback : (record.value as T);
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value, updatedAt: new Date().toISOString() });
}

export async function nextCounter(key: string): Promise<number> {
  return db.transaction('rw', db.counters, async () => {
    const current = await db.counters.get(key);
    const next = (current?.value ?? 0) + 1;
    await db.counters.put({ key, value: next, updatedAt: new Date().toISOString() });
    return next;
  });
}

export async function getDeviceCode(): Promise<string> {
  return getSetting('device.code', 'C1');
}

export async function getDeviceId(): Promise<string> {
  let id = await getSetting<string>('device.id', '');
  if (!id) {
    id = newId('dev');
    await setSetting('device.id', id);
  }
  return id;
}

export function describeDevice(): string {
  if (typeof navigator === 'undefined') return 'servidor';
  const ua = navigator.userAgent;
  const platform = navigator.platform || 'web';
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) ? 'móvil' : 'escritorio';
  return `${platform} (${mobile})`;
}
