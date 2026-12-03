import { describe, expect, it } from 'vitest';
import {
  formatMoney,
  formatMoneyInput,
  formatQty,
  parseMoneyToCents,
  percentOf,
} from '@core/utils/money';
import {
  calcLineTotalCents,
  calcSaleTotals,
  clampDiscount,
  roundQty,
  toSaleItems,
  type CartLine,
} from '@shared/models/sale-math';

const line: CartLine = {
  productId: 'prd_1',
  name: 'Arroz',
  barcode: '123',
  qty: 2,
  unitPriceCents: 12550,
  unitCostCents: 9000,
  stock: 10,
};

describe('dinero', () => {
  it('convierte montos escritos por personas a centavos', () => {
    expect(parseMoneyToCents('1,234.56')).toBe(123456);
    expect(parseMoneyToCents('1234,56')).toBe(123456);
    expect(parseMoneyToCents('RD$ 1,234.56')).toBe(123456);
    expect(parseMoneyToCents('1.234')).toBe(123400);
    expect(parseMoneyToCents('0.5')).toBe(50);
    expect(parseMoneyToCents('')).toBe(0);
    expect(parseMoneyToCents(10.25)).toBe(1025);
  });

  it('rechaza texto que no es un monto', () => {
    expect(Number.isNaN(parseMoneyToCents('abc'))).toBe(true);
    expect(Number.isNaN(parseMoneyToCents('.'))).toBe(true);
    expect(Number.isNaN(parseMoneyToCents(Number.NaN))).toBe(true);
  });

  it('formatea en pesos dominicanos', () => {
    expect(formatMoney(123456)).toContain('1,234.56');
    expect(formatMoneyInput(500)).toBe('5.00');
    expect(formatQty(1.5)).toBe('1.5');
    expect(percentOf(25, 100)).toBe(25);
    expect(percentOf(1, 0)).toBe(0);
  });
});

describe('matematica de ventas', () => {
  it('redondea cantidades a tres decimales', () => {
    expect(roundQty(1.23456)).toBe(1.235);
  });

  it('calcula subtotal, descuento, costo y ganancia', () => {
    const totals = calcSaleTotals([line], 1000);
    expect(totals.subtotalCents).toBe(25100);
    expect(totals.discountCents).toBe(1000);
    expect(totals.totalCents).toBe(24100);
    expect(totals.costCents).toBe(18000);
    expect(totals.profitCents).toBe(6100);
  });

  it('no permite descuentos negativos ni mayores al subtotal', () => {
    expect(clampDiscount(1000, -5)).toBe(0);
    expect(clampDiscount(1000, 5000)).toBe(1000);
    expect(calcSaleTotals([line], 999999).totalCents).toBe(0);
  });

  it('calcula lineas y las convierte en items de venta', () => {
    expect(calcLineTotalCents(1000, 2)).toBe(2000);
    const items = toSaleItems([line]);
    expect(items[0].lineTotalCents).toBe(25100);
    expect(items[0].name).toBe('Arroz');
  });
});
