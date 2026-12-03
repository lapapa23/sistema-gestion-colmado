import { ValidationError } from '@core/errors';

export function requiredText(value: string, field: string, min = 1, max = 120): string {
  const text = value.trim();
  if (text.length < min) {
    throw new ValidationError(`${field} es obligatorio.`);
  }
  if (text.length > max) {
    throw new ValidationError(`${field} no puede tener más de ${max} caracteres.`);
  }
  return text;
}

export function optionalText(value: string | undefined, max = 200): string | undefined {
  const text = (value ?? '').trim();
  if (!text) return undefined;
  return text.slice(0, max);
}

export function isValidUsername(value: string): boolean {
  return /^[a-z0-9._-]{3,24}$/.test(value.trim().toLowerCase());
}

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function passwordIssues(value: string): string[] {
  const issues: string[] = [];
  if (value.length < 8) issues.push('al menos 8 caracteres');
  if (!/[A-Za-z]/.test(value)) issues.push('una letra');
  if (!/\d/.test(value)) issues.push('un número');
  return issues;
}

export function assertValidPassword(value: string): void {
  const issues = passwordIssues(value);
  if (issues.length > 0) {
    throw new ValidationError(`La contraseña debe tener ${issues.join(', ')}.`);
  }
}

export function isValidPin(value: string): boolean {
  return /^\d{6}$/.test(value);
}

export function assertValidPin(value: string): void {
  if (!isValidPin(value)) {
    throw new ValidationError('El PIN debe tener exactamente 6 dígitos.');
  }
}

export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function normalizePhone(value: string): string {
  return value.trim();
}

export function isValidBarcode(value: string): boolean {
  return /^[A-Za-z0-9._-]{4,64}$/.test(value.trim());
}

export function normalizeBarcode(value: string): string {
  return value.trim();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function isNonNegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}
