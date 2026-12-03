import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  KeyRound,
  Package,
  ReceiptText,
  Search,
  Settings,
  ShieldAlert,
  ScrollText,
  Users,
  Wallet,
} from 'lucide-react';
import { auditList } from '@core/security/audit';
import { formatDateTime } from '@core/utils/date';
import { PageHeader } from '@shared/components/PageHeader';
import { SearchInput } from '@shared/components/SearchInput';
import { EmptyState } from '@shared/components/EmptyState';
import { Badge } from '@shared/components/Badge';
import { StatCard } from '@shared/components/StatCard';

const ACTION_LABELS: Record<string, string> = {
  'business.setup': 'Negocio creado',
  'auth.login': 'Inicio de sesión',
  'auth.logout': 'Cierre de sesión',
  'auth.login_failed': 'Intento fallido',
  'auth.password_change': 'Cambio de clave',
  'auth.pin_set': 'PIN configurado',
  'auth.pin_remove': 'PIN eliminado',
  'users.create': 'Usuario creado',
  'users.update': 'Usuario actualizado',
  'users.reset_password': 'Clave restablecida',
  'inventory.create': 'Producto creado',
  'inventory.update': 'Producto actualizado',
  'inventory.adjust': 'Ajuste de stock',
  'auth.unlock': 'Sesión desbloqueada',
  'auth.unlock_failed': 'Desbloqueo fallido',
  'inventory.deactivate': 'Producto desactivado',
  'inventory.delete': 'Producto eliminado',
  'customers.create': 'Cliente creado',
  'customers.update': 'Cliente actualizado',
  'customers.deactivate': 'Cliente desactivado',
  'credit.payment': 'Abono registrado',
  'cash.open': 'Caja abierta',
  'cash.close': 'Caja cerrada',
  'cash.deposit': 'Entrada de caja',
  'cash.withdrawal': 'Retiro de caja',
  'settings.update': 'Ajuste actualizado',
  'settings.business_update': 'Negocio actualizado',
  'settings.device_code': 'Código de caja',
  'settings.sync_configure': 'Sincronización configurada',
  'settings.sync_disable': 'Sincronización desactivada',
  'sales.create': 'Venta registrada',
};

const ACTION_ICONS: Array<{ prefix: string; icon: typeof Activity }> = [
  { prefix: 'auth', icon: KeyRound },
  { prefix: 'users', icon: Users },
  { prefix: 'inventory', icon: Package },
  { prefix: 'customers', icon: Users },
  { prefix: 'credit', icon: Wallet },
  { prefix: 'cash', icon: Wallet },
  { prefix: 'sales', icon: ReceiptText },
  { prefix: 'settings', icon: Settings },
];

function iconFor(action: string) {
  return ACTION_ICONS.find((item) => action.startsWith(item.prefix))?.icon ?? Activity;
}

export function AuditPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');

  const logs = useLiveQuery(() => auditList(500), [], []);

  const term = search.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      logs.filter((log) => {
        if (category !== 'all') {
          if (category === 'auth') {
            if (!log.action.startsWith('auth.') && !log.action.startsWith('users.')) {
              return false;
            }
          } else if (category === 'credit') {
            if (!log.action.startsWith('credit.') && !log.action.startsWith('customers.')) {
              return false;
            }
          } else if (category === 'settings') {
            if (!log.action.startsWith('settings.') && !log.action.startsWith('business.')) {
              return false;
            }
          } else if (!log.action.startsWith(category)) {
            return false;
          }
        }
        if (!term) return true;
        return (
          log.userName.toLowerCase().includes(term) ||
          log.action.toLowerCase().includes(term) ||
          (log.details ?? '').toLowerCase().includes(term)
        );
      }),
    [logs, term, category],
  );

  const securityEvents = logs.filter(
    (log) =>
      log.action.startsWith('auth') ||
      log.action.startsWith('users') ||
      log.action.startsWith('settings.') ||
      log.action === 'business.setup',
  ).length;
  const failedLogins = logs.filter(
    (log) => log.action === 'auth.login_failed' || log.action === 'auth.unlock_failed',
  ).length;
  const today = logs.filter(
    (log) => new Date(log.createdAt).toDateString() === new Date().toDateString(),
  ).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Seguridad"
        title="Auditoría"
        subtitle="Registro de lo que pasa en el negocio: accesos, ventas, cambios y movimientos de caja."
      />

      <div className="stat-grid">
        <StatCard
          label="Eventos registrados"
          value={logs.length}
          meta="Últimos 500"
          icon={<ScrollText size={20} />}
        />
        <StatCard
          label="Eventos de hoy"
          value={today}
          meta="Actividad del día"
          icon={<Activity size={20} />}
          tone="info"
          delay={60}
        />
        <StatCard
          label="Eventos de seguridad"
          value={securityEvents}
          meta="Accesos y usuarios"
          icon={<ShieldAlert size={20} />}
          tone="accent"
          delay={120}
        />
        <StatCard
          label="Intentos fallidos"
          value={failedLogins}
          meta="Vigila accesos raros"
          icon={<KeyRound size={20} />}
          tone="danger"
          delay={180}
        />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="toolbar">
          <div className="tabs">
            {[
              { id: 'all', label: 'Todo' },
              { id: 'auth', label: 'Accesos' },
              { id: 'sales', label: 'Ventas' },
              { id: 'cash', label: 'Caja' },
              { id: 'inventory', label: 'Inventario' },
              { id: 'credit', label: 'Fiados' },
              { id: 'settings', label: 'Ajustes' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`tab ${category === item.id ? 'tab--active' : ''}`}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="toolbar__grow">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar por usuario o detalle"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search size={26} />}
            title="No hay eventos que coincidan"
            description="Prueba con otra categoría o término de búsqueda."
          />
        ) : (
          <div>
            {filtered.map((log) => {
              const Icon = iconFor(log.action);
              return (
                <div className="audit-row" key={log.id}>
                  <span className="audit-row__icon">
                    <Icon size={15} />
                  </span>
                  <div className="audit-row__main">
                    <div className="audit-row__action">
                      {ACTION_LABELS[log.action] ?? log.action}
                    </div>
                    <div className="audit-row__meta">
                      {log.userName} · {formatDateTime(log.createdAt)} · {log.device}
                    </div>
                    {log.details ? (
                      <div className="audit-row__meta" style={{ marginTop: 2 }}>
                        {log.details}
                      </div>
                    ) : null}
                  </div>
                  <Badge
                    tone={
                      log.action === 'auth.login_failed' || log.action === 'auth.unlock_failed'
                        ? 'danger'
                        : log.action.startsWith('cash')
                          ? 'info'
                          : log.action.startsWith('auth')
                            ? 'warning'
                            : 'neutral'
                    }
                  >
                    {log.entity}
                  </Badge>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
