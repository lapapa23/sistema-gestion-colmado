import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@core/database/db';
import { createProduct, adjustStock, deleteProduct, listProducts } from '@modules/inventory/inventory.service';
import { createSale, listSales } from '@modules/sales/sales.service';
import {
  closeCashSession,
  getOpenSession,
  getOpenSummary,
  openCashSession,
  registerCashMovement,
} from '@modules/cash-closing/cash.service';
import {
  addCreditPayment,
  computeCustomerBalance,
  createCustomer,
  getCustomerLedger,
  listCustomerDebts,
} from '@modules/credit/credit.service';
import { ValidationError } from '@core/errors';
import { updateDeviceCode } from '@modules/settings/settings.service';
import type { Product, User } from '@shared/models/types';
import { resetDatabase, seedBusiness } from './helpers';

async function seedProduct(owner: User, overrides: Partial<Parameters<typeof createProduct>[1]> = {}) {
  return createProduct(owner, {
    name: 'Arroz Selecto 5 lb',
    barcode: '7460001234567',
    sku: 'ARR-5',
    category: 'Granos',
    unit: 'Unidad',
    costCents: 6000,
    priceCents: 10000,
    minStock: 2,
    stock: 10,
    active: true,
    ...overrides,
  });
}

async function freshProduct(id: string): Promise<Product> {
  const product = await db.products.get(id);
  if (!product) throw new Error('Producto de prueba no encontrado.');
  return product;
}

beforeEach(async () => {
  await resetDatabase();
});

describe('ventas en efectivo', () => {
  it('descuenta stock, calcula devuelta y entra a la caja', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    const session = await openCashSession(owner, 0);

    const sale = await createSale(owner, {
      items: [{ productId: product.id, qty: 2 }],
      paymentMethod: 'cash',
      amountPaidCents: 25000,
    });

    expect(sale.number).toBe('C1-000001');
    expect(sale.totalCents).toBe(20000);
    expect(sale.changeCents).toBe(5000);
    expect(sale.profitCents).toBe(8000);
    expect(sale.cashSessionId).toBe(session.id);
    expect(sale.items).toHaveLength(1);

    expect((await freshProduct(product.id)).stock).toBe(8);
    const summary = await getOpenSummary();
    expect(summary?.salesCashCents).toBe(20000);
    expect(summary?.expectedCents).toBe(20000);

    const movements = await db.stockMovements.where('type').equals('sale').toArray();
    expect(movements).toHaveLength(1);
    expect(movements[0].qty).toBe(-2);
    expect(movements[0].stockAfter).toBe(8);
  });

  it('rechaza vender sin caja abierta', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await expect(
      createSale(owner, {
        items: [{ productId: product.id, qty: 1 }],
        paymentMethod: 'cash',
        amountPaidCents: 10000,
      }),
    ).rejects.toThrow('Abre la caja');
  });

  it('rechaza efectivo insuficiente y stock insuficiente', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);

    await expect(
      createSale(owner, {
        items: [{ productId: product.id, qty: 1 }],
        paymentMethod: 'cash',
        amountPaidCents: 5000,
      }),
    ).rejects.toThrow('no alcanza');

    await expect(
      createSale(owner, {
        items: [{ productId: product.id, qty: 11 }],
        paymentMethod: 'cash',
        amountPaidCents: 110000,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect((await freshProduct(product.id)).stock).toBe(10);
    expect(await db.sales.count()).toBe(0);
  });

  it('no vende fracciones de productos por unidad', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);
    await expect(
      createSale(owner, {
        items: [{ productId: product.id, qty: 1.5 }],
        paymentMethod: 'cash',
        amountPaidCents: 15000,
      }),
    ).rejects.toThrow('unidad completa');
  });

  it('es idempotente con el mismo clientId', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);
    const input = {
      clientId: 'sale_fijo_1',
      items: [{ productId: product.id, qty: 1 }],
      paymentMethod: 'cash' as const,
      amountPaidCents: 10000,
    };
    const first = await createSale(owner, input);
    const second = await createSale(owner, input);
    expect(second.id).toBe(first.id);
    expect((await freshProduct(product.id)).stock).toBe(9);
    expect(await db.sales.count()).toBe(1);
  });
});

