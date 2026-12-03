import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Banknote,
  CreditCard,
  Landmark,
  PackageX,
  ReceiptText,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { getReportSummary } from '@modules/reports/reports.service';
import { dateFromDayKey, dayKey, formatDateTime, startOfDay, endOfDay } from '@core/utils/date';
import { formatMoney, formatQty, percentOf } from '@core/utils/money';
import { PageHeader } from '@shared/components/PageHeader';
import { MiniBarChart } from '@shared/components/MiniBarChart';
import { EmptyState } from '@shared/components/EmptyState';
import { Badge } from '@shared/components/Badge';
import { Link } from 'react-router-dom';
import { Button } from '@shared/components/Button';
import type { ReportSummary } from '@shared/models/types';

type Preset = 'today' | '7d' | '30d' | 'month' | 'custom';

const PRESETS: Array<{ id: Preset; label: string }> = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: 'month', label: 'Este mes' },
  { id: 'custom', label: 'Personalizado' },
];

const PAYMENT_ROWS = [
  { key: 'cashCents', label: 'Efectivo', icon: Banknote },
  { key: 'transferCents', label: 'Transferencia', icon: Landmark },
  { key: 'cardCents', label: 'Tarjeta', icon: CreditCard },
  { key: 'creditCents', label: 'Fiado', icon: Users },
] as const;

