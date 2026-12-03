import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookUser,
  CreditCard,
  HandCoins,
  Pencil,
  Plus,
  Search,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import {
  addCreditPayment,
  createCustomer,
  deactivateCustomer,
  getCustomerLedger,
  listCustomerDebts,
  listCustomers,
  updateCustomer,
  type CustomerInput,
} from '@modules/credit/credit.service';
import { getOpenSummary } from '@modules/cash-closing/cash.service';
import { can } from '@core/security/permissions';
import { toUserMessage } from '@core/errors';
import { formatMoney, formatMoneyInput, parseMoneyToCents } from '@core/utils/money';
import { formatDateTime, relativeTime } from '@core/utils/date';
import { PageHeader } from '@shared/components/PageHeader';
import { StatCard } from '@shared/components/StatCard';
import { SearchInput } from '@shared/components/SearchInput';
import { Button } from '@shared/components/Button';
import { Avatar } from '@shared/components/Avatar';
import { Modal } from '@shared/components/Modal';
import { FormField } from '@shared/components/FormField';
import { EmptyState } from '@shared/components/EmptyState';
import { Tabs } from '@shared/components/Tabs';
import { ConfirmDialog } from '@shared/components/ConfirmDialog';
import { useToast } from '@shared/components/ToastProvider';
import type {
  CreditPaymentMethod,
  Customer,
  CustomerDebt,
  LedgerEntry,
} from '@shared/models/types';

const emptyCustomer: CustomerInput = { name: '', phone: '', address: '', notes: '' };

