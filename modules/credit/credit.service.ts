import { PermissionError, ValidationError } from '@core/errors';
import { db, getDeviceCode } from '@core/database/db';
import { loadActor } from '@core/security/actor';
import { enqueueOutbox, logAudit } from '@core/security/audit';
import { can } from '@core/security/permissions';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';
import { requiredText } from '@core/utils/validation';
import type {
  CashMovement,
  CreditPayment,
  CreditPaymentMethod,
  Customer,
  CustomerDebt,
  LedgerEntry,
  Sale,
  User,
} from '@shared/models/types';
import { getOpenSession } from '@modules/cash-closing/cash.service';

export interface CustomerInput {
  name: string;
  phone: string;
  address?: string;
  notes?: string;
}

export interface PaymentInput {
  customerId: string;
  amountCents: number;
  method: CreditPaymentMethod;
  note?: string;
}

function validateCustomer(input: CustomerInput): CustomerInput {
  const name = requiredText(input.name, 'El nombre del cliente', 2, 100);
  const phone = (input.phone ?? '').trim();
  if (phone && !/^[\d\s()+-]{7,20}$/.test(phone)) {
    throw new ValidationError('El teléfono no tiene un formato válido.');
  }
  return {
    name,
    phone,
    address: input.address?.trim().slice(0, 200) || undefined,
    notes: input.notes?.trim().slice(0, 300) || undefined,
  };
}

async function creditSales(): Promise<Sale[]> {
  const sales = await db.sales.where('paymentMethod').equals('credit').toArray();
  return sales.filter((sale) => !sale.deleted && sale.status === 'completed');
}

async function allPayments(): Promise<CreditPayment[]> {
  const payments = await db.creditPayments.toArray();
  return payments.filter((payment) => !payment.deleted);
}

export async function computeCustomerBalance(customerId: string): Promise<{
  totalCreditCents: number;
  totalPaidCents: number;
  balanceCents: number;
  lastActivityAt?: string;
  openSales: number;
}> {
  const [sales, payments] = await Promise.all([
    db.sales.where('customerId').equals(customerId).toArray(),
    db.creditPayments.where('customerId').equals(customerId).toArray(),
  ]);
  const customerSales = sales.filter(
    (sale) => !sale.deleted && sale.status === 'completed' && sale.paymentMethod === 'credit',
  );
  const customerPayments = payments.filter((payment) => !payment.deleted);
  const totalCreditCents = customerSales.reduce((sum, sale) => sum + sale.totalCents, 0);
  const totalPaidCents = customerPayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  const dates = [
    ...customerSales.map((sale) => sale.createdAt),
    ...customerPayments.map((payment) => payment.createdAt),
  ].sort();

  return {
    totalCreditCents,
    totalPaidCents,
    balanceCents: totalCreditCents - totalPaidCents,
    lastActivityAt: dates.length > 0 ? dates[dates.length - 1] : undefined,
    openSales: customerSales.length,
  };
}

export async function listCustomerDebts(includeZero = false): Promise<CustomerDebt[]> {
  const [customers, sales, payments] = await Promise.all([
    db.customers.toArray(),
    creditSales(),
    allPayments(),
  ]);

  const activeCustomers = customers.filter((customer) => !customer.deleted);

  const salesByCustomer = new Map<string, { totalCredit: number; dates: string[]; count: number }>();
  for (const sale of sales) {
    if (!sale.customerId) continue;
    let entry = salesByCustomer.get(sale.customerId);
    if (!entry) {
      entry = { totalCredit: 0, dates: [], count: 0 };
      salesByCustomer.set(sale.customerId, entry);
    }
    entry.totalCredit += sale.totalCents;
    entry.dates.push(sale.createdAt);
    entry.count += 1;
  }

  const paymentsByCustomer = new Map<string, { totalPaid: number; dates: string[] }>();
  for (const payment of payments) {
    if (!payment.customerId) continue;
    let entry = paymentsByCustomer.get(payment.customerId);
    if (!entry) {
      entry = { totalPaid: 0, dates: [] };
      paymentsByCustomer.set(payment.customerId, entry);
    }
    entry.totalPaid += payment.amountCents;
    entry.dates.push(payment.createdAt);
  }

  const rows: CustomerDebt[] = activeCustomers.map((customer) => {
    const saleInfo = salesByCustomer.get(customer.id);
    const payInfo = paymentsByCustomer.get(customer.id);
    const totalCreditCents = saleInfo?.totalCredit ?? 0;
    const totalPaidCents = payInfo?.totalPaid ?? 0;
    const dates = [
      ...(saleInfo?.dates ?? []),
      ...(payInfo?.dates ?? []),
    ].sort();

    return {
      customer,
      totalCreditCents,
      totalPaidCents,
      balanceCents: totalCreditCents - totalPaidCents,
      lastActivityAt: dates.length > 0 ? dates[dates.length - 1] : undefined,
      openSales: saleInfo?.count ?? 0,
    };
  });

  return rows
    .filter((row) => includeZero || row.balanceCents > 0.001)
    .sort((a, b) => b.balanceCents - a.balanceCents || a.customer.name.localeCompare(b.customer.name));
}

