import type { Role } from '@shared/models/types';

export const PERMISSIONS = [
  'dashboard.view',
  'sales.create',
  'sales.discount',
  'sales.history',
  'inventory.view',
  'inventory.manage',
  'credit.view',
  'credit.manage',
  'cash.open',
  'cash.close',
  'reports.view',
  'users.manage',
  'settings.manage',
  'audit.view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ALL_PERMISSIONS: Permission[] = [...PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL_PERMISSIONS,
  manager: [
    'dashboard.view',
    'sales.create',
    'sales.discount',
    'sales.history',
    'inventory.view',
    'inventory.manage',
    'credit.view',
    'credit.manage',
    'cash.open',
    'cash.close',
    'reports.view',
    'users.manage',
  ],
  cashier: [
    'dashboard.view',
    'sales.create',
    'sales.discount',
    'sales.history',
    'inventory.view',
    'credit.view',
    'credit.manage',
    'cash.open',
    'cash.close',
  ],
};

/** Porcentaje máximo de descuento permitido por rol. */
export const DISCOUNT_LIMITS: Record<Role, number> = {
  owner: 100,
  manager: 30,
  cashier: 5,
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Dueño',
  manager: 'Gerente',
  cashier: 'Cajero',
};

export interface PermissionSubject {
  role: Role;
  permissions: Permission[];
  active: boolean;
}

export function can(subject: PermissionSubject | null | undefined, permission: Permission): boolean {
  if (!subject || !subject.active) return false;
  return subject.permissions.includes(permission);
}

export function canAny(subject: PermissionSubject | null | undefined, permissions: Permission[]): boolean {
  return permissions.some((permission) => can(subject, permission));
}

export function maxDiscountPercent(role: Role): number {
  return DISCOUNT_LIMITS[role] ?? 0;
}

export function permissionsForRole(role: Role): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function canManageRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'owner') return true;
  if (actorRole === 'manager') return targetRole === 'cashier';
  return false;
}