export function ReportsPage() {
  const [preset, setPreset] = useState<Preset>('today');
  const [fromKey, setFromKey] = useState(dayKey(new Date()));
  const [toKey, setToKey] = useState(dayKey(new Date()));

  const range = useMemo(() => {
    if (preset !== 'custom') return undefined;
    const start = fromKey <= toKey ? fromKey : toKey;
    const end = fromKey <= toKey ? toKey : fromKey;
    return {
      from: startOfDay(dateFromDayKey(start)).toISOString(),
      to: endOfDay(dateFromDayKey(end)).toISOString(),
    };
  }, [preset, fromKey, toKey]);

  const report = useLiveQuery(
    () => getReportSummary({ preset, from: range?.from, to: range?.to }),
    [preset, range?.from, range?.to],
    null as ReportSummary | null,
  );

  const chartData = (report?.salesByDay ?? []).map((day) => ({
    label: day.label,
    value: day.totalCents,
  }));

  const maxPayment = Math.max(
    report?.cashCents ?? 0,
    report?.transferCents ?? 0,
    report?.cardCents ?? 0,
    report?.creditCents ?? 0,
    1,
  );

  return (
    <div className="page">
      <PageHeader
        eyebrow="Análisis"
        title="Reportes"
        subtitle="Mira cómo va el negocio: ventas, ganancia, formas de pago y productos."
      />

      <div className="card">
        <div className="toolbar">
          <div className="tabs">
            {PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`tab ${preset === item.id ? 'tab--active' : ''}`}
                onClick={() => setPreset(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {preset === 'custom' ? (
            <div className="row row--wrap">
              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                value={fromKey}
                onChange={(event) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setFromKey(event.target.value);
                }}
                aria-label="Desde"
              />
              <span className="muted-soft">a</span>
              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                value={toKey}
                onChange={(event) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setToKey(event.target.value);
                }}
                aria-label="Hasta"
              />
            </div>
          ) : null}
          {report ? (
            <span className="hint" style={{ marginLeft: 'auto' }}>
              {formatDateTime(report.from)} — {formatDateTime(report.to)}
            </span>
          ) : null}
        </div>
      </div>

      {!report || (report.tickets === 0 && (report.creditPaymentsCents ?? 0) === 0) ? (
        <div className="card" style={{ marginTop: 16 }}>
          <EmptyState
            icon={<ReceiptText size={28} />}
            title="Sin ventas en este período"
            description="Prueba con otro rango de fechas o registra una venta."
            action={
              <Link to="/pos">
                <Button size="sm">Ir al POS</Button>
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="report-summary" style={{ marginTop: 16 }}>
            <div className="report-summary__item">
              <div className="report-summary__label">Ventas</div>
              <div className="report-summary__value">{formatMoney(report.salesCents)}</div>
            </div>
            <div className="report-summary__item">
              <div className="report-summary__label">Tickets</div>
              <div className="report-summary__value">{report.tickets}</div>
            </div>
            <div className="report-summary__item">
              <div className="report-summary__label">Ticket promedio</div>
              <div className="report-summary__value">{formatMoney(report.averageTicketCents)}</div>
            </div>
            <div className="report-summary__item">
              <div className="report-summary__label">Ganancia</div>
              <div className="report-summary__value" style={{ color: 'var(--success)' }}>
                {formatMoney(report.profitCents)}
              </div>
            </div>
            <div className="report-summary__item">
              <div className="report-summary__label">Descuentos</div>
              <div className="report-summary__value">{formatMoney(report.discountCents)}</div>
            </div>
            {Boolean(report.creditPaymentsCents) && (
              <div className="report-summary__item">
                <div className="report-summary__label">Abonos recibidos</div>
                <div className="report-summary__value" style={{ color: 'var(--primary)' }}>
                  {formatMoney(report.creditPaymentsCents ?? 0)}
                </div>
              </div>
            )}
          </div>

          <div className="dash-grid" style={{ marginTop: 16 }}>
            <section className="card span-8">
              <div className="card__head">
                <div>
                  <div className="card__title">Ventas por día</div>
                  <div className="card__hint">Total incluidos los fiados</div>
                </div>
                <Badge tone="success" dot>
                  {report.tickets} venta(s)
                </Badge>
              </div>
              <MiniBarChart data={chartData} showValues={chartData.length <= 8} />
            </section>

            <section className="card span-4">
              <div className="card__head">
                <div>
                  <div className="card__title">Formas de pago</div>
                  <div className="card__hint">Distribución del monto vendido</div>
                </div>
              </div>
              {PAYMENT_ROWS.map((row) => {
                const Icon = row.icon;
                const value = report[row.key];
                return (
                  <div className="payment-row" key={row.key}>
                    <span className="payment-row__label">
                      <Icon size={15} /> {row.label}
                    </span>
                    <span className="progress">
                      <span
                        className="progress__bar"
                        style={{ width: `${percentOf(value, maxPayment)}%` }}
                      />
                    </span>
                    <span className="payment-row__value">{formatMoney(value)}</span>
                  </div>
                );
              })}
            </section>

            <section className="card span-6">
              <div className="card__head">
                <div>
                  <div className="card__title">Productos más vendidos</div>
                  <div className="card__hint">Por monto cobrado en el período</div>
                </div>
              </div>
              {report.topProducts.length === 0 ? (
                <p className="muted-soft">Sin productos vendidos.</p>
              ) : (
                <div>
                  {report.topProducts.map((product, index) => (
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
              )}
            </section>

            <section className="card span-6">
              <div className="card__head">
                <div>
                  <div className="card__title">Pendientes</div>
                  <div className="card__hint">Lo que necesita atención</div>
                </div>
              </div>
              <div className="stack">
                <div className="difference">
                  <span className="row" style={{ gap: 8 }}>
                    <Users size={17} /> Por cobrar (fiados)
                  </span>
                  <strong className="tnum">{formatMoney(report.receivablesCents)}</strong>
                </div>
                <p className="hint" style={{ marginTop: -6 }}>
                  {report.customersWithDebt} cliente(s) con deuda.
                </p>
                <div className="difference">
                  <span className="row" style={{ gap: 8 }}>
                    <PackageX size={17} /> Productos con stock bajo
                  </span>
                  <strong className="tnum">{report.lowStock.length}</strong>
                </div>
                {report.lowStock.length > 0 ? (
                  <div>
                    {report.lowStock.slice(0, 5).map((product) => (
                      <div className="rank-row" key={product.id}>
                        <span className="rank-row__index">
                          <TrendingDown size={12} />
                        </span>
                        <div className="rank-row__main">
                          <div className="rank-row__title">{product.name}</div>
                          <div className="rank-row__meta">
                            Quedan {formatQty(product.stock)} · mínimo {formatQty(product.minStock)}
                          </div>
                        </div>
                      </div>
                    ))}
                    <Link to="/inventario" className="btn btn--link" style={{ marginTop: 8 }}>
                      Ver inventario
                    </Link>
                  </div>
                ) : null}
              </div>
            </section>

            <section className="card span-12">
              <div className="card__head">
                <div>
                  <div className="card__title">Resumen de ganancia</div>
                  <div className="card__hint">Ventas menos costo de lo vendido</div>
                </div>
              </div>
              <div className="report-summary">
                <div className="report-summary__item">
                  <div className="report-summary__label">Ventas</div>
                  <div className="report-summary__value">{formatMoney(report.salesCents)}</div>
                </div>
                <div className="report-summary__item">
                  <div className="report-summary__label">Costo</div>
                  <div className="report-summary__value">{formatMoney(report.costCents)}</div>
                </div>
                <div className="report-summary__item">
                  <div className="report-summary__label">Ganancia</div>
                  <div className="report-summary__value" style={{ color: 'var(--success)' }}>
                    {formatMoney(report.profitCents)}
                  </div>
                </div>
                <div className="report-summary__item">
                  <div className="report-summary__label">Margen</div>
                  <div className="report-summary__value">
                    {report.salesCents > 0
                      ? `${Math.round(percentOf(report.profitCents, report.salesCents))}%`
                      : '—'}
                  </div>
                </div>
                <div className="report-summary__item">
                  <div className="report-summary__label">Tendencia</div>
                  <div className="report-summary__value">
                    {report.profitCents >= 0 ? (
                      <span className="row" style={{ gap: 5, color: 'var(--success)' }}>
                        <TrendingUp size={15} /> Positiva
                      </span>
                    ) : (
                      <span className="row" style={{ gap: 5, color: 'var(--danger)' }}>
                        <TrendingDown size={15} /> Negativa
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