export async function getDebtSummary(): Promise<{ totalCents: number; customers: number }> {
  const rows = await listCustomerDebts(false);
  return {
    totalCents: rows.reduce((sum, row) => sum + row.balanceCents, 0),
    customers: rows.length,
  };
}

export async function getCustomer(customerId: string): Promise<Customer | undefined> {
  return db.customers.get(customerId);
}

export async function listCustomers(): Promise<Customer[]> {
  return (await db.customers.toArray())
    .filter((customer) => !customer.deleted)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCustomerLedger(customerId: string): Promise<{
  customer: Customer;
  entries: LedgerEntry[];
  balanceCents: number;
}> {
  const customer = await db.customers.get(customerId);
  if (!customer || customer.deleted) {
    throw new ValidationError('El cliente no existe.');
  }
  const [sales, payments] = await Promise.all([creditSales(), allPayments()]);
  const customerSales = sales.filter((sale) => sale.customerId === customerId);
  const customerPayments = payments.filter((payment) => payment.customerId === customerId);

  const events: Array<{
    id: string;
    kind: 'sale' | 'payment';
    date: string;
    amountCents: number;
    description: string;
    reference?: string;
  }> = [
    ...customerSales.map((sale) => ({
      id: sale.id,
      kind: 'sale' as const,
      date: sale.createdAt,
      amountCents: sale.totalCents,
      description: `Venta ${sale.number}`,
      reference: sale.number,
    })),
    ...customerPayments.map((payment) => ({
      id: payment.id,
      kind: 'payment' as const,
      date: payment.createdAt,
      amountCents: payment.amountCents,
      description: `Abono${payment.note ? ` · ${payment.note}` : ''}`,
      reference: payment.saleId,
    })),
  ].sort((a, b) => {
    if (a.date === b.date) return a.kind === 'sale' ? -1 : 1;
    return a.date.localeCompare(b.date);
  });

  let balance = 0;
  const entries: LedgerEntry[] = events.map((event) => {
    if (event.kind === 'sale') balance += event.amountCents;
    else balance -= event.amountCents;
    return {
      id: event.id,
      kind: event.kind,
      date: event.date,
      description: event.description,
      chargeCents: event.kind === 'sale' ? event.amountCents : 0,
      paymentCents: event.kind === 'payment' ? event.amountCents : 0,
      balanceCents: balance,
      reference: event.reference,
    };
  });

  return { customer, entries, balanceCents: balance };
}

export async function createCustomer(
  actorInput: Pick<User, 'id'>,
  input: CustomerInput,
): Promise<Customer> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'credit.manage')) {
    throw new PermissionError('No tienes permiso para crear clientes.');
  }
  const data = validateCustomer(input);
  const timestamp = nowIso();
  const customer: Customer = {
    id: newId('cus'),
    name: data.name,
    phone: data.phone,
    address: data.address,
    notes: data.notes,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await db.transaction('rw', [db.customers, db.auditLogs, db.outbox], async () => {
    await db.customers.add(customer);
    await enqueueOutbox('customers', customer.id, 'upsert', customer);
    await logAudit({
      user: actor,
      action: 'customers.create',
      entity: 'customers',
      entityId: customer.id,
      details: `Cliente "${customer.name}" creado.`,
    });
  });
  return customer;
}