export function CreditPage() {
  const auth = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('debtors');
  const [search, setSearch] = useState('');
  const [customerModal, setCustomerModal] = useState<'create' | 'edit' | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerInput>(emptyCustomer);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [paymentFor, setPaymentFor] = useState<Customer | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<CreditPaymentMethod>('cash');
  const [paymentNote, setPaymentNote] = useState('');
  const [deactivating, setDeactivating] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);

  const debts = useLiveQuery(() => listCustomerDebts(false), [], [] as CustomerDebt[]);
  const allDebts = useLiveQuery(() => listCustomerDebts(true), [], [] as CustomerDebt[]);
  const customers = useLiveQuery(() => listCustomers(), [], [] as Customer[]);
  const cash = useLiveQuery(() => getOpenSummary(), [], null);
  const ledger = useLiveQuery(
    () => (detailId ? getCustomerLedger(detailId) : Promise.resolve(null)),
    [detailId],
    null,
  );

  const user = auth.user;
  const canManage = user ? can(user, 'credit.manage') : false;

  const term = search.trim().toLowerCase();
  const filteredDebts = useMemo(
    () =>
      debts.filter((row) => {
        if (!term) return true;
        return (
          row.customer.name.toLowerCase().includes(term) ||
          row.customer.phone.toLowerCase().includes(term)
        );
      }),
    [debts, term],
  );

  const filteredCustomers = useMemo(
    () =>
      allDebts.filter((row) => {
        if (!term) return true;
        return (
          row.customer.name.toLowerCase().includes(term) ||
          row.customer.phone.toLowerCase().includes(term)
        );
      }),
    [allDebts, term],
  );

  if (!user) return null;

  const totalDebtCents = debts.reduce((sum, row) => sum + row.balanceCents, 0);
  const totalCreditCents = allDebts.reduce((sum, row) => sum + row.totalCreditCents, 0);
  const totalPaidCents = allDebts.reduce((sum, row) => sum + row.totalPaidCents, 0);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyCustomer);
    setCustomerModal('create');
  };

  const openEdit = (customer: Customer) => {
    setEditing(customer);
    setForm({
      name: customer.name,
      phone: customer.phone,
      address: customer.address ?? '',
      notes: customer.notes ?? '',
    });
    setCustomerModal('edit');
  };

  const saveCustomer = async () => {
    setSaving(true);
    try {
      if (customerModal === 'edit' && editing) {
        await updateCustomer(user, editing.id, form);
        toast.success('Cliente actualizado.');
      } else {
        const created = await createCustomer(user, form);
        toast.success(`Cliente "${created.name}" creado.`);
      }
      setCustomerModal(null);
      setEditing(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const openPayment = (customer: Customer) => {
    setDetailId(null);
    setPaymentFor(customer);
    setAmountInput('');
    setPaymentMethod('cash');
    setPaymentNote('');
  };

  const submitPayment = async () => {
    if (!paymentFor || saving) return;
    const amountCents = parseMoneyToCents(amountInput);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      toast.error('Escribe un monto de abono válido.');
      return;
    }
    setSaving(true);
    try {
      await addCreditPayment(user, {
        customerId: paymentFor.id,
        amountCents,
        method: paymentMethod,
        note: paymentNote,
      });
      toast.success(`Abono de ${formatMoney(amountCents)} registrado.`);
      setPaymentFor(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const confirmDeactivate = async () => {
    if (!deactivating) return;
    setSaving(true);
    try {
      await deactivateCustomer(user, deactivating.id);
      toast.success('Cliente desactivado.');
      setDeactivating(null);
      setCustomerModal(null);
      setDetailId(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const renderDebtCard = (row: CustomerDebt) => (
    <div className="debt-card" key={row.customer.id}>
      <Avatar name={row.customer.name} />
      <div className="debt-card__main">
        <div className="debt-card__name">{row.customer.name}</div>
        <div className="debt-card__meta">
          {row.customer.phone || 'Sin teléfono'} ·{' '}
          {row.lastActivityAt ? `última actividad ${relativeTime(row.lastActivityAt)}` : 'sin movimientos'}
        </div>
      </div>
      <div className="debt-card__amount">
        <strong>{formatMoney(row.balanceCents)}</strong>
        <span>
          Fiado {formatMoney(row.totalCreditCents)} · Abonado {formatMoney(row.totalPaidCents)}
        </span>
      </div>
      <div className="row" style={{ gap: 6, gridColumn: '1 / -1', justifyContent: 'flex-end' }}>
        {canManage ? (
          <Button variant="ghost" size="sm" onClick={() => openEdit(row.customer)}>
            <Pencil size={15} /> Editar
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => setDetailId(row.customer.id)}>
          <BookUser size={15} /> Ver cuenta
        </Button>
        {canManage && row.balanceCents > 0.001 ? (
          <Button size="sm" onClick={() => openPayment(row.customer)}>
            <HandCoins size={15} /> Abonar
          </Button>
        ) : null}
      </div>
    </div>
  );

  const paymentReceived = parseMoneyToCents(amountInput);
  const selectedBalance = paymentFor
    ? allDebts.find((row) => row.customer.id === paymentFor.id)?.balanceCents ?? 0
    : 0;
  const remainingAfter = Number.isFinite(paymentReceived)
    ? Math.max(0, selectedBalance - paymentReceived)
    : selectedBalance;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operación"
        title="Fiados y clientes"
        subtitle="Controla quién te debe, registra abonos y consulta el historial de cada cliente."
        actions={
          canManage ? (
            <Button onClick={openCreate}>
              <UserPlus size={18} /> Nuevo cliente
            </Button>
          ) : null
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Total por cobrar"
          value={formatMoney(totalDebtCents)}
          meta={`${debts.length} cliente(s) con deuda`}
          icon={<Wallet size={20} />}
          tone="danger"
        />
        <StatCard
          label="Total fiado"
          value={formatMoney(totalCreditCents)}
          meta="Histórico de ventas a crédito"
          icon={<ArrowUpRight size={20} />}
          tone="info"
          delay={60}
        />
        <StatCard
          label="Total abonado"
          value={formatMoney(totalPaidCents)}
          meta="Pagos recibidos"
          icon={<ArrowDownLeft size={20} />}
          tone="accent"
          delay={120}
        />
        <StatCard
          label="Clientes registrados"
          value={customers.length}
          meta="Incluye los que están al día"
          icon={<Users size={20} />}
          delay={180}
        />
      </div>

      {!cash ? (
        <div className="alert alert--warning" style={{ marginTop: 16 }}>
          <Wallet size={18} />
          <div className="alert__content">
            <div className="alert__title">La caja está cerrada</div>
            Para registrar abonos en efectivo necesitas abrir la caja. Transferencia y tarjeta
            funcionan igual.
          </div>
        </div>
      ) : null}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="toolbar">
          <Tabs
            items={[
              { id: 'debtors', label: 'Por cobrar', count: debts.length },
              { id: 'all', label: 'Todos los clientes', count: allDebts.length },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="toolbar__grow">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar por nombre o teléfono"
            />
          </div>
        </div>

        {tab === 'debtors' ? (
          filteredDebts.length === 0 ? (
            <EmptyState
              icon={<HandCoins size={26} />}
              title={debts.length === 0 ? 'Nadie te debe' : 'Sin resultados'}
              description={
                debts.length === 0
                  ? 'Cuando fíes una venta, el cliente aparecerá aquí.'
                  : 'Prueba con otro nombre o teléfono.'
              }
            />
          ) : (
            <div className="debt-list">{filteredDebts.map(renderDebtCard)}</div>
          )
        ) : filteredCustomers.length === 0 ? (
          <EmptyState
            icon={<Search size={26} />}
            title="No hay clientes que coincidan"
            description="Crea un cliente para poder fiarle."
            action={
              canManage ? (
                <Button size="sm" onClick={openCreate}>
                  <Plus size={16} /> Nuevo cliente
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="debt-list">{filteredCustomers.map(renderDebtCard)}</div>
        )}
      </div>

      <Modal
        open={customerModal !== null}
        onClose={() => !saving && setCustomerModal(null)}
        title={customerModal === 'edit' ? 'Editar cliente' : 'Nuevo cliente'}
        subtitle="Los datos ayudan a identificar rápido al cliente en el POS."
        footer={
          <>
            {customerModal === 'edit' && editing ? (
              <Button
                variant="danger"
                onClick={() => setDeactivating(editing)}
                disabled={saving}
              >
                Desactivar
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => setCustomerModal(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void saveCustomer()} loading={saving}>
              {customerModal === 'edit' ? 'Guardar cambios' : 'Crear cliente'}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <FormField label="Nombre completo" htmlFor="customer-name" full>
            <input
              id="customer-name"
              className="input"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              maxLength={100}
              placeholder="Ej. María Pérez"
              autoFocus
            />
          </FormField>
          <FormField label="Teléfono" htmlFor="customer-phone" hint="Opcional, pero útil para cobrar.">
            <input
              id="customer-phone"
              className="input"
              inputMode="tel"
              value={form.phone}
              onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
              maxLength={20}
              placeholder="Ej. 809-555-1234"
            />
          </FormField>
          <FormField label="Dirección" htmlFor="customer-address" optional>
            <input
              id="customer-address"
              className="input"
              value={form.address}
              onChange={(event) =>
                setForm((current) => ({ ...current, address: event.target.value }))
              }
              maxLength={200}
              placeholder="Ej. Calle Duarte #12"
            />
          </FormField>
          <FormField label="Notas" htmlFor="customer-notes" optional full>
            <textarea
              id="customer-notes"
              className="textarea"
              value={form.notes}
              onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
              maxLength={300}
              rows={2}
              placeholder="Ej. paga los viernes"
            />
          </FormField>
        </div>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={ledger ? ledger.customer.name : 'Cuenta del cliente'}
        subtitle={ledger?.customer.phone ? `Teléfono: ${ledger.customer.phone}` : undefined}
        size="wide"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDetailId(null)}>
              Cerrar
            </Button>
            {ledger && canManage && ledger.balanceCents > 0.001 ? (
              <Button onClick={() => openPayment(ledger.customer)}>
                <HandCoins size={17} /> Registrar abono
              </Button>
            ) : null}
          </>
        }
      >
        {ledger ? (
          <div className="stack">
            <div className="cash-stats">
              <div className="cash-stat">
                <div className="cash-stat__label">Balance pendiente</div>
                <div className="cash-stat__value" style={{ color: 'var(--danger)' }}>
                  {formatMoney(ledger.balanceCents)}
                </div>
              </div>
              <div className="cash-stat">
                <div className="cash-stat__label">Movimientos</div>
                <div className="cash-stat__value">{ledger.entries.length}</div>
              </div>
              <div className="cash-stat cash-stat--total">
                <div className="cash-stat__label">Estado</div>
                <div className="cash-stat__value">
                  {ledger.balanceCents > 0.001 ? 'Con deuda' : 'Al día'}
                </div>
              </div>
            </div>

            {ledger.customer.notes ? (
              <div className="alert alert--info">
                <BookUser size={17} />
                <div className="alert__content">{ledger.customer.notes}</div>
              </div>
            ) : null}

            {ledger.entries.length === 0 ? (
              <EmptyState
                icon={<CreditCard size={24} />}
                title="Sin movimientos"
                description="Este cliente todavía no tiene fiados ni abonos."
              />
            ) : (
              <div className="ledger">
                {ledger.entries.map((entry: LedgerEntry) => (
                  <div className="ledger__item" key={entry.id}>
                    <span
                      className={`ledger__icon ${entry.kind === 'payment' ? 'ledger__icon--payment' : ''}`}
                    >
                      {entry.kind === 'payment' ? (
                        <ArrowDownLeft size={16} />
                      ) : (
                        <ArrowUpRight size={16} />
                      )}
                    </span>
                    <div className="ledger__main">
                      <div className="ledger__title">{entry.description}</div>
                      <div className="ledger__meta">
                        {formatDateTime(entry.date)}
                        {entry.reference ? ` · ${entry.reference}` : ''}
                      </div>
                    </div>
                    <div className="ledger__amount">
                      <div style={{ color: entry.kind === 'payment' ? 'var(--success)' : undefined }}>
                        {entry.kind === 'payment' ? '-' : '+'}
                        {formatMoney(entry.kind === 'payment' ? entry.paymentCents : entry.chargeCents)}
                      </div>
                      <div className="ledger__balance">Balance {formatMoney(entry.balanceCents)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(paymentFor)}
        onClose={() => !saving && setPaymentFor(null)}
        title="Registrar abono"
        size="sm"
        subtitle={paymentFor ? `${paymentFor.name} · debe ${formatMoney(selectedBalance)}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaymentFor(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void submitPayment()} loading={saving}>
              <HandCoins size={17} /> Registrar abono
            </Button>
          </>
        }
      >
        <div className="stack">
          <FormField
            label="Monto del abono (RD$)"
            htmlFor="payment-amount"
            hint={`Quedarían ${formatMoney(remainingAfter)} pendientes.`}
          >
            <input
              id="payment-amount"
              className="input"
              inputMode="decimal"
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              placeholder="0.00"
              autoFocus
            />
          </FormField>
          <div className="row row--wrap">
            <button
              type="button"
              className="chip"
              onClick={() => setAmountInput(formatMoneyInput(selectedBalance))}
            >
              Pagar todo
            </button>
            {[50000, 100000, 200000].map((value) => (
              <button
                key={value}
                type="button"
                className="chip"
                onClick={() => setAmountInput(formatMoneyInput(value))}
                disabled={value > selectedBalance}
              >
                {formatMoney(value)}
              </button>
            ))}
          </div>
          <FormField label="Forma de pago" htmlFor="payment-method">
            <select
              id="payment-method"
              className="select"
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value as CreditPaymentMethod)}
            >
              <option value="cash">Efectivo (entra a la caja)</option>
              <option value="transfer">Transferencia</option>
              <option value="card">Tarjeta</option>
            </select>
          </FormField>
          <FormField label="Nota" htmlFor="payment-note" optional>
            <input
              id="payment-note"
              className="input"
              value={paymentNote}
              onChange={(event) => setPaymentNote(event.target.value)}
              maxLength={200}
              placeholder="Ej. abono semanal"
            />
          </FormField>
          {paymentMethod === 'cash' && !cash ? (
            <div className="alert alert--warning">
              <Wallet size={17} />
              <div className="alert__content">
                La caja está cerrada. Ábrela para registrar abonos en efectivo.
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivating)}
        title="Desactivar cliente"
        description={
          deactivating
            ? `"${deactivating.name}" dejará de aparecer en la lista. Solo se puede desactivar si no tiene deuda.`
            : ''
        }
        confirmLabel="Desactivar"
        loading={saving}
        onConfirm={() => void confirmDeactivate()}
        onClose={() => setDeactivating(null)}
      />
    </div>
  );
}
