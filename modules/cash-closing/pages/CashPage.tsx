import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  Lock,
  LockOpen,
  Plus,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import {
  closeCashSession,
  getOpenSummary,
  getSessionSummary,
  listCashSessions,
  openCashSession,
  registerCashMovement,
  type CashSummary,
} from '@modules/cash-closing/cash.service';
import { can } from '@core/security/permissions';
import { toUserMessage } from '@core/errors';
import { formatMoney, formatMoneyInput, parseMoneyToCents } from '@core/utils/money';
import { formatDateTime } from '@core/utils/date';
import { PageHeader } from '@shared/components/PageHeader';
import { Button } from '@shared/components/Button';
import { Badge } from '@shared/components/Badge';
import { Modal } from '@shared/components/Modal';
import { FormField } from '@shared/components/FormField';
import { EmptyState } from '@shared/components/EmptyState';
import { StatCard } from '@shared/components/StatCard';
import { useToast } from '@shared/components/ToastProvider';
import type { CashMovement, CashSession } from '@shared/models/types';

const MOVEMENT_LABELS: Record<CashMovement['type'], string> = {
  sale: 'Venta en efectivo',
  credit_payment: 'Abono de fiado',
  deposit: 'Entrada de efectivo',
  withdrawal: 'Retiro de efectivo',
};