export async function updateCustomer(
  actorInput: Pick<User, 'id'>,
  customerId: string,
  input: CustomerInput,
): Promise<Customer> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'credit.manage')) {
    throw new PermissionError('No tienes permiso para editar clientes.');
  }
  const current = await db.customers.get(customerId);
  if (!current || current.deleted) throw new ValidationError('El cliente no existe.');
  const data = validateCustomer(input);
  const updated: Customer = {
    ...current,
    name: data.name,
    phone: data.phone,
    address: data.address,
    notes: data.notes,
    updatedAt: nowIso(),
  };
  await db.transaction('rw', [db.customers, db.auditLogs, db.outbox], async () => {
    await db.customers.put(updated);
    await enqueueOutbox('customers', updated.id, 'upsert', updated);
    await logAudit({
      user: actor,
      action: 'customers.update',
      entity: 'customers',
      entityId: updated.id,
      details: `Cliente "${updated.name}" actualizado.`,
    });
  });
  return updated;
}

export async function deactivateCustomer(
  actorInput: Pick<User, 'id'>,
  customerId: string,
): Promise<void> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'credit.manage')) {
    throw new PermissionError('No tienes permiso para desactivar clientes.');
  }
  const current = await db.customers.get(customerId);
  if (!current) throw new ValidationError('El cliente no existe.');
  const balance = await computeCustomerBalance(customerId);
  if (balance.balanceCents > 0.001) {
    throw new ValidationError('No puedes desactivar un cliente con deuda pendiente.');
  }
  const updated: Customer = { ...current, deleted: true, updatedAt: nowIso() };
  await db.transaction('rw', [db.customers, db.auditLogs, db.outbox], async () => {
    await db.customers.put(updated);
    await enqueueOutbox('customers', updated.id, 'delete', {
      id: updated.id,
      deleted: true,
      updatedAt: updated.updatedAt,
    });
    await logAudit({
      user: actor,
      action: 'customers.deactivate',
      entity: 'customers',
      entityId: updated.id,
      details: `Cliente "${updated.name}" desactivado.`,
    });
  });
}

export async function addCreditPayment(
  actorInput: Pick<User, 'id'>,
  input: PaymentInput,
): Promise<CreditPayment> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'credit.manage')) {
    throw new PermissionError('No tienes permiso para registrar abonos.');
  }
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) {
    throw new ValidationError('El abono debe ser mayor que cero.');
  }

  const deviceCode = await getDeviceCode();
  return db.transaction(
    'rw',
    [
      db.customers,
      db.sales,
      db.creditPayments,
      db.cashSessions,
      db.cashMovements,
      db.auditLogs,
      db.outbox,
      db.settings,
    ],
    async () => {
      const customer = await db.customers.get(input.customerId);
      if (!customer || customer.deleted) {
        throw new ValidationError('El cliente no existe.');
      }
      const balance = await computeCustomerBalance(customer.id);
      const amountCents = Math.round(input.amountCents);
      if (amountCents > balance.balanceCents + 0.001) {
        throw new ValidationError(
          'El abono no puede superar el balance pendiente del cliente.',
        );
      }

      let sessionId: string | undefined;
      if (input.method === 'cash') {
        const session = await getOpenSession(deviceCode);
        if (!session) {
          throw new ValidationError('Abre la caja para registrar abonos en efectivo.');
        }
        sessionId = session.id;
      }

      const timestamp = nowIso();
      const payment: CreditPayment = {
        id: newId('pay'),
        customerId: customer.id,
        customerName: customer.name,
        amountCents,
        method: input.method,
        userId: actor.id,
        userName: actor.name,
        note: input.note?.trim().slice(0, 200) || undefined,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await db.creditPayments.add(payment);
      await enqueueOutbox('creditPayments', payment.id, 'upsert', payment);

      if (sessionId) {
        const movement: CashMovement = {
          id: newId('mov'),
          sessionId,
          type: 'credit_payment',
          amountCents,
          referenceId: payment.id,
          note: `Abono de ${customer.name}`,
          userId: actor.id,
          userName: actor.name,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await db.cashMovements.add(movement);
        await enqueueOutbox('cashMovements', movement.id, 'upsert', movement);
      }

      await logAudit({
        user: actor,
        action: 'credit.payment',
        entity: 'creditPayments',
        entityId: payment.id,
        details: `Abono de ${amountCents} centavos a "${customer.name}".`,
      });
      return payment;
    },
  );
}
