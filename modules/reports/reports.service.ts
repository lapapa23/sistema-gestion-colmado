import { db } from '@core/database/db';
import { getOpenSummary } from '@modules/cash-closing/cash.service';
import { getDebtSummary } from '@modules/credit/credit.service';
import { getLowStockProducts } from '@modules/inventory/inventory.service';
import { listSales } from '@modules/sales/sales.service';
import { dayKey, eachDay, endOfDay, formatShortDay, rangeForPreset, startOfDay } from '@core/utils/date';
import type {
  DashboardSummary,
  ReportSummary,
  Sale,
} from '@shared/models/types';

function aggregateProducts(sales: Sale[]): Array<{
  productId: string;
  name: string;
  qty: number;
  totalCents: number;
}> {
  const map = new Map<string, { productId: string; name: string; qty: number; totalCents: number }>();
  for (const sale of sales) {
    for (const item of sale.items) {
      const current = map.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        qty: 0,
        totalCents: 0,
      };
      current.qty += item.qty;
      current.totalCents += item.lineTotalCents;
      map.set(item.productId, current);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.totalCents - a.totalCents);
}

function groupByDay(sales: Sale[], from: string, to: string): Array<{
  date: string;
  label: string;
  totalCents: number;
  tickets: number;
}> {
  const days = eachDay(from, to);
  const map = new Map<string, { totalCents: number; tickets: number }>();
  for (const day of days) map.set(day, { totalCents: 0, tickets: 0 });
  for (const sale of sales) {
    const key = dayKey(sale.createdAt);
    const current = map.get(key);
    if (!current) continue;
    current.totalCents += sale.totalCents;
    current.tickets += 1;
  }
  return days.map((day) => {
    const data = map.get(day) ?? { totalCents: 0, tickets: 0 };
    return {
      date: day,
      label: formatShortDay(`${day}T12:00:00`),
      totalCents: data.totalCents,
      tickets: data.tickets,
    };
  });
}

export async function getReportSummary(input?: {
  from?: string;
  to?: string;
  preset?: 'today' | '7d' | '30d' | 'month' | 'custom';
}): Promise<ReportSummary> {
  const preset = input?.preset ?? (input?.from && input?.to ? 'custom' : 'today');
  const range = rangeForPreset(preset, {
    from: input?.from ?? startOfDay(new Date()).toISOString(),
    to: input?.to ?? endOfDay(new Date()).toISOString(),
  });
  const sales = await listSales({ from: range.from, to: range.to, limit: 10000 });
  const tickets = sales.length;
  const salesCents = sales.reduce((sum, sale) => sum + sale.totalCents, 0);
  const costCents = sales.reduce((sum, sale) => sum + sale.costCents, 0);
  const profitCents = sales.reduce((sum, sale) => sum + sale.profitCents, 0);
  const discountCents = sales.reduce((sum, sale) => sum + sale.discountCents, 0);
  const [lowStock, debts, allPayments] = await Promise.all([
    getLowStockProducts(),
    getDebtSummary(),
    db.creditPayments.toArray(),
  ]);
  const payments = allPayments.filter(
    (payment) => !payment.deleted && payment.createdAt >= range.from && payment.createdAt <= range.to,
  );
  const creditPaymentsCents = payments.reduce((sum, payment) => sum + payment.amountCents, 0);

  const payment = (method: Sale['paymentMethod']) =>
    sales
      .filter((sale) => sale.paymentMethod === method)
      .reduce((sum, sale) => sum + sale.totalCents, 0);

  return {
    from: range.from,
    to: range.to,
    salesCents,
    tickets,
    averageTicketCents: tickets > 0 ? Math.round(salesCents / tickets) : 0,
    costCents,
    profitCents,
    discountCents,
    cashCents: payment('cash'),
    transferCents: payment('transfer'),
    cardCents: payment('card'),
    creditCents: payment('credit'),
    creditPaymentsCents,
    salesByDay: groupByDay(sales, range.from, range.to),
    topProducts: aggregateProducts(sales).slice(0, 8),
    lowStock,
    receivablesCents: debts.totalCents,
    customersWithDebt: debts.customers,
  };
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const now = new Date();
  const today = {
    from: startOfDay(now).toISOString(),
    to: endOfDay(now).toISOString(),
  };
  const weekFrom = startOfDay(new Date(now.getTime() - 6 * 86400000)).toISOString();
  const [todaySales, weekSales, debts, lowStock, cash, recentSales] = await Promise.all([
    listSales({ from: today.from, to: today.to, limit: 10000 }),
    listSales({ from: weekFrom, to: today.to, limit: 10000 }),
    getDebtSummary(),
    getLowStockProducts(),
    getOpenSummary(),
    listSales({ limit: 5 }),
  ]);

  const todayTotal = todaySales.reduce((sum, sale) => sum + sale.totalCents, 0);
  const days = eachDay(weekFrom, today.to);
  const dayMap = new Map<string, number>();
  for (const day of days) dayMap.set(day, 0);
  for (const sale of weekSales) {
    const key = dayKey(sale.createdAt);
    dayMap.set(key, (dayMap.get(key) ?? 0) + sale.totalCents);
  }

  return {
    todaySalesCents: todayTotal,
    todayTickets: todaySales.length,
    averageTicketCents: todaySales.length > 0 ? Math.round(todayTotal / todaySales.length) : 0,
    todayProfitCents: todaySales.reduce((sum, sale) => sum + sale.profitCents, 0),
    receivablesCents: debts.totalCents,
    customersWithDebt: debts.customers,
    lowStockCount: lowStock.length,
    cashExpectedCents: cash?.expectedCents ?? null,
    cashSessionOpen: Boolean(cash),
    recentSales,
    lastSevenDays: days.map((day) => ({
      date: day,
      label: formatShortDay(`${day}T12:00:00`),
      totalCents: dayMap.get(day) ?? 0,
    })),
    topProducts: aggregateProducts(todaySales).slice(0, 5),
  };
}

export async function getSalesByRange(from: string, to: string): Promise<Sale[]> {
  const sales = await db.sales.where('createdAt').between(from, to, true, true).toArray();
  return sales
    .filter((sale) => !sale.deleted && sale.status === 'completed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
