import { PermissionError, ValidationError } from '@core/errors';
import { db, getDeviceCode } from '@core/database/db';
import { loadActor } from '@core/security/actor';
import { enqueueOutbox, logAudit } from '@core/security/audit';
import { can, maxDiscountPercent } from '@core/security/permissions';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';
import { calcSaleTotals, roundQty, toSaleItems, type CartLine } from '@shared/models/sale-math';
import type {
  CashMovement,
  CreditPayment,
  CreditPaymentMethod,
  Customer,
  PaymentMethod,
  Product,
  Sale,
  StockMovement,
  User,
} from '@shared/models/types';
import { getOpenSession } from '@modules/cash-closing/cash.service';

export interface SaleInput {
  clientId?: string;
  items: Array<{ productId: string; qty: number }>;
  discountPercent?: number;
  discountCents?: number;
  paymentMethod: PaymentMethod;
  amountPaidCents: number;
  customerId?: string;
  note?: string;
  initialPaymentMethod?: CreditPaymentMethod;
}

export interface SaleFilter {
  from?: string;
  to?: string;
  paymentMethod?: PaymentMethod;
  userId?: string;
  limit?: number;
}

export async function createSale(
  actorInput: Pick<User, 'id'>,
  input: SaleInput,
): Promise<Sale> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'sales.create')) {
    throw new PermissionError('No tienes permiso para registrar ventas.');
  }
  if (!input.items || input.items.length === 0) {
    throw new ValidationError('Agrega al menos un producto a la venta.');
  }
  if (input.clientId) {
    const existing = await db.sales.get(input.clientId);
    if (existing) return existing;
  }

  const deviceCode = await getDeviceCode();
  const clientId = input.clientId || newId('sale');
  const timestamp = nowIso();

  return db.transaction(
    'rw',
    [
      db.products,
      db.sales,
      db.stockMovements,
      db.cashSessions,
      db.cashMovements,
      db.creditPayments,
      db.customers,
      db.counters,
      db.auditLogs,
      db.outbox,
    ],
    async () => {
      const session = await getOpenSession(deviceCode);
      if (!session) {
        throw new ValidationError('Abre la caja antes de registrar ventas.');
      }

      const lines: CartLine[] = [];
      const products = new Map<string, Product>();

      for (const item of input.items) {
        const qty = roundQty(item.qty);
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new ValidationError('Todas las cantidades deben ser mayores que cero.');
        }
        const product = await db.products.get(item.productId);
        if (!product || product.deleted || !product.active) {
          throw new ValidationError('Uno de los productos ya no está disponible.');
        }
        if (product.unit.toLowerCase() === 'unidad' && !Number.isInteger(qty)) {
          throw new ValidationError(`"${product.name}" se vende por unidad completa.`);
        }
        if (product.stock < qty) {
          throw new ValidationError(
            `Stock insuficiente de "${product.name}". Disponible: ${product.stock}.`,
          );
        }
        products.set(product.id, product);
        lines.push({
          productId: product.id,
          name: product.name,
          barcode: product.barcode,
          qty,
          unitPriceCents: product.priceCents,
          unitCostCents: product.costCents,
          stock: product.stock,
        });
      }

      const mergedLines = new Map<string, CartLine>();
      for (const line of lines) {
        const current = mergedLines.get(line.productId);
        if (current) {
          current.qty = roundQty(current.qty + line.qty);
        } else {
          mergedLines.set(line.productId, { ...line });
        }
      }
      for (const line of mergedLines.values()) {
        const product = products.get(line.productId)!;
        if (line.qty > product.stock) {
          throw new ValidationError(
            `Stock insuficiente de "${line.name}". Disponible: ${product.stock}.`,
          );
        }
      }
      const finalLines = Array.from(mergedLines.values());

      const provisionalSubtotal = finalLines.reduce(
        (sum, line) => sum + Math.round(line.unitPriceCents * line.qty),
        0,
      );
      let discountCents = Math.max(0, Math.round(input.discountCents ?? 0));
      const requestedPercent = Number(input.discountPercent ?? 0);
      if (requestedPercent > 0) {
        discountCents = Math.round((provisionalSubtotal * requestedPercent) / 100);
      }
      if (discountCents > provisionalSubtotal) {
        throw new ValidationError('El descuento no puede superar el subtotal.');
      }
      const effectivePercent =
        provisionalSubtotal > 0 ? (discountCents / provisionalSubtotal) * 100 : 0;
      const limit = maxDiscountPercent(actor.role);
      if (effectivePercent > limit + 0.001) {
        throw new ValidationError(
          `Tu rol permite un descuento máximo de ${limit}%. Solicita autorización.`,
        );
      }
      if (discountCents > 0 && !can(actor, 'sales.discount')) {
        throw new PermissionError('No tienes permiso para aplicar descuentos.');
      }

      const totals = calcSaleTotals(finalLines, discountCents);
      const totalCents = totals.totalCents;
      if (totalCents <= 0) {
        throw new ValidationError('El total de la venta debe ser mayor que cero.');
      }

      let amountPaidCents = Math.round(input.amountPaidCents);
      let changeCents = 0;
      let customer: Customer | undefined;

      if (input.paymentMethod === 'cash') {
        if (amountPaidCents < totalCents) {
          throw new ValidationError('El efectivo recibido no alcanza para cubrir la venta.');
        }
        changeCents = amountPaidCents - totalCents;
      } else if (input.paymentMethod === 'credit') {
        if (!input.customerId) {
          throw new ValidationError('Selecciona un cliente para registrar el fiado.');
        }
        customer = await db.customers.get(input.customerId);
        if (!customer || customer.deleted) {
          throw new ValidationError('El cliente seleccionado no existe.');
        }
        if (amountPaidCents < 0 || amountPaidCents > totalCents) {
          throw new ValidationError('El abono inicial no puede superar el total.');
        }
        changeCents = 0;
      } else {
        amountPaidCents = totalCents;
        changeCents = 0;
      }

      const saleItems = toSaleItems(finalLines);
      const key = 'saleNumber';
      const counter = await db.counters.get(key);
      const nextNumber = (counter?.value ?? 0) + 1;
      await db.counters.put({ key, value: nextNumber, updatedAt: timestamp });
      const number = `${deviceCode}-${String(nextNumber).padStart(6, '0')}`;

      const sale: Sale = {
        id: clientId,
        number,
        items: saleItems,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        discountPercent: Math.round(effectivePercent * 100) / 100,
        totalCents,
        costCents: totals.costCents,
        profitCents: totals.profitCents,
        paymentMethod: input.paymentMethod,
        amountPaidCents,
        changeCents,
        customerId: customer?.id,
        customerName: customer?.name,
        userId: actor.id,
        userName: actor.name,
        cashSessionId: session.id,
        status: 'completed',
        note: input.note?.trim().slice(0, 200) || undefined,
        deviceCode,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      await db.sales.add(sale);
      await enqueueOutbox('sales', sale.id, 'upsert', sale);

      for (const line of finalLines) {
        const product = products.get(line.productId)!;
        const stockAfter = Math.round((product.stock - line.qty) * 1000) / 1000;
        const updatedProduct: Product = {
          ...product,
          stock: stockAfter,
          updatedAt: timestamp,
        };
        await db.products.put(updatedProduct);
        await enqueueOutbox('products', updatedProduct.id, 'upsert', updatedProduct);

        const movement: StockMovement = {
          id: newId('stk'),
          productId: product.id,
          productName: product.name,
          type: 'sale',
          qty: -line.qty,
          stockAfter,
          referenceId: sale.id,
          reason: `Venta ${sale.number}`,
          userId: actor.id,
          userName: actor.name,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await db.stockMovements.add(movement);
        await enqueueOutbox('stockMovements', movement.id, 'upsert', movement);
      }

      const initialPayMethod = input.initialPaymentMethod ?? 'cash';
      const cashAmount =
        input.paymentMethod === 'cash'
          ? totalCents
          : input.paymentMethod === 'credit' && initialPayMethod === 'cash'
            ? amountPaidCents
            : 0;

      if (cashAmount > 0) {
        const movement: CashMovement = {
          id: newId('mov'),
          sessionId: session.id,
          type: 'sale',
          amountCents: cashAmount,
          referenceId: sale.id,
          note: `Venta ${sale.number}`,
          userId: actor.id,
          userName: actor.name,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await db.cashMovements.add(movement);
        await enqueueOutbox('cashMovements', movement.id, 'upsert', movement);
      }

      if (input.paymentMethod === 'credit' && amountPaidCents > 0) {
        const payment: CreditPayment = {
          id: newId('pay'),
          customerId: customer!.id,
          customerName: customer!.name,
          saleId: sale.id,
          amountCents: amountPaidCents,
          method: initialPayMethod,
          userId: actor.id,
          userName: actor.name,
          note: 'Abono inicial',
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await db.creditPayments.add(payment);
        await enqueueOutbox('creditPayments', payment.id, 'upsert', payment);
      }

      await logAudit({
        user: actor,
        action: 'sales.create',
        entity: 'sales',
        entityId: sale.id,
        details: `Venta ${sale.number} por ${totalCents} centavos (${input.paymentMethod}).`,
      });

      return sale;
    },
  );
}

export async function getSale(saleId: string): Promise<Sale | undefined> {
  return db.sales.get(saleId);
}

export async function listSales(filter: SaleFilter = {}): Promise<Sale[]> {
  const limit = filter.limit ?? 200;
  let sales: Sale[];

  if (filter.from && filter.to) {
    sales = await db.sales
      .where('createdAt')
      .between(filter.from, filter.to, true, true)
      .toArray();
  } else {
    sales = await db.sales.orderBy('createdAt').reverse().limit(limit).toArray();
  }

  return sales
    .filter((sale) => !sale.deleted && sale.status === 'completed')
    .filter((sale) => !filter.paymentMethod || sale.paymentMethod === filter.paymentMethod)
    .filter((sale) => !filter.userId || sale.userId === filter.userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function listRecentSales(limit = 5): Promise<Sale[]> {
  return listSales({ limit });
}
