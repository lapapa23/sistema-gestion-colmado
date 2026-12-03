import type { SaleItem } from './types';

export interface CartLine {
  productId: string;
  name: string;
  barcode: string;
  unit?: string;
  qty: number;
  unitPriceCents: number;
  unitCostCents: number;
  stock: number;
}

export interface SaleTotals {
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  costCents: number;
  profitCents: number;
}

export function roundQty(qty: number): number {
  return Math.round(qty * 1000) / 1000;
}

export function calcLineTotalCents(unitPriceCents: number, qty: number): number {
  return Math.round(unitPriceCents * roundQty(qty));
}

export function calcSubtotalCents(lines: CartLine[]): number {
  return lines.reduce(
    (sum, line) => sum + calcLineTotalCents(line.unitPriceCents, line.qty),
    0,
  );
}

export function clampDiscount(subtotalCents: number, discountCents: number): number {
  if (!Number.isFinite(discountCents) || discountCents <= 0) return 0;
  return Math.min(Math.round(discountCents), subtotalCents);
}

export function calcSaleTotals(lines: CartLine[], discountCents: number): SaleTotals {
  const subtotalCents = calcSubtotalCents(lines);
  const safeDiscount = clampDiscount(subtotalCents, discountCents);
  const totalCents = Math.max(0, subtotalCents - safeDiscount);
  const costCents = lines.reduce(
    (sum, line) => sum + Math.round(line.unitCostCents * roundQty(line.qty)),
    0,
  );
  return {
    subtotalCents,
    discountCents: safeDiscount,
    totalCents,
    costCents,
    profitCents: totalCents - costCents,
  };
}

export function toSaleItems(lines: CartLine[]): SaleItem[] {
  return lines.map((line) => ({
    productId: line.productId,
    name: line.name,
    barcode: line.barcode,
    qty: roundQty(line.qty),
    unitPriceCents: line.unitPriceCents,
    unitCostCents: line.unitCostCents,
    lineTotalCents: calcLineTotalCents(line.unitPriceCents, line.qty),
  }));
}
