import { describe, expect, it } from 'vitest';
import {
  can,
  canManageRole,
  maxDiscountPercent,
  permissionsForRole,
  ROLE_PERMISSIONS,
} from '@core/security/permissions';
import type { Role } from '@shared/models/types';

function subject(role: Role) {
  return { role, permissions: permissionsForRole(role), active: true };
}

describe('permisos por rol', () => {
  it('el dueno puede todo', () => {
    expect(can(subject('owner'), 'settings.manage')).toBe(true);
    expect(can(subject('owner'), 'audit.view')).toBe(true);
    expect(can(subject('owner'), 'users.manage')).toBe(true);
  });

  it('el gerente no puede cambiar ajustes ni ver auditoria', () => {
    expect(can(subject('manager'), 'inventory.manage')).toBe(true);
    expect(can(subject('manager'), 'reports.view')).toBe(true);
    expect(can(subject('manager'), 'users.manage')).toBe(true);
    expect(can(subject('manager'), 'settings.manage')).toBe(false);
    expect(can(subject('manager'), 'audit.view')).toBe(false);
  });

  it('el cajero cobra y fia, pero no administra inventario ni usuarios', () => {
    expect(can(subject('cashier'), 'sales.create')).toBe(true);
    expect(can(subject('cashier'), 'credit.manage')).toBe(true);
    expect(can(subject('cashier'), 'inventory.manage')).toBe(false);
    expect(can(subject('cashier'), 'users.manage')).toBe(false);
    expect(can(subject('cashier'), 'reports.view')).toBe(false);
  });

  it('un usuario inactivo o nulo nunca tiene permisos', () => {
    expect(can({ ...subject('owner'), active: false }, 'sales.create')).toBe(false);
    expect(can(null, 'sales.create')).toBe(false);
    expect(can(undefined, 'sales.create')).toBe(false);
  });

  it('aplica los limites de descuento por rol', () => {
    expect(maxDiscountPercent('owner')).toBe(100);
    expect(maxDiscountPercent('manager')).toBe(30);
    expect(maxDiscountPercent('cashier')).toBe(5);
  });

  it('limita quien puede administrar a quien', () => {
    expect(canManageRole('owner', 'owner')).toBe(true);
    expect(canManageRole('owner', 'manager')).toBe(true);
    expect(canManageRole('manager', 'cashier')).toBe(true);
    expect(canManageRole('manager', 'manager')).toBe(false);
    expect(canManageRole('cashier', 'cashier')).toBe(false);
  });

  it('mantiene separados los permisos de cada rol', () => {
    expect(ROLE_PERMISSIONS.owner.length).toBeGreaterThan(ROLE_PERMISSIONS.manager.length);
    expect(ROLE_PERMISSIONS.manager.length).toBeGreaterThan(ROLE_PERMISSIONS.cashier.length);
  });
});