describe('descuentos por rol', () => {
  it('el cajero no pasa del 5% y el dueno puede mas', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);

    const { createUser } = await import('@modules/auth/auth.service');
    const cashier = await createUser(owner, {
      name: 'Cajero',
      username: 'cajero',
      role: 'cashier',
      password: 'Temporal123',
    });

    await expect(
      createSale(cashier, {
        items: [{ productId: product.id, qty: 1 }],
        discountPercent: 10,
        paymentMethod: 'cash',
        amountPaidCents: 9000,
      }),
    ).rejects.toThrow('descuento máximo');

    const sale = await createSale(cashier, {
      items: [{ productId: product.id, qty: 1 }],
      discountPercent: 5,
      paymentMethod: 'cash',
      amountPaidCents: 9500,
    });
    expect(sale.discountCents).toBe(500);
    expect(sale.totalCents).toBe(9500);

    const ownerSale = await createSale(owner, {
      items: [{ productId: product.id, qty: 1 }],
      discountPercent: 50,
      paymentMethod: 'cash',
      amountPaidCents: 5000,
    });
    expect(ownerSale.totalCents).toBe(5000);
  });
});

describe('ventas a credito y abonos', () => {
  it('fia, abona y calcula el balance del cliente', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    const session = await openCashSession(owner, 10000);
    const customer = await createCustomer(owner, {
      name: 'Maria Perez',
      phone: '809-555-1234',
    });

    const sale = await createSale(owner, {
      items: [{ productId: product.id, qty: 3 }],
      paymentMethod: 'credit',
      amountPaidCents: 0,
      customerId: customer.id,
    });
    expect(sale.totalCents).toBe(30000);
    expect(sale.customerName).toBe('Maria Perez');

    let balance = await computeCustomerBalance(customer.id);
    expect(balance.balanceCents).toBe(30000);
    expect(balance.openSales).toBe(1);

    const debts = await listCustomerDebts(false);
    expect(debts).toHaveLength(1);
    expect(debts[0].balanceCents).toBe(30000);

    await addCreditPayment(owner, {
      customerId: customer.id,
      amountCents: 12000,
      method: 'cash',
      note: 'Abono semanal',
    });

    balance = await computeCustomerBalance(customer.id);
    expect(balance.balanceCents).toBe(18000);
    const summary = await getOpenSummary();
    expect(summary?.creditPaymentsCents).toBe(12000);
    expect(summary?.expectedCents).toBe(22000);
    expect(summary?.session.id).toBe(session.id);

    const ledger = await getCustomerLedger(customer.id);
    expect(ledger.entries).toHaveLength(2);
    expect(ledger.entries[0].kind).toBe('sale');
    expect(ledger.entries[1].kind).toBe('payment');
    expect(ledger.entries[1].balanceCents).toBe(18000);
    expect(ledger.balanceCents).toBe(18000);
  });

  it('no permite abonar mas que la deuda ni fiar sin cliente', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);
    const customer = await createCustomer(owner, { name: 'Pedro', phone: '809-555-0000' });

    await createSale(owner, {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethod: 'credit',
      amountPaidCents: 0,
      customerId: customer.id,
    });

    await expect(
      addCreditPayment(owner, {
        customerId: customer.id,
        amountCents: 20000,
        method: 'transfer',
      }),
    ).rejects.toThrow('no puede superar');

    await expect(
      createSale(owner, {
        items: [{ productId: product.id, qty: 1 }],
        paymentMethod: 'credit',
        amountPaidCents: 0,
      }),
    ).rejects.toThrow('Selecciona un cliente');
  });

  it('acepta un abono inicial en la venta a credito', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);
    const customer = await createCustomer(owner, { name: 'Juana', phone: '' });

    const sale = await createSale(owner, {
      items: [{ productId: product.id, qty: 2 }],
      paymentMethod: 'credit',
      amountPaidCents: 5000,
      customerId: customer.id,
    });
    expect(sale.totalCents).toBe(20000);
    const balance = await computeCustomerBalance(customer.id);
    expect(balance.balanceCents).toBe(15000);
    const summary = await getOpenSummary();
    expect(summary?.salesCashCents).toBe(5000);
  });

  it('respeta el medio de pago del abono inicial en fiados', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 10000);
    const customer = await createCustomer(owner, { name: 'Juan Transfer', phone: '809-555-9999' });

    // Abono inicial por transferencia no debe generar movimiento de efectivo en caja
    const sale = await createSale(owner, {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethod: 'credit',
      amountPaidCents: 4000,
      initialPaymentMethod: 'transfer',
      customerId: customer.id,
    });

    expect(sale.amountPaidCents).toBe(4000);
    const movements = await db.cashMovements.toArray();
    const saleCashMov = movements.find((m) => m.referenceId === sale.id);
    expect(saleCashMov).toBeUndefined();

    const payment = await db.creditPayments.where('saleId').equals(sale.id).first();
    expect(payment?.method).toBe('transfer');
    expect(payment?.amountCents).toBe(4000);
  });
});

