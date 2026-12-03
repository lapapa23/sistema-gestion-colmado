import {
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  Package,
  ScrollText,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@core/security/permissions';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  permissions: Permission[];
  end?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operación',
    items: [
      {
        to: '/',
        label: 'Panel',
        icon: LayoutDashboard,
        permissions: ['dashboard.view'],
        end: true,
      },
      {
        to: '/pos',
        label: 'Punto de venta',
        icon: ShoppingCart,
        permissions: ['sales.create'],
      },
      {
        to: '/historial',
        label: 'Historial de ventas',
        icon: ClipboardList,
        permissions: ['sales.history'],
      },
    ],
  },
  {
    label: 'Gestión',
    items: [
      {
        to: '/inventario',
        label: 'Inventario',
        icon: Package,
        permissions: ['inventory.view'],
      },
      {
        to: '/fiados',
        label: 'Fiados',
        icon: Users,
        permissions: ['credit.view'],
      },
      {
        to: '/caja',
        label: 'Caja',
        icon: Wallet,
        permissions: ['cash.open', 'cash.close'],
      },
    ],
  },
  {
    label: 'Análisis',
    items: [
      {
        to: '/reportes',
        label: 'Reportes',
        icon: BarChart3,
        permissions: ['reports.view'],
      },
    ],
  },
  {
    label: 'Sistema',
    items: [
      {
        to: '/ajustes',
        label: 'Ajustes',
        icon: Settings,
        permissions: [],
      },
      {
        to: '/auditoria',
        label: 'Auditoría',
        icon: ScrollText,
        permissions: ['audit.view'],
      },
    ],
  },
];

export const MOBILE_NAV: Array<NavItem & { primary?: boolean }> = [
  {
    to: '/',
    label: 'Inicio',
    icon: LayoutDashboard,
    permissions: ['dashboard.view'],
    end: true,
  },
  {
    to: '/inventario',
    label: 'Inventario',
    icon: Package,
    permissions: ['inventory.view'],
  },
  {
    to: '/pos',
    label: 'Vender',
    icon: ShoppingCart,
    permissions: ['sales.create'],
    primary: true,
  },
  {
    to: '/fiados',
    label: 'Fiados',
    icon: Users,
    permissions: ['credit.view'],
  },
  {
    to: '/caja',
    label: 'Caja',
    icon: Wallet,
    permissions: ['cash.open', 'cash.close'],
  },
];

export function findPageTitle(pathname: string): string {
  const items = NAV_GROUPS.flatMap((group) => group.items);
  const match = items
    .filter((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return match?.label ?? 'Colmado';
}
