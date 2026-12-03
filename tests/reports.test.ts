import { beforeEach, describe, expect, it } from 'vitest';
import { createProduct } from '@modules/inventory/inventory.service';
import { openCashSession } from '@modules/cash-closing/cash.service';
import { createSale } from '@modules/sales/sales.service';
import { createCustomer } from '@modules/credit/credit.service';
import { getDashboardSummary, getReportSummary } from '@modules/reports/reports.service';
import { resetDatabase, seedBusiness } from './helpers';

beforeEach(async () => {
  await resetDatabase();
});

describe('reportes', () => {
  it('resume ventas, ganancia, medios de pago y productos', async () => {
    const { owner } = await seedBusiness();
    const rice = await createProduct(owner, {
      name: 'Arroz',
      barcode: '1111',
      sku: 'A1',
      category: 'Granos',
      unit: 'Unidad',
      costCents: 6000,
      priceCents: 10000,
      minStock: 2,
      stock: 20,
      active: true,
    });
    const oil = await createProduct(owner, {
      name: 'Aceite',
      barcode: '2222',
      sku: 'A2',
      category: 'Aceites',
      unit: 'Unidad',
      costCents: 15000,
      priceCents: 20000,
      minStock: 5,
      stock: 3,
      active: true,
    });
    await openCashSession(owner, 0);
    const customer = await createCustomer(owner, { name: 'Cliente Reporte', phone: '' });

    await createSale(owner, {
      items: [
        { productId: rice.id, qty: 2 },
        { productId: oil.id, qty: 1 },
      ],
      paymentMethod: 'cash',
      amountPaidCents: 50000,
    });
    await createSale(owner, {
      items: [{ productId: rice.id, qty: 1 }],
      paymentMethod: 'transfer',
      amountPaidCents: 0,
    });
    await createSale(owner, {
      items: [{ productId: oil.id, qty: 1 }],
      paymentMethod: 'credit',
      amountPaidCents: 0,
      customerId: customer.id,
    });

    const report = await getReportSummary({ preset: 'today' });
    expect(report.tickets).toBe(3);
    expect(report.salesCents).toBe(70000);
    expect(report.costCents).toBe(6000 * 3 + 15000 * 2);
    expect(report.profitCents).toBe(report.salesCents - report.costCents);
    expect(report.averageTicketCents).toBe(Math.round(70000 / 3));
    expect(report.cashCents).toBe(40000);
    expect(report.transferCents).toBe(10000);
    expect(report.cardCents).toBe(0);
    expect(report.creditCents).toBe(20000);
    expect(report.salesByDay).toHaveLength(1);
    expect(report.topProducts[0].name).toBe('Aceite');
    expect(report.topProducts[0].qty).toBe(2);
    expect(report.lowStock.map((product) => product.name)).toContain('Aceite');
    expect(report.receivablesCents).toBe(20000);
    expect(report.customersWithDebt).toBe(1);
  });

  it('el panel muestra el resumen del dia', async () => {
    const { owner } = await seedBusiness();
    const product = await createProduct(owner, {
      name: 'Pan',
      barcode: '3333',
      sku: 'P1',
      category: 'Panaderia',
      unit: 'Unidad',
      costCents: 500,
      priceCents: 1000,
      minStock: 5,
      stock: 30,
      active: true,
    });
    await openCashSession(owner, 20000);
    await createSale(owner, {
      items: [{ productId: product.id, qty: 5 }],
      paymentMethod: 'cash',
      amountPaidCents: 5000,
    });

    const dashboard = await getDashboardSummary();
    expect(dashboard.todaySalesCents).toBe(5000);
    expect(dashboard.todayTickets).toBe(1);
    expect(dashboard.averageTicketCents).toBe(5000);
    expect(dashboard.todayProfitCents).toBe(2500);
    expect(dashboard.cashSessionOpen).toBe(true);
    expect(dashboard.cashExpectedCents).toBe(25000);
    expect(dashboard.recentSales).toHaveLength(1);
    expect(dashboard.lastSevenDays).toHaveLength(7);
    expect(dashboard.lowStockCount).toBe(0);
  });

  it('no cuenta ventas fuera del rango', async () => {
    const { owner } = await seedBusiness();
    await openCashSession(owner, 0);
    const report = await getReportSummary({
      from: new Date('2020-01-01T00:00:00').toISOString(),
      to: new Date('2020-01-02T23:59:59').toISOString(),
    });
    expect(report.tickets).toBe(0);
    expect(report.salesCents).toBe(0);
    expect(report.averageTicketCents).toBe(0);
    expect(report.topProducts).toHaveLength(0);
  });

  it('incluye cobros de fiados (abonos) en el reporte financiero', async () => {
    const { owner } = await seedBusiness();
    const product = await createProduct(owner, {
      name: 'Queso',
      barcode: '9999',
      sku: 'Q1',
      category: 'Lacteos',
      unit: 'Unidad',
      costCents: 10000,
      priceCents: 15000,
      minStock: 2,
      stock: 10,
      active: true,
    });
    await openCashSession(owner, 0);
    const customer = await createCustomer(owner, { name: 'Cliente Fiado', phone: '' });

    await createSale(owner, {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethod: 'credit',
      amountPaidCents: 5000,
      customerId: customer.id,
    });

    const report = await getReportSummary({ preset: 'today' });
    expect(report.salesCents).toBe(15000);
    expect(report.creditPaymentsCents).toBe(5000);
  });
});