describe('otros medios de pago', () => {
  it('transferencia y tarjeta no entran a la caja', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    await openCashSession(owner, 0);

    await createSale(owner, {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethod: 'transfer',
      amountPaidCents: 0,
    });
    await createSale(owner, {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethod: 'card',
      amountPaidCents: 0,
    });

    const summary = await getOpenSummary();
    expect(summary?.expectedCents).toBe(0);
    expect(summary?.salesCashCents).toBe(0);

    const sales = await listSales({ limit: 10 });
    expect(sales).toHaveLength(2);
    expect(sales.every((sale) => sale.amountPaidCents === sale.totalCents)).toBe(true);
  });
});

describe('cierre de caja', () => {
  it('cuadra el efectivo esperado y guarda la diferencia', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    const session = await openCashSession(owner, 10000);
    await createSale(owner, {
      items: [{ productId: product.id, qty: 2 }],
      paymentMethod: 'cash',
      amountPaidCents: 20000,
    });
    await registerCashMovement(owner, {
      sessionId: session.id,
      type: 'withdrawal',
      amountCents: 5000,
      note: 'Pago a proveedor',
    });

    const summary = await getOpenSummary();
    expect(summary?.expectedCents).toBe(25000);

    const closed = await closeCashSession(owner, {
      sessionId: session.id,
      countedCents: 24500,
      notes: 'Falto cambio',
    });
    expect(closed.status).toBe('closed');
    expect(closed.expectedCents).toBe(25000);
    expect(closed.countedCents).toBe(24500);
    expect(closed.differenceCents).toBe(-500);

    await expect(
      createSale(owner, {
        items: [{ productId: product.id, qty: 1 }],
        paymentMethod: 'cash',
        amountPaidCents: 10000,
      }),
    ).rejects.toThrow('Abre la caja');
  });

  it('no permite retirar mas efectivo del que hay', async () => {
    const { owner } = await seedBusiness();
    const session = await openCashSession(owner, 1000);
    await expect(
      registerCashMovement(owner, {
        sessionId: session.id,
        type: 'withdrawal',
        amountCents: 5000,
        note: 'Retiro',
      }),
    ).rejects.toThrow('No puedes retirar');
  });

  it('soporta multiples cajas abiertas en distintos dispositivos sin colision', async () => {
    const { owner } = await seedBusiness({ deviceCode: 'C1' });
    const sessionC1 = await openCashSession(owner, 5000, 'Apertura C1', 'C1');
    const sessionC2 = await openCashSession(owner, 8000, 'Apertura C2', 'C2');

    expect(sessionC1.deviceCode).toBe('C1');
    expect(sessionC2.deviceCode).toBe('C2');

    const openC1 = await getOpenSession('C1');
    const openC2 = await getOpenSession('C2');
    expect(openC1?.id).toBe(sessionC1.id);
    expect(openC2?.id).toBe(sessionC2.id);

    await closeCashSession(owner, { sessionId: sessionC1.id, countedCents: 5000 });
    expect(await getOpenSession('C1')).toBeUndefined();
    expect((await getOpenSession('C2'))?.id).toBe(sessionC2.id);
  });
});

