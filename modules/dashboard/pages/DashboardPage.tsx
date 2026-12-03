import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Banknote,
  PackageX,
  ReceiptText,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '@modules/auth/AuthProvider';
import { getDashboardSummary } from '@modules/reports/reports.service';
import { can } from '@core/security/permissions';
import { useAnimatedNumber } from '@core/hooks/useApp';
import { formatMoney } from '@core/utils/money';
import { formatTime } from '@core/utils/date';
import { StatCard } from '@shared/components/StatCard';
import { MiniBarChart } from '@shared/components/MiniBarChart';
import { Money } from '@shared/components/Money';
import { Badge } from '@shared/components/Badge';
import { EmptyState } from '@shared/components/EmptyState';
import { Button } from '@shared/components/Button';
import { ThreeCoinWidget } from '@shared/components/ThreeCoinWidget';
import type { PaymentMethod } from '@shared/models/types';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  card: 'Tarjeta',
  credit: 'Fiado',
};

const METHOD_TONES: Record<PaymentMethod, 'success' | 'info' | 'neutral' | 'warning'> = {
  cash: 'success',
  transfer: 'info',
  card: 'neutral',
  credit: 'warning',
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export function DashboardPage() {
  const auth = useAuth();
  const summary = useLiveQuery(() => getDashboardSummary(), [], null);
  const user = auth.user;

  const sales = useAnimatedNumber(summary?.todaySalesCents ?? 0);
  const profit = useAnimatedNumber(summary?.todayProfitCents ?? 0);
  const receivables = useAnimatedNumber(summary?.receivablesCents ?? 0);
  const cash = useAnimatedNumber(summary?.cashExpectedCents ?? 0);

  if (!user) return null;

  const firstName = user.name.split(' ')[0];

  return (
    <div className="page">
      <section className="dash-hero">
        <div className="dash-hero__text">
          <div className="page-head__eyebrow">Resumen de hoy</div>
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p className="dash-hero__sub">
            {summary && summary.todayTickets > 0
              ? `Llevas ${summary.todayTickets} venta(s) hoy por ${formatMoney(summary.todaySalesCents)}.`
              : 'Todavía no hay ventas hoy. Abre la caja y empieza a vender.'}
          </p>
        </div>
        <div className="dash-hero__center" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <ThreeCoinWidget size={88} />
        </div>
        <div className="dash-hero__actions">
          <Link to="/pos" className="btn btn--primary btn--lg">
            <ShoppingCart size={19} /> Nueva venta
          </Link>
          <Link to="/caja" className="btn btn--secondary btn--lg">
            <Wallet size={19} /> Caja
          </Link>
        </div>
      </section>

      {summary && !summary.cashSessionOpen ? (
        <div className="alert alert--warning" style={{ marginBottom: 16 }}>
          <Wallet size={18} />
          <div className="alert__content">
            <div className="alert__title">La caja está cerrada</div>
            Abre la caja para poder cobrar. Las ventas y los abonos en efectivo lo necesitan.
          </div>
          <Link to="/caja" className="btn btn--soft btn--sm">
            Abrir caja
          </Link>
        </div>
      ) : null}

      <div className="stat-grid">
        <StatCard
          label="Ventas de hoy"
          value={<Money cents={sales} size="lg" />}
          meta={`${summary?.todayTickets ?? 0} ticket(s)`}
          icon={<Banknote size={20} />}
          delay={0}
        />
        <StatCard
          label="Ganancia de hoy"
          value={<Money cents={profit} size="lg" />}
          meta="Ganancia estimada"
          icon={<TrendingUp size={20} />}
          tone="accent"
          delay={60}
        />
        <StatCard
          label="Por cobrar (fiados)"
          value={<Money cents={receivables} size="lg" />}
          meta={`${summary?.customersWithDebt ?? 0} cliente(s) con deuda`}
          icon={<Users size={20} />}
          tone="danger"
          delay={120}
        />
        <StatCard
          label="Efectivo en caja"
          value={
            summary?.cashSessionOpen ? (
              <Money cents={cash} size="lg" />
            ) : (
              <span className="muted" style={{ fontSize: '1rem' }}>
                Caja cerrada
              </span>
            )
          }
          meta={
            summary?.cashSessionOpen ? 'Esperado según movimientos' : 'Abre la caja para cobrar'
          }
          icon={<Wallet size={20} />}
          tone="info"
          delay={180}
        />
      </div>

      <div className="dash-grid" style={{ marginTop: 16 }}>
        <section className="card span-8">
          <div className="card__head">
            <div>
              <div className="card__title">Ventas de los últimos 7 días</div>
              <div className="card__hint">Total cobrado por día, incluidos los fiados</div>
            </div>
            <Badge tone="success" dot>
              {summary?.lastSevenDays.reduce((sum, day) => sum + day.totalCents, 0)
                ? formatMoney(summary.lastSevenDays.reduce((sum, day) => sum + day.totalCents, 0))
                : 'Sin ventas'}
            </Badge>
          </div>
          <MiniBarChart
            data={(summary?.lastSevenDays ?? []).map((day) => ({
              label: day.label,
              value: day.totalCents,
            }))}
          />
        </section>

        <section className="card span-4">
          <div className="card__head">
            <div className="card__title">Acciones rápidas</div>
          </div>
          <div className="quick-actions">
            <Link to="/pos" className="quick-action">
              <span className="quick-action__icon">
                <ShoppingCart size={18} />
              </span>
              <span>
                <span className="quick-action__title">Vender</span>
                <span className="quick-action__hint">Cobrar y fiar</span>
              </span>
            </Link>
            <Link to="/fiados" className="quick-action">
              <span className="quick-action__icon">
                <Users size={18} />
              </span>
              <span>
                <span className="quick-action__title">Fiados</span>
                <span className="quick-action__hint">Abonar y ver deudas</span>
              </span>
            </Link>
            <Link to="/inventario" className="quick-action">
              <span className="quick-action__icon">
                <PackageX size={18} />
              </span>
              <span>
                <span className="quick-action__title">Inventario</span>
                <span className="quick-action__hint">Stock y productos</span>
              </span>
            </Link>
            {can(user, 'reports.view') ? (
              <Link to="/reportes" className="quick-action">
                <span className="quick-action__icon">
                  <ReceiptText size={18} />
                </span>
                <span>
                  <span className="quick-action__title">Reportes</span>
                  <span className="quick-action__hint">Cómo va el negocio</span>
                </span>
              </Link>
            ) : null}
          </div>

          {summary && summary.lowStockCount > 0 ? (
            <div className="alert alert--warning" style={{ marginTop: 12 }}>
              <PackageX size={17} />
              <div className="alert__content">
                <div className="alert__title">
                  {summary.lowStockCount} producto(s) con stock bajo
                </div>
                Reponlos para no perder ventas.
              </div>
              <Link to="/inventario" className="btn btn--link">
                Ver
              </Link>
            </div>
          ) : null}
        </section>

        <section className="card span-7">
          <div className="card__head">
            <div className="card__title">Últimas ventas</div>
            <Link to="/historial" className="btn btn--link">
              Ver historial <ArrowRight size={14} />
            </Link>
          </div>
          {summary && summary.recentSales.length > 0 ? (
            <div className="list">
              {summary.recentSales.map((sale) => (
                <div className="list__item" key={sale.id}>
                  <span className="list__icon">
                    <ReceiptText size={17} />
                  </span>
                  <div className="list__main">
                    <div className="list__title">
                      {sale.number}
                      {sale.customerName ? ` · ${sale.customerName}` : ''}
                    </div>
                    <div className="list__meta">
                      {formatTime(sale.createdAt)} · {sale.userName} ·{' '}
                      {sale.items.length} producto(s)
                    </div>
                  </div>
                  <div className="list__value">
                    <div className="money">{formatMoney(sale.totalCents)}</div>
                    <Badge tone={METHOD_TONES[sale.paymentMethod]}>
                      {METHOD_LABELS[sale.paymentMethod]}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<ReceiptText size={24} />}
              title="Aún no hay ventas"
              description="La primera venta del día aparecerá aquí."
              action={
                <Link to="/pos">
                  <Button size="sm">
                    <ShoppingCart size={16} /> Vender ahora
                  </Button>
                </Link>
              }
            />
          )}
        </section>

        <section className="card span-5">
          <div className="card__head">
            <div>
              <div className="card__title">Más vendidos hoy</div>
              <div className="card__hint">Por monto cobrado</div>
            </div>
          </div>
          {summary && summary.topProducts.length > 0 ? (
            <div>
              {summary.topProducts.map((product, index) => (
                <div className="rank-row" key={product.productId}>
                  <span className="rank-row__index">{index + 1}</span>
                  <div className="rank-row__main">
                    <div className="rank-row__title">{product.name}</div>
                    <div className="rank-row__meta">{product.qty} vendido(s)</div>
                  </div>
                  <div className="rank-row__value">{formatMoney(product.totalCents)}</div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<TrendingUp size={24} />}
              title="Sin movimiento hoy"
              description="Cuando vendas, verás aquí los productos que más salen."
            />
          )}
        </section>
      </div>
    </div>
  );
}
