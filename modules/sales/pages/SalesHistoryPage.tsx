import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ReceiptText, Search, TrendingUp } from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { listSales } from '@modules/sales/sales.service';
import {
  dateFromDayKey,
  dayKey,
  endOfDay,
  formatDate,
  formatDateTime,
  rangeForPreset,
  startOfDay,
} from '@core/utils/date';
import { formatMoney, formatQty } from '@core/utils/money';
import { PageHeader } from '@shared/components/PageHeader';
import { SearchInput } from '@shared/components/SearchInput';
import { Badge } from '@shared/components/Badge';
import { Button } from '@shared/components/Button';
import { Modal } from '@shared/components/Modal';
import { EmptyState } from '@shared/components/EmptyState';
import { StatCard } from '@shared/components/StatCard';
import type { PaymentMethod, Sale } from '@shared/models/types';

type Preset = 'today' | '7d' | '30d' | 'month' | 'custom';
type MethodFilter = 'all' | PaymentMethod;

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

const PRESETS: Array<{ id: Preset; label: string }> = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: 'month', label: 'Este mes' },
  { id: 'custom', label: 'Personalizado' },
];

export function SalesHistoryPage() {
  const auth = useAuth();
  const [preset, setPreset] = useState<Preset>('today');
  const [customFrom, setCustomFrom] = useState(dayKey(new Date()));
  const [customTo, setCustomTo] = useState(dayKey(new Date()));
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState<MethodFilter>('all');
  const [selected, setSelected] = useState<Sale | null>(null);

  const range = useMemo(() => {
    if (preset !== 'custom') return rangeForPreset(preset);
    const fromKey = customFrom <= customTo ? customFrom : customTo;
    const toKey = customFrom <= customTo ? customTo : customFrom;
    return {
      from: startOfDay(dateFromDayKey(fromKey)).toISOString(),
      to: endOfDay(dateFromDayKey(toKey)).toISOString(),
    };
  }, [preset, customFrom, customTo]);

  const sales = useLiveQuery(
    () => listSales({ from: range.from, to: range.to, limit: 10000 }),
    [range.from, range.to],
    [] as Sale[],
  );

  const user = auth.user;
  if (!user) return null;

  const business = auth.business;

  const term = search.trim().toLowerCase();
  const filtered = sales.filter((sale) => {
    if (method !== 'all' && sale.paymentMethod !== method) return false;
    if (!term) return true;
    return (
      sale.number.toLowerCase().includes(term) ||
      (sale.customerName ?? '').toLowerCase().includes(term) ||
      sale.userName.toLowerCase().includes(term)
    );
  });

  const totalCents = filtered.reduce((sum, sale) => sum + sale.totalCents, 0);
  const profitCents = filtered.reduce((sum, sale) => sum + sale.profitCents, 0);
  const averageCents = filtered.length > 0 ? Math.round(totalCents / filtered.length) : 0;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operación"
        title="Historial de ventas"
        subtitle="Consulta cada venta, su forma de pago y su ganancia. Todo queda guardado aunque no haya internet."
      />

      <div className="stat-grid">
        <StatCard
          label="Ventas del período"
          value={formatMoney(totalCents)}
          meta={`${filtered.length} ticket(s)`}
          icon={<ReceiptText size={20} />}
        />
        <StatCard
          label="Ticket promedio"
          value={formatMoney(averageCents)}
          meta="Promedio por venta"
          icon={<TrendingUp size={20} />}
          tone="accent"
          delay={60}
        />
        <StatCard
          label="Ganancia estimada"
          value={formatMoney(profitCents)}
          meta="Ventas menos costo"
          icon={<TrendingUp size={20} />}
          tone="info"
          delay={120}
        />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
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
                value={customFrom}
                onChange={(event) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setCustomFrom(event.target.value);
                }}
                aria-label="Desde"
              />
              <span className="muted-soft">a</span>
              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                value={customTo}
                onChange={(event) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setCustomTo(event.target.value);
                }}
                aria-label="Hasta"
              />
            </div>
          ) : null}

          <div className="toolbar__grow">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar por número, cliente o cajero"
            />
          </div>

          <select
            className="select"
            style={{ width: 150 }}
            value={method}
            onChange={(event) => setMethod(event.target.value as MethodFilter)}
            aria-label="Forma de pago"
          >
            <option value="all">Todas las formas</option>
            <option value="cash">Efectivo</option>
            <option value="transfer">Transferencia</option>
            <option value="card">Tarjeta</option>
            <option value="credit">Fiado</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search size={26} />}
            title="No hay ventas en este período"
            description="Prueba con otro rango de fechas o quita los filtros."
          />
        ) : (
          <>
            <div className="table-wrap table-desktop">
              <table className="table">
                <thead>
                  <tr>
                    <th>Venta</th>
                    <th>Fecha</th>
                    <th>Cliente</th>
                    <th>Cajero</th>
                    <th>Pago</th>
                    <th className="text-right">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((sale) => (
                    <tr key={sale.id}>
                      <td>
                        <div className="table__primary">{sale.number}</div>
                        <div className="table__secondary">
                          {sale.items.length} producto(s) · {formatQty(sale.items.reduce((sum, item) => sum + item.qty, 0))} unidades
                        </div>
                      </td>
                      <td>{formatDateTime(sale.createdAt)}</td>
                      <td>{sale.customerName ?? 'Mostrador'}</td>
                      <td>{sale.userName}</td>
                      <td>
                        <Badge tone={METHOD_TONES[sale.paymentMethod]}>
                          {METHOD_LABELS[sale.paymentMethod]}
                        </Badge>
                      </td>
                      <td className="text-right">
                        <span className="money">{formatMoney(sale.totalCents)}</span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <Button variant="ghost" size="sm" onClick={() => setSelected(sale)}>
                            Ver
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {filtered.map((sale) => (
                <button
                  type="button"
                  key={sale.id}
                  className="mobile-card"
                  style={{ textAlign: 'left', width: '100%' }}
                  onClick={() => setSelected(sale)}
                >
                  <div className="mobile-card__head">
                    <div>
                      <div className="table__primary">{sale.number}</div>
                      <div className="table__secondary">
                        {formatDate(sale.createdAt)} · {sale.userName}
                      </div>
                    </div>
                    <Badge tone={METHOD_TONES[sale.paymentMethod]}>
                      {METHOD_LABELS[sale.paymentMethod]}
                    </Badge>
                  </div>
                  <div className="row row--between" style={{ marginTop: 10 }}>
                    <span className="muted-soft">
                      {sale.customerName ?? 'Mostrador'} · {sale.items.length} producto(s)
                    </span>
                    <span className="money">{formatMoney(sale.totalCents)}</span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Venta ${selected.number}` : 'Venta'}
        subtitle={selected ? formatDateTime(selected.createdAt) : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>
              Cerrar
            </Button>
          </>
        }
      >
        {selected ? (
          <div className="receipt">
            <div className="receipt__head">
              <div className="receipt__business">{business?.name ?? 'Colmado'}</div>
              <div className="receipt__meta">
                {selected.number} · {formatDateTime(selected.createdAt)}
              </div>
              <div className="receipt__meta">
                Atendió: {selected.userName}
                {selected.customerName ? ` · Cliente: ${selected.customerName}` : ''}
              </div>
            </div>

            <div className="receipt__items">
              {selected.items.map((item) => (
                <div className="receipt__item" key={item.productId}>
                  <span>
                    {item.name} · {formatQty(item.qty)} x {formatMoney(item.unitPriceCents)}
                  </span>
                  <span className="tnum">{formatMoney(item.lineTotalCents)}</span>
                </div>
              ))}
            </div>

            <div className="receipt__totals">
              <div className="receipt__row">
                <span>Subtotal</span>
                <span className="tnum">{formatMoney(selected.subtotalCents)}</span>
              </div>
              {selected.discountCents > 0 ? (
                <div className="receipt__row">
                  <span>Descuento ({selected.discountPercent}%)</span>
                  <span className="tnum">- {formatMoney(selected.discountCents)}</span>
                </div>
              ) : null}
              <div className="receipt__row receipt__row--total">
                <span>Total</span>
                <span className="tnum">{formatMoney(selected.totalCents)}</span>
              </div>
              <div className="receipt__row">
                <span>Forma de pago</span>
                <span>{METHOD_LABELS[selected.paymentMethod]}</span>
              </div>
              {selected.paymentMethod === 'cash' ? (
                <>
                  <div className="receipt__row">
                    <span>Recibido</span>
                    <span className="tnum">{formatMoney(selected.amountPaidCents)}</span>
                  </div>
                  <div className="receipt__row">
                    <span>Devuelta</span>
                    <span className="tnum">{formatMoney(selected.changeCents)}</span>
                  </div>
                </>
              ) : null}
              {selected.paymentMethod === 'credit' ? (
                <div className="receipt__row">
                  <span>Queda fiado</span>
                  <span className="tnum">
                    {formatMoney(selected.totalCents - selected.amountPaidCents)}
                  </span>
                </div>
              ) : null}
            </div>

            {selected.note ? (
              <p className="hint" style={{ marginTop: 10 }}>
                Nota: {selected.note}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