export function CashPage() {
  const auth = useAuth();
  const toast = useToast();

  const [openModal, setOpenModal] = useState(false);
  const [openingInput, setOpeningInput] = useState('0.00');
  const [movementModal, setMovementModal] = useState<'deposit' | 'withdrawal' | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [movementNote, setMovementNote] = useState('');
  const [closeModal, setCloseModal] = useState(false);
  const [countedInput, setCountedInput] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const summary = useLiveQuery(() => getOpenSummary(), [], null as CashSummary | null);
  const sessions = useLiveQuery(() => listCashSessions(40), [], [] as CashSession[]);
  const history = useLiveQuery(
    () => (historyId ? getSessionSummary(historyId) : Promise.resolve(null)),
    [historyId],
    null as CashSummary | null,
  );

  const user = auth.user;
  if (!user) return null;

  const canOpen = can(user, 'cash.open');
  const canClose = can(user, 'cash.close');
  const closedSessions = sessions.filter((session) => session.status === 'closed');

  const expectedCents = summary?.expectedCents ?? 0;

  const enterOpening = async () => {
    if (!summary) {
      setOpeningInput('0.00');
      setOpenModal(true);
    }
  };

  const submitOpen = async () => {
    const cents = parseMoneyToCents(openingInput);
    if (!Number.isFinite(cents) || cents < 0) {
      toast.error('El fondo inicial no es válido.');
      return;
    }
    setSaving(true);
    try {
      const session = await openCashSession(user, cents);
      toast.success(`Caja ${session.code} abierta.`);
      setOpenModal(false);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const openMovement = (type: 'deposit' | 'withdrawal') => {
    setAmountInput('');
    setMovementNote('');
    setMovementModal(type);
  };

  const submitMovement = async () => {
    if (!summary || !movementModal) return;
    const cents = parseMoneyToCents(amountInput);
    if (!Number.isFinite(cents) || cents <= 0) {
      toast.error('El monto debe ser mayor que cero.');
      return;
    }
    setSaving(true);
    try {
      await registerCashMovement(user, {
        sessionId: summary.session.id,
        type: movementModal,
        amountCents: cents,
        note: movementNote,
      });
      toast.success(
        movementModal === 'deposit' ? 'Entrada registrada.' : 'Retiro registrado.',
      );
      setMovementModal(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const openClose = () => {
    setCountedInput(formatMoneyInput(expectedCents));
    setCloseNotes('');
    setCloseModal(true);
  };

  const countedCents = parseMoneyToCents(countedInput);
  const differenceCents =
    Number.isFinite(countedCents) && summary ? countedCents - summary.expectedCents : 0;

  const submitClose = async () => {
    if (!summary) return;
    if (!Number.isFinite(countedCents) || countedCents < 0) {
      toast.error('El efectivo contado no es válido.');
      return;
    }
    setSaving(true);
    try {
      const closed = await closeCashSession(user, {
        sessionId: summary.session.id,
        countedCents,
        notes: closeNotes,
      });
      toast.success(
        closed.differenceCents === 0
          ? 'Caja cerrada. Cuadre perfecto.'
          : `Caja cerrada con una diferencia de ${formatMoney(closed.differenceCents ?? 0)}.`,
      );
      setCloseModal(false);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const renderMovement = (movement: CashMovement) => {
    const negative = movement.type === 'withdrawal';
    return (
      <div className="ledger__item" key={movement.id}>
        <span className={`ledger__icon ${negative ? '' : 'ledger__icon--payment'}`}>
          {negative ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
        </span>
        <div className="ledger__main">
          <div className="ledger__title">{MOVEMENT_LABELS[movement.type]}</div>
          <div className="ledger__meta">
            {movement.userName} · {formatDateTime(movement.createdAt)}
            {movement.note ? ` · ${movement.note}` : ''}
          </div>
        </div>
        <div className="ledger__amount">
          {negative ? '-' : '+'}
          {formatMoney(movement.amountCents)}
        </div>
      </div>
    );
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operación"
        title="Caja"
        subtitle="Abre el día, registra movimientos y cierra con el cuadre del efectivo."
        actions={
          !summary && canOpen ? (
            <Button onClick={() => void enterOpening()}>
              <LockOpen size={18} /> Abrir caja
            </Button>
          ) : summary && canClose ? (
            <Button variant="secondary" onClick={openClose}>
              <Lock size={18} /> Cerrar caja
            </Button>
          ) : null
        }
      />

      {summary ? (
        <>
          <section className="cash-hero">
            <div>
              <span className="cash-hero__status">
                <span className="status-dot" /> Caja abierta
              </span>
              <h1>{summary.session.code}</h1>
              <p>
                Abierta por {summary.session.openedByName} ·{' '}
                {formatDateTime(summary.session.openedAt)}
              </p>
            </div>
            <div className="cash-actions">
              <Button variant="secondary" onClick={() => openMovement('deposit')} disabled={!canClose}>
                <Plus size={16} /> Entrada
              </Button>
              <Button
                variant="secondary"
                onClick={() => openMovement('withdrawal')}
                disabled={!canClose}
              >
                <ArrowUpRight size={16} /> Retiro
              </Button>
              {canClose ? (
                <Button onClick={openClose}>
                  <Lock size={16} /> Cerrar caja
                </Button>
              ) : null}
            </div>
          </section>

          <div className="stat-grid">
            <StatCard
              label="Fondo inicial"
              value={formatMoney(summary.openingCents)}
              meta="Con lo que abriste"
              icon={<Wallet size={20} />}
              tone="info"
            />
            <StatCard
              label="Ventas en efectivo"
              value={formatMoney(summary.salesCashCents)}
              meta={`${summary.movements.filter((movement) => movement.type === 'sale').length} venta(s)`}
              icon={<Banknote size={20} />}
              delay={60}
            />
            <StatCard
              label="Abonos en efectivo"
              value={formatMoney(summary.creditPaymentsCents)}
              meta={`${summary.movements.filter((movement) => movement.type === 'credit_payment').length} abono(s)`}
              icon={<ArrowDownLeft size={20} />}
              tone="accent"
              delay={120}
            />
            <StatCard
              label="Efectivo esperado"
              value={formatMoney(summary.expectedCents)}
              meta={`Entradas ${formatMoney(summary.depositsCents)} · Retiros ${formatMoney(summary.withdrawalsCents)}`}
              icon={<ReceiptText size={20} />}
              delay={180}
            />
          </div>

          <div className="dash-grid" style={{ marginTop: 16 }}>
            <section className="card span-7">
              <div className="card__head">
                <div>
                  <div className="card__title">Movimientos de la caja</div>
                  <div className="card__hint">Ventas, abonos, entradas y retiros</div>
                </div>
                <Badge tone="success" dot>
                  En vivo
                </Badge>
              </div>
              {summary.movements.length === 0 ? (
                <EmptyState
                  icon={<ReceiptText size={24} />}
                  title="Sin movimientos todavía"
                  description="Las ventas y los abonos en efectivo aparecerán aquí."
                />
              ) : (
                <div className="ledger">
                  {[...summary.movements].reverse().map(renderMovement)}
                </div>
              )}
            </section>

            <section className="card span-5">
              <div className="card__head">
                <div className="card__title">Resumen del cuadre</div>
              </div>
              <div className="cash-stats">
                <div className="cash-stat">
                  <div className="cash-stat__label">Fondo inicial</div>
                  <div className="cash-stat__value">{formatMoney(summary.openingCents)}</div>
                </div>
                <div className="cash-stat">
                  <div className="cash-stat__label">Ventas en efectivo</div>
                  <div className="cash-stat__value">{formatMoney(summary.salesCashCents)}</div>
                </div>
                <div className="cash-stat">
                  <div className="cash-stat__label">Abonos</div>
                  <div className="cash-stat__value">{formatMoney(summary.creditPaymentsCents)}</div>
                </div>
                <div className="cash-stat">
                  <div className="cash-stat__label">Entradas</div>
                  <div className="cash-stat__value">{formatMoney(summary.depositsCents)}</div>
                </div>
                <div className="cash-stat">
                  <div className="cash-stat__label">Retiros</div>
                  <div className="cash-stat__value">- {formatMoney(summary.withdrawalsCents)}</div>
                </div>
                <div className="cash-stat cash-stat--total">
                  <div className="cash-stat__label">Esperado en caja</div>
                  <div className="cash-stat__value">{formatMoney(summary.expectedCents)}</div>
                </div>
              </div>
              <p className="hint" style={{ marginTop: 12 }}>
                Al cerrar, cuenta el efectivo físico y escribe el monto. El sistema calcula la
                diferencia.
              </p>
              {canClose ? (
                <Button block style={{ marginTop: 12 }} onClick={openClose}>
                  <Lock size={17} /> Cerrar y cuadrar
                </Button>
              ) : null}
            </section>
          </div>
        </>
      ) : (
        <div className="card">
          <EmptyState
            icon={<Lock size={28} />}
            title="La caja está cerrada"
            description="Abre la caja con el fondo inicial del día para empezar a cobrar."
            action={
              canOpen ? (
                <Button onClick={() => void enterOpening()}>
                  <LockOpen size={17} /> Abrir caja
                </Button>
              ) : (
                <span className="hint">Pide a un encargado que abra la caja.</span>
              )
            }
          />
        </div>
      )}

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card__head">
          <div>
            <div className="card__title">Historial de cierres</div>
            <div className="card__hint">Últimas cajas del negocio con su diferencia</div>
          </div>
          <Badge tone="neutral">{closedSessions.length} cierre(s)</Badge>
        </div>
        {closedSessions.length === 0 ? (
          <EmptyState
            icon={<Clock size={24} />}
            title="Sin cierres"
            description="Cuando cierres una caja quedará registrada aquí."
          />
        ) : (
          <div className="table-wrap table-desktop">
            <table className="table">
              <thead>
                <tr>
                  <th>Caja</th>
                  <th>Cerrada</th>
                  <th>Por</th>
                  <th className="text-right">Esperado</th>
                  <th className="text-right">Contado</th>
                  <th className="text-right">Diferencia</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {closedSessions.map((session) => (
                  <tr key={session.id}>
                    <td className="table__primary">{session.code}</td>
                    <td>{session.closedAt ? formatDateTime(session.closedAt) : '—'}</td>
                    <td>{session.closedByName ?? '—'}</td>
                    <td className="text-right tnum">{formatMoney(session.expectedCents ?? 0)}</td>
                    <td className="text-right tnum">{formatMoney(session.countedCents ?? 0)}</td>
                    <td className="text-right">
                      <Badge
                        tone={
                          (session.differenceCents ?? 0) === 0
                            ? 'success'
                            : (session.differenceCents ?? 0) > 0
                              ? 'info'
                              : 'danger'
                        }
                      >
                        {formatMoney(session.differenceCents ?? 0)}
                      </Badge>
                    </td>
                    <td>
                      <div className="table-actions">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setHistoryId(session.id)}
                        >
                          Ver
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {closedSessions.length > 0 ? (
          <div className="mobile-cards">
            {closedSessions.map((session) => (
              <button
                type="button"
                key={session.id}
                className="mobile-card"
                style={{ width: '100%', textAlign: 'left' }}
                onClick={() => setHistoryId(session.id)}
              >
                <div className="mobile-card__head">
                  <div>
                    <div className="table__primary">{session.code}</div>
                    <div className="table__secondary">
                      {session.closedAt ? formatDateTime(session.closedAt) : ''}
                    </div>
                  </div>
                  <Badge
                    tone={
                      (session.differenceCents ?? 0) === 0
                        ? 'success'
                        : (session.differenceCents ?? 0) > 0
                          ? 'info'
                          : 'danger'
                    }
                  >
                    {formatMoney(session.differenceCents ?? 0)}
                  </Badge>
                </div>
                <div className="row row--between" style={{ marginTop: 10 }}>
                  <span className="muted-soft">Contado</span>
                  <span className="money">{formatMoney(session.countedCents ?? 0)}</span>
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <Modal
        open={openModal}
        onClose={() => !saving && setOpenModal(false)}
        title="Abrir caja"
        size="sm"
        subtitle="Cuenta el fondo con el que empiezas el día."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpenModal(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void submitOpen()} loading={saving}>
              <LockOpen size={17} /> Abrir caja
            </Button>
          </>
        }
      >
        <div className="stack">
          <FormField
            label="Fondo inicial (RD$)"
            htmlFor="opening-amount"
            hint="Efectivo que ya está en la caja al empezar. Puede ser cero."
          >
            <input
              id="opening-amount"
              className="input"
              inputMode="decimal"
              value={openingInput}
              onChange={(event) => setOpeningInput(event.target.value)}
              autoFocus
            />
          </FormField>
          <div className="row row--wrap">
            {[0, 100000, 200000, 500000].map((value) => (
              <button
                key={value}
                type="button"
                className="chip"
                onClick={() => setOpeningInput(formatMoneyInput(value))}
              >
                {value === 0 ? 'Sin fondo' : formatMoney(value)}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={movementModal !== null}
        onClose={() => !saving && setMovementModal(null)}
        title={movementModal === 'deposit' ? 'Entrada de efectivo' : 'Retiro de efectivo'}
        size="sm"
        subtitle={
          movementModal === 'deposit'
            ? 'Dinero que entra a la caja (cambio, fondo extra).'
            : 'Dinero que sale de la caja (pago a proveedor, retiro del dueño).'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setMovementModal(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void submitMovement()} loading={saving}>
              Registrar
            </Button>
          </>
        }
      >
        <div className="stack">
          <FormField label="Monto (RD$)" htmlFor="movement-amount">
            <input
              id="movement-amount"
              className="input"
              inputMode="decimal"
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              placeholder="0.00"
              autoFocus
            />
          </FormField>
          <FormField label="Motivo" htmlFor="movement-note" optional>
            <input
              id="movement-note"
              className="input"
              value={movementNote}
              onChange={(event) => setMovementNote(event.target.value)}
              maxLength={200}
              placeholder="Ej. pago a proveedor"
            />
          </FormField>
          {summary ? (
            <div className="difference">
              <span className="muted-soft">Efectivo esperado ahora</span>
              <strong className="tnum">{formatMoney(summary.expectedCents)}</strong>
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={closeModal}
        onClose={() => !saving && setCloseModal(false)}
        title="Cerrar caja"
        subtitle={summary ? `${summary.session.code} · esperado ${formatMoney(expectedCents)}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCloseModal(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void submitClose()} loading={saving}>
              <CheckCircle2 size={17} /> Cerrar caja
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="cash-stats">
            <div className="cash-stat">
              <div className="cash-stat__label">Esperado</div>
              <div className="cash-stat__value">{formatMoney(expectedCents)}</div>
            </div>
            <div className="cash-stat cash-stat--total">
              <div className="cash-stat__label">Diferencia</div>
              <div className="cash-stat__value">{formatMoney(differenceCents)}</div>
            </div>
          </div>
          <div
            className={`difference ${
              differenceCents === 0 ? 'difference--ok' : 'difference--bad'
            }`}
          >
            <span>{differenceCents === 0 ? 'Cuadra exacto' : differenceCents > 0 ? 'Sobra' : 'Falta'}</span>
            <strong className="tnum">{formatMoney(Math.abs(differenceCents))}</strong>
          </div>
          <FormField
            label="Efectivo contado (RD$)"
            htmlFor="counted-amount"
            hint="Cuenta el dinero físico y escribe el total."
          >
            <input
              id="counted-amount"
              className="input"
              inputMode="decimal"
              value={countedInput}
              onChange={(event) => setCountedInput(event.target.value)}
              autoFocus
            />
          </FormField>
          <FormField label="Notas del cierre" htmlFor="close-notes" optional>
            <textarea
              id="close-notes"
              className="textarea"
              value={closeNotes}
              onChange={(event) => setCloseNotes(event.target.value)}
              maxLength={300}
              rows={2}
              placeholder="Ej. faltante por cambio mal dado"
            />
          </FormField>
        </div>
      </Modal>

      <Modal
        open={Boolean(historyId)}
        onClose={() => setHistoryId(null)}
        title={history ? `Caja ${history.session.code}` : 'Detalle del cierre'}
        subtitle={
          history?.session.closedAt ? `Cerrada ${formatDateTime(history.session.closedAt)}` : undefined
        }
        size="wide"
        footer={
          <Button variant="ghost" onClick={() => setHistoryId(null)}>
            Cerrar
          </Button>
        }
      >
        {history ? (
          <div className="stack">
            <div className="cash-stats">
              <div className="cash-stat">
                <div className="cash-stat__label">Fondo inicial</div>
                <div className="cash-stat__value">{formatMoney(history.session.openingCents)}</div>
              </div>
              <div className="cash-stat">
                <div className="cash-stat__label">Ventas en efectivo</div>
                <div className="cash-stat__value">{formatMoney(history.salesCashCents)}</div>
              </div>
              <div className="cash-stat">
                <div className="cash-stat__label">Esperado</div>
                <div className="cash-stat__value">
                  {formatMoney(history.session.expectedCents ?? history.expectedCents)}
                </div>
              </div>
              <div className="cash-stat">
                <div className="cash-stat__label">Contado</div>
                <div className="cash-stat__value">{formatMoney(history.session.countedCents ?? 0)}</div>
              </div>
              <div className="cash-stat cash-stat--total">
                <div className="cash-stat__label">Diferencia</div>
                <div className="cash-stat__value">
                  {formatMoney(history.session.differenceCents ?? 0)}
                </div>
              </div>
            </div>
            {history.session.notes ? (
              <div className="alert alert--info">
                <ReceiptText size={17} />
                <div className="alert__content">{history.session.notes}</div>
              </div>
            ) : null}
            <div className="ledger">
              {history.movements.length === 0 ? (
                <p className="muted-soft">Esta caja no tuvo movimientos.</p>
              ) : (
                [...history.movements].reverse().map(renderMovement)
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