describe('ajustes de inventario', () => {
  it('permite fijar stock en cero y registra el movimiento', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner);
    const updated = await adjustStock(owner, {
      productId: product.id,
      mode: 'set',
      qty: 0,
      reason: 'Conteo fisico',
    });
    expect(updated.stock).toBe(0);
    const movements = await db.stockMovements
      .where('productId')
      .equals(product.id)
      .toArray();
    const adjustment = movements.find((movement) => movement.reason === 'Conteo fisico');
    expect(adjustment?.qty).toBe(-10);
  });

  it('permite eliminar un producto de prueba y lo quita del catalogo', async () => {
    const { owner } = await seedBusiness();
    const product = await seedProduct(owner, { name: 'Producto Prueba Borrar' });
    const beforeList = await listProducts(true);
    expect(beforeList.some((p) => p.id === product.id)).toBe(true);

    await deleteProduct(owner, product.id);

    const afterList = await listProducts(true);
    expect(afterList.some((p) => p.id === product.id)).toBe(false);

    const dbRecord = await db.products.get(product.id);
    expect(dbRecord?.deleted).toBe(true);
    expect(dbRecord?.active).toBe(false);

    await expect(deleteProduct(owner, product.id)).rejects.toThrow(ValidationError);
  });

  it('permite reutilizar el codigo de barras o SKU de un producto eliminado y bloquea duplicados activos', async () => {
    const { owner } = await seedBusiness();
    const first = await seedProduct(owner, {
      name: 'Refresco Original',
      barcode: '746999000111',
      sku: 'SKU-DUP-1',
    });

    await deleteProduct(owner, first.id);

    const recreated = await seedProduct(owner, {
      name: 'Refresco Nuevo',
      barcode: '746999000111',
      sku: 'SKU-DUP-1',
    });
    expect(recreated.barcode).toBe('746999000111');
    expect(recreated.deleted).not.toBe(true);

    await expect(
      seedProduct(owner, {
        name: 'Refresco Duplicado',
        barcode: '746999000111',
        sku: 'SKU-OTHER',
      }),
    ).rejects.toThrow('Ya existe un producto');
  });

  it('no devuelve la sesion abierta de otra caja cuando el dispositivo local no tiene sesion abierta', async () => {
    const { owner } = await seedBusiness({ deviceCode: 'C2' });
    await openCashSession(owner, 4000, 'Apertura remota C1', 'C1');

    expect(await getOpenSession()).toBeUndefined();
    expect(await getOpenSession('C2')).toBeUndefined();
    expect((await getOpenSession('C1'))?.deviceCode).toBe('C1');
  });

  it('rechaza stock inicial o ajuste decimal para productos por Unidad', async () => {
    const { owner } = await seedBusiness();
    await expect(
      seedProduct(owner, {
        name: 'Jugo Cartón',
        barcode: '746999000222',
        sku: 'SKU-UNIT-DEC',
        unit: 'Unidad',
        stock: 2.5,
      }),
    ).rejects.toThrow('número entero');

    const unitProduct = await seedProduct(owner, {
      name: 'Jugo Entero',
      barcode: '746999000223',
      sku: 'SKU-UNIT-INT',
      unit: 'Unidad',
      stock: 5,
    });
    await expect(
      adjustStock(owner, { productId: unitProduct.id, mode: 'in', qty: 1.5, reason: 'Prueba' }),
    ).rejects.toThrow('cantidades enteras');
  });

  it('impide cambiar el codigo de caja mientras exista una caja abierta en ese dispositivo', async () => {
    const { owner } = await seedBusiness({ deviceCode: 'C1' });
    const session = await openCashSession(owner, 2000, 'Apertura C1', 'C1');

    await expect(updateDeviceCode(owner, 'C2')).rejects.toThrow('Cierra primero la caja abierta');

    await closeCashSession(owner, { sessionId: session.id, countedCents: 2000 });
    await expect(updateDeviceCode(owner, 'C2')).resolves.toBe('C2');
  });
});
