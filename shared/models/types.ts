import type { Permission } from '@core/security/permissions';

export type Role = 'owner' | 'manager' | 'cashier';

export type PaymentMethod = 'cash' | 'transfer' | 'card' | 'credit';
export type CreditPaymentMethod = 'cash' | 'transfer' | 'card';
export type SaleStatus = 'completed';
export type CashSessionStatus = 'open' | 'closed';
export type StockMovementType =
  | 'initial'
  | 'sale'
  | 'purchase'
  | 'adjustment_in'
  | 'adjustment_out';
export type CashMovementType = 'sale' | 'credit_payment' | 'deposit' | 'withdrawal';

export interface BaseEntity {
  createdAt: string;
  updatedAt: string;
  deleted?: boolean;
}

export interface Business {
  id: string;
  name: string;
  slogan?: string;
  address?: string;
  phone?: string;
  currency: 'DOP';
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface User extends BaseEntity {
  id: string;
  name: string;
  username: string;
  role: Role;
  permissions: Permission[];
  active: boolean;
  passwordHash: string;
  passwordSalt: string;
  passwordIterations: number;
  pinHash?: string;
  pinSalt?: string;
  pinIterations?: number;
  mustChangePassword: boolean;
  failedAttempts: number;
  lockedUntil?: string;
  lastLoginAt?: string;
}

export interface Product extends BaseEntity {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  unit: string;
  costCents: number;
  priceCents: number;
  stock: number;
  minStock: number;
  active: boolean;
}

export interface StockMovement extends BaseEntity {
  id: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  qty: number;
  stockAfter: number;
  referenceId?: string;
  reason?: string;
  userId: string;
  userName: string;
}

export interface SaleItem {
  productId: string;
  name: string;
  barcode: string;
  qty: number;
  unitPriceCents: number;
  unitCostCents: number;
  lineTotalCents: number;
}

export interface Sale extends BaseEntity {
  id: string;
  number: string;
  items: SaleItem[];
  subtotalCents: number;
  discountCents: number;
  discountPercent: number;
  totalCents: number;
  costCents: number;
  profitCents: number;
  paymentMethod: PaymentMethod;
  amountPaidCents: number;
  changeCents: number;
  customerId?: string;
  customerName?: string;
  userId: string;
  userName: string;
  cashSessionId: string;
  status: SaleStatus;
  note?: string;
  deviceCode: string;
}

export interface Customer extends BaseEntity {
  id: string;
  name: string;
  phone: string;
  address?: string;
  notes?: string;
}

export interface CreditPayment extends BaseEntity {
  id: string;
  customerId: string;
  customerName: string;
  saleId?: string;
  amountCents: number;
  method: CreditPaymentMethod;
  userId: string;
  userName: string;
  note?: string;
}

export interface CashSession extends BaseEntity {
  id: string;
  code: string;
  deviceCode: string;
  deviceId?: string;
  openedBy: string;
  openedByName: string;
  openedAt: string;
  openingCents: number;
  closedBy?: string;
  closedByName?: string;
  closedAt?: string;
  expectedCents?: number;
  countedCents?: number;
  differenceCents?: number;
  status: CashSessionStatus;
  notes?: string;
}

export interface CashMovement extends BaseEntity {
  id: string;
  sessionId: string;
  type: CashMovementType;
  amountCents: number;
  referenceId?: string;
  note?: string;
  userId: string;
  userName: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  entity: string;
  entityId?: string;
  details?: string;
  device: string;
  createdAt: string;
}

export type SyncEntity =
  | 'business'
  | 'users'
  | 'products'
  | 'stockMovements'
  | 'customers'
  | 'sales'
  | 'creditPayments'
  | 'cashSessions'
  | 'cashMovements'
  | 'auditLogs';

export interface OutboxItem {
  id: string;
  entity: SyncEntity;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface SettingRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface Counter {
  key: string;
  value: number;
  updatedAt: string;
}

export interface CustomerDebt {
  customer: Customer;
  totalCreditCents: number;
  totalPaidCents: number;
  balanceCents: number;
  lastActivityAt?: string;
  openSales: number;
}

export interface LedgerEntry {
  id: string;
  kind: 'sale' | 'payment';
  date: string;
  description: string;
  chargeCents: number;
  paymentCents: number;
  balanceCents: number;
  reference?: string;
}

export interface DashboardSummary {
  todaySalesCents: number;
  todayTickets: number;
  averageTicketCents: number;
  todayProfitCents: number;
  receivablesCents: number;
  customersWithDebt: number;
  lowStockCount: number;
  cashExpectedCents: number | null;
  cashSessionOpen: boolean;
  recentSales: Sale[];
  lastSevenDays: Array<{ date: string; label: string; totalCents: number }>;
  topProducts: Array<{ productId: string; name: string; qty: number; totalCents: number }>;
}

export interface ReportSummary {
  from: string;
  to: string;
  salesCents: number;
  tickets: number;
  averageTicketCents: number;
  costCents: number;
  profitCents: number;
  discountCents: number;
  cashCents: number;
  transferCents: number;
  cardCents: number;
  creditCents: number;
  creditPaymentsCents?: number;
  salesByDay: Array<{ date: string; label: string; totalCents: number; tickets: number }>;
  topProducts: Array<{ productId: string; name: string; qty: number; totalCents: number }>;
  lowStock: Product[];
  receivablesCents: number;
  customersWithDebt: number;
}
