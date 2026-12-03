export function roundCents(value: number): number {
  return Math.round(value);
}

/**
 * Convierte texto escrito por una persona a centavos.
 * Acepta "1234.56", "1,234.56", "1234,56", "RD$ 1,234.56" y numeros.
 * Devuelve NaN cuando el texto no representa un monto valido.
 */
export function parseMoneyToCents(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return Number.NaN;
    return Math.round(input * 100);
  }

  let text = input.trim();
  if (!text) return 0;

  text = text
    .replace(/RD\$|DOP|US\$|\$/gi, '')
    .replace(/\s|\u00a0/g, '')
    .replace(/[^\d.,-]/g, '');

  if (!text || text === '-' || text === '.' || text === ',') return Number.NaN;

  const negative = text.startsWith('-');
  if (negative) text = text.slice(1);

  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const decimals = text.length - lastComma - 1;
    if (decimals > 0 && decimals <= 2) {
      text = text.replace(/,/g, '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const decimals = text.length - lastDot - 1;
    const dots = (text.match(/\./g) ?? []).length;
    if (dots > 1 || decimals > 2) {
      const parts = text.split('.');
      const fraction = decimals > 2 ? '' : parts.pop() ?? '';
      text = parts.join('') + (fraction ? '.' + fraction : '');
    }
  }

  const value = Number(text);
  if (!Number.isFinite(value)) return Number.NaN;
  return Math.round((negative ? -value : value) * 100);
}

const currencyFormatter = new Intl.NumberFormat('es-DO', {
  style: 'currency',
  currency: 'DOP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactFormatter = new Intl.NumberFormat('es-DO', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export function formatMoney(cents: number): string {
  if (!Number.isFinite(cents)) return currencyFormatter.format(0);
  return currencyFormatter.format(cents / 100);
}

export function formatMoneyCompact(cents: number): string {
  if (!Number.isFinite(cents)) return currencyFormatter.format(0);
  return 'RD$' + compactFormatter.format(cents / 100);
}

export function formatMoneyInput(cents: number): string {
  if (!Number.isFinite(cents)) return '0.00';
  return (cents / 100).toFixed(2);
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('es-DO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatQty(qty: number): string {
  const rounded = Math.round(qty * 1000) / 1000;
  return new Intl.NumberFormat('es-DO', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 3,
  }).format(rounded);
}

export function percentOf(partCents: number, totalCents: number): number {
  if (!totalCents) return 0;
  return (partCents / totalCents) * 100;
}
