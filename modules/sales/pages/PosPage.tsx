import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Banknote,
  Check,
  CreditCard,
  Landmark,
  Minus,
  PackageSearch,
  Plus,
  ScanBarcode,
  ShoppingCart,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { listCategories, listProducts } from '@modules/inventory/inventory.service';
import { listCustomers } from '@modules/credit/credit.service';
import { getOpenSummary } from '@modules/cash-closing/cash.service';
import { createSale } from '@modules/sales/sales.service';
import { can, maxDiscountPercent } from '@core/security/permissions';
import { toUserMessage } from '@core/errors';
import { newId } from '@core/utils/id';
import { calcSaleTotals, clampDiscount, roundQty, type CartLine } from '@shared/models/sale-math';
import { formatMoney, formatMoneyInput, formatQty, parseMoneyToCents } from '@core/utils/money';
import { useToast } from '@shared/components/ToastProvider';
import { Button } from '@shared/components/Button';
import { Modal } from '@shared/components/Modal';
import { FormField } from '@shared/components/FormField';
import { SearchInput } from '@shared/components/SearchInput';
import { EmptyState } from '@shared/components/EmptyState';
import { BarcodeScanner } from '@shared/components/BarcodeScanner';
import type { CreditPaymentMethod, PaymentMethod, Product, Sale } from '@shared/models/types';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  card: 'Tarjeta',
  credit: 'Fiado',
};

const METHOD_ICONS = {
  cash: Banknote,
  transfer: Landmark,
  card: CreditCard,
  credit: Users,
};

const QUICK_CASH = [
  { label: 'Exacto', value: 0 },
  { label: 'RD$100', value: 10000 },
  { label: 'RD$200', value: 20000 },
  { label: 'RD$500', value: 50000 },
  { label: 'RD$1,000', value: 100000 },
];

export function PosPage() {
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Todas');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountCents, setDiscountCents] = useState(0);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountInput, setDiscountInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashInput, setCashInput] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [initialPayment, setInitialPayment] = useState('');
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<CreditPaymentMethod>('cash');
  const [qtyModalLine, setQtyModalLine] = useState<CartLine | null>(null);
  const [customQtyInput, setCustomQtyInput] = useState('');
  const [note, setNote] = useState('');
  const [processing, setProcessing] = useState(false);
  const [saleClientId, setSaleClientId] = useState('');
  const [completed, setCompleted] = useState<Sale | null>(null);
  const [cartSheetOpen, setCartSheetOpen] = useState(false);

  const products = useLiveQuery(() => listProducts(false), [], [] as Product[]);
  const categories = useLiveQuery(() => listCategories(), [], [] as string[]);
  const customers = useLiveQuery(() => listCustomers(), [], []);
  const cashSummary = useLiveQuery(() => getOpenSummary(), [], null);

  const user = auth.user;
  const subtotalCents = cart.reduce(
    (sum, line) => sum + Math.round(line.unitPriceCents * line.qty),
    0,
  );
  const discountLimit = user ? maxDiscountPercent(user.role) : 0;
  const canDiscount = user ? can(user, 'sales.discount') : false;
  const maxDiscountForRole = Math.floor((subtotalCents * discountLimit) / 100);
  const safeDiscount = Math.min(clampDiscount(subtotalCents, discountCents), maxDiscountForRole);
  const totals = calcSaleTotals(cart, safeDiscount);
  const itemCount = cart.reduce((sum, line) => sum + line.qty, 0);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = category === 'Todas' || product.category === category;
      if (!matchesCategory) return false;
      if (!term) return true;
      return (
        product.name.toLowerCase().includes(term) ||
        product.barcode.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term)
      );
    });
  }, [products, search, category]);

  if (!user) return null;

  const isWholeUnit = (unit?: string): boolean => (unit ?? 'Unidad').trim().toLowerCase() === 'unidad';

  const addProduct = (product: Product) => {
    if (product.stock <= 0) {
      toast.warning(`"${product.name}" no tiene stock disponible.`);
      return;
    }
    const fractional = !isWholeUnit(product.unit);
    const defaultInc = fractional ? (product.stock < 1 ? product.stock : 1) : 1;
    const existing = cart.find((line) => line.productId === product.id);
    const targetQty = (existing?.qty ?? 0) + defaultInc;
    if (targetQty > product.stock) {
      if (fractional && existing && existing.qty < product.stock) {
        const remaining = roundQty(product.stock - existing.qty);
        if (remaining > 0) {
          setCart((current) =>
            current.map((line) =>
              line.productId === product.id ? { ...line, qty: roundQty(line.qty + remaining) } : line,
            ),
          );
          toast.info(`Se agregó el remanente de ${formatQty(remaining)} de "${product.name}".`);
          return;
        }
      }
      toast.warning(`Solo hay ${formatQty(product.stock)} de "${product.name}".`);
      return;
    }
    setCart((current) => {
      const found = current.find((line) => line.productId === product.id);
      if (found) {
        return current.map((line) =>
          line.productId === product.id ? { ...line, qty: roundQty(line.qty + defaultInc) } : line,
        );
      }
      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          barcode: product.barcode,
          unit: product.unit,
          qty: roundQty(defaultInc),
          unitPriceCents: product.priceCents,
          unitCostCents: product.costCents,
          stock: product.stock,
        },
      ];
    });
  };

  const openQtyModal = (line: CartLine) => {
    setQtyModalLine(line);
    setCustomQtyInput(String(line.qty));
  };

  const applyCustomQty = () => {
    if (!qtyModalLine) return;
    const parsed = Number(customQtyInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error('Ingresa una cantidad válida mayor que cero.');
      return;
    }
    const qty = roundQty(parsed);
    if (isWholeUnit(qtyModalLine.unit) && !Number.isInteger(qty)) {
      toast.error(`"${qtyModalLine.name}" se vende por unidad completa.`);
      return;
    }
    if (qty > qtyModalLine.stock) {
      toast.warning(`Solo hay ${formatQty(qtyModalLine.stock)} disponible.`);
      return;
    }
    setCart((current) =>
      current.map((line) =>
        line.productId === qtyModalLine.productId ? { ...line, qty } : line,
      ),
    );
    setQtyModalLine(null);
  };

  const changeQty = (productId: string, delta: number) => {
    setCart((current) =>
      current.flatMap((line) => {
        if (line.productId !== productId) return [line];
        const nextQty = roundQty(line.qty + delta);
        if (nextQty <= 0) return [];
        const maxSellable = isWholeUnit(line.unit) ? Math.floor(line.stock) : line.stock;
        if (maxSellable <= 0) return [];
        return [{ ...line, qty: Math.min(nextQty, maxSellable) }];
      }),
    );
  };

  const removeLine = (productId: string) => {
    setCart((current) => current.filter((line) => line.productId !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setDiscountCents(0);
    setCartSheetOpen(false);
  };

  const handleSearchSubmit = () => {
    const term = search.trim().toLowerCase();
    if (!term) return;
    const exact = products.find(
      (product) =>
        product.barcode.toLowerCase() === term || product.sku.toLowerCase() === term,
    );
    if (exact) {
      addProduct(exact);
      setSearch('');
      return;
    }
    if (filteredProducts.length === 1) {
      addProduct(filteredProducts[0]);
      setSearch('');
      return;
    }
    if (filteredProducts.length === 0) {
      toast.warning('No se encontró ningún producto con ese código o nombre.');
    }
  };

  const handleDetected = (code: string) => {
    const term = code.trim().toLowerCase();
    const product = products.find(
      (item) =>
        item.barcode.toLowerCase() === term || item.sku.toLowerCase() === term,
    );
    if (!product) {
      toast.error(`No existe un producto con el código ${code}.`);
      return;
    }
    addProduct(product);
  };

  const openPayment = () => {
    if (cart.length === 0) return;
    if (!cashSummary) {
      toast.warning('Abre la caja antes de cobrar.');
      return;
    }
    setPaymentMethod('cash');
    setCashInput(formatMoneyInput(totals.totalCents));
    setInitialPayment('');
    setInitialPaymentMethod('cash');
    setCustomerId('');
    setNote('');
    setSaleClientId(newId('sale'));
    setCartSheetOpen(false);
    setPaymentOpen(true);
  };

  const openDiscount = () => {
    setDiscountInput(
      subtotalCents > 0 ? ((safeDiscount / subtotalCents) * 100).toFixed(2) : '0',
    );
    setDiscountOpen(true);
  };

  const applyDiscount = () => {
    const percent = Number(discountInput.replace(',', '.'));
    if (!Number.isFinite(percent) || percent < 0) {
      toast.error('Escribe un porcentaje válido.');
      return;
    }
    if (percent > discountLimit) {
      toast.error(`Tu rol permite un descuento máximo de ${discountLimit}%.`);
      return;
    }
    setDiscountCents(Math.round((subtotalCents * percent) / 100));
    setDiscountOpen(false);
  };

  const receivedCents = parseMoneyToCents(cashInput);
  const changeCents = Number.isFinite(receivedCents) ? receivedCents - totals.totalCents : -totals.totalCents;
  const parsedInitial = parseMoneyToCents(initialPayment);
  const safeInitial = Number.isFinite(parsedInitial) ? Math.max(0, parsedInitial) : 0;
  const creditBalance =
    paymentMethod === 'credit' ? Math.max(0, totals.totalCents - safeInitial) : 0;

  const submitSale = async () => {
    if (processing) return;
    if (!cashSummary) {
      toast.error('Abre la caja antes de registrar la venta.');
      return;
    }
    if (cart.length === 0) return;
    if (paymentMethod === 'credit' && !customerId) {
      toast.error('Selecciona el cliente al que le fías.');
      return;
    }

    let amountPaidCents = totals.totalCents;
    if (paymentMethod === 'cash') {
      amountPaidCents = parseMoneyToCents(cashInput);
      if (!Number.isFinite(amountPaidCents) || amountPaidCents < totals.totalCents) {
        toast.error('El efectivo recibido no alcanza para cubrir la venta.');
        return;
      }
    }
    if (paymentMethod === 'credit') {
      amountPaidCents = initialPayment.trim() ? parseMoneyToCents(initialPayment) : 0;
      if (
        !Number.isFinite(amountPaidCents) ||
        amountPaidCents < 0 ||
        amountPaidCents > totals.totalCents
      ) {
        toast.error('El abono inicial no puede superar el total de la venta.');
        return;
      }
    }

    setProcessing(true);
    try {
      const sale = await createSale(user, {
        clientId: saleClientId || undefined,
        items: cart.map((line) => ({ productId: line.productId, qty: line.qty })),
        discountCents: safeDiscount,
        paymentMethod,
        amountPaidCents,
        initialPaymentMethod:
          paymentMethod === 'credit' && amountPaidCents > 0 ? initialPaymentMethod : undefined,
        customerId: paymentMethod === 'credit' ? customerId : undefined,
        note,
      });
      setCompleted(sale);
      setPaymentOpen(false);
      setSaleClientId('');
      setCart([]);
      setDiscountCents(0);
      setSearch('');
      toast.success(`Venta ${sale.number} registrada.`);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setProcessing(false);
    }
  };

  const cartLines = (
    <div className="cart-list">
      {cart.length === 0 ? (
        <div className="cart-empty">
          <span className="cart-empty__icon">
            <ShoppingCart size={22} />
          </span>
          <span>Toca un producto para agregarlo.</span>
          <span className="muted-soft">También puedes escanear el código de barras.</span>
        </div>
      ) : (
        cart.map((line) => (
          <div className="cart-line" key={line.productId}>
            <div>
              <div className="cart-line__name">{line.name}</div>
              <div className="cart-line__meta">
                {formatMoney(line.unitPriceCents)} · {formatQty(line.qty)} x
              </div>
            </div>
            <div className="cart-line__right">
              <span className="cart-line__total">
                {formatMoney(Math.round(line.unitPriceCents * line.qty))}
              </span>
              <div className="row" style={{ gap: 4 }}>
                <div className="qty-control">
                  <button
                    type="button"
                    className="qty-control__btn"
                    onClick={() => changeQty(line.productId, -1)}
                    aria-label={`Quitar uno de ${line.name}`}
                  >
                    <Minus size={13} />
                  </button>
                  <button
                    type="button"
                    className="qty-control__value"
                    onClick={() => openQtyModal(line)}
                    title="Toca para ingresar cantidad exacta"
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      font: 'inherit',
                      color: 'inherit',
                      padding: '0 4px',
                    }}
                  >
                    {formatQty(line.qty)}
                  </button>
                  <button
                    type="button"
                    className="qty-control__btn"
                    onClick={() => changeQty(line.productId, 1)}
                    aria-label={`Agregar uno de ${line.name}`}
                  >
                    <Plus size={13} />
                  </button>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 26, height: 26 }}
                  onClick={() => removeLine(line.productId)}
                  aria-label={`Eliminar ${line.name}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );

  const cartSummary = (
    <div className="cart-summary">
      <div className="cart-summary__row">
        <span>Subtotal</span>
        <span className="tnum">{formatMoney(totals.subtotalCents)}</span>
      </div>
      <div className="cart-summary__row cart-summary__row--discount">
        <span>
          Descuento{' '}
          {canDiscount ? (
            <button type="button" className="cart-discount-btn" onClick={openDiscount}>
              {safeDiscount > 0 ? 'editar' : 'agregar'}
            </button>
          ) : null}
        </span>
        <span className="tnum">
          {safeDiscount > 0 ? `- ${formatMoney(safeDiscount)}` : '—'}
        </span>
      </div>
      <div className="cart-summary__row cart-summary__row--total">
        <span>Total</span>
        <span>{formatMoney(totals.totalCents)}</span>
      </div>
    </div>
  );

  return (
    <div className="page pos-page">
      <header className="pos-header">
        <div>
          <div className="page-head__eyebrow">Punto de venta</div>
          <h1>Nueva venta</h1>
          <p className="pos-header__sub">
            {cashSummary
              ? `Caja abierta · ${cashSummary.session.code}`
              : 'Abre la caja antes de cobrar.'}
          </p>
        </div>
        <div className="row">
          <Link to="/historial" className="btn btn--ghost">
            Historial
          </Link>
          <Link to="/caja" className="btn btn--secondary">
            <Wallet size={17} /> Caja
          </Link>
        </div>
      </header>

      {!cashSummary ? (
        <div className="alert alert--warning" style={{ marginBottom: 14 }}>
          <Wallet size={18} />
          <div className="alert__content">
            <div className="alert__title">No hay una caja abierta</div>
            Las ventas necesitan una sesión de caja para cuadrar el efectivo.
          </div>
          <Link to="/caja" className="btn btn--soft btn--sm">
            Abrir caja
          </Link>
        </div>
      ) : null}

      <div className="pos-layout">
        <section className="pos-catalog">
          <div className="pos-search-row">
            <SearchInput
              value={search}
              onChange={setSearch}
              onSubmit={handleSearchSubmit}
              placeholder="Buscar por nombre, código o SKU"
              ariaLabel="Buscar producto"
            />
            <Button variant="secondary" onClick={() => setScannerOpen(true)} aria-label="Escanear código">
              <ScanBarcode size={19} />
              <span className="nowrap">Escanear</span>
            </Button>
          </div>

          <div className="pos-categories">
            {['Todas', ...categories].map((item) => (
              <button
                key={item}
                type="button"
                className={`chip ${category === item ? 'chip--active' : ''}`}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<PackageSearch size={26} />}
                title="No hay productos que coincidan"
                description="Cambia la búsqueda o agrega productos al inventario."
                action={
                  <Link to="/inventario">
                    <Button variant="secondary" size="sm">
                      Ir al inventario
                    </Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="product-grid">
              {filteredProducts.map((product) => (
                <button
                  type="button"
                  key={product.id}
                  className="product-tile"
                  onClick={() => addProduct(product)}
                  disabled={product.stock <= 0}
                >
                  <span className="product-tile__category">{product.category}</span>
                  <span className="product-tile__name">{product.name}</span>
                  <span className="product-tile__add">
                    <Plus size={15} />
                  </span>
                  <span className="product-tile__bottom">
                    <span className="product-tile__price">{formatMoney(product.priceCents)}</span>
                    <span className="product-tile__stock">
                      {product.stock > 0 ? `${formatQty(product.stock)} disp.` : 'Agotado'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="cart-panel pos-cart-desktop">
          <div className="cart-panel__head">
            <div className="cart-panel__title">
              <ShoppingCart size={18} /> Carrito
              <span className="cart-panel__count">{formatQty(itemCount)}</span>
            </div>
            {cart.length > 0 ? (
              <button type="button" className="btn btn--link" onClick={clearCart}>
                Vaciar
              </button>
            ) : null}
          </div>

          {cartLines}
          {cartSummary}

          <Button size="lg" block onClick={openPayment} disabled={cart.length === 0 || !cashSummary}>
            <Banknote size={19} /> Cobrar {formatMoney(totals.totalCents)}
          </Button>
          <span className="hint text-center">
            Atajo: escanea con el lector o la cámara y presiona Enter.
          </span>
        </aside>
      </div>

      {cart.length > 0 ? (
        <div className="mobile-cart-bar">
          <div className="mobile-cart-bar__info">
            <div className="mobile-cart-bar__count">{formatQty(itemCount)} producto(s)</div>
            <div className="mobile-cart-bar__total">{formatMoney(totals.totalCents)}</div>
          </div>
          <Button size="sm" onClick={() => setCartSheetOpen(true)}>
            Ver carrito <ShoppingCart size={15} />
          </Button>
        </div>
      ) : null}

      <Modal
        open={cartSheetOpen}
        onClose={() => setCartSheetOpen(false)}
        title="Tu carrito"
        subtitle={`${formatQty(itemCount)} producto(s)`}
        footer={
          <>
            <Button variant="ghost" onClick={clearCart} disabled={cart.length === 0}>
              Vaciar
            </Button>
            <Button onClick={openPayment} disabled={cart.length === 0 || !cashSummary}>
              Cobrar {formatMoney(totals.totalCents)}
            </Button>
          </>
        }
      >
        {cartLines}
        {cartSummary}
      </Modal>

      <Modal
        open={discountOpen}
        onClose={() => setDiscountOpen(false)}
        title="Aplicar descuento"
        size="sm"
        subtitle={`Tu rol permite hasta ${discountLimit}% de descuento.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDiscountOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={applyDiscount}>Aplicar</Button>
          </>
        }
      >
        <div className="stack">
          <FormField
            label="Descuento en porcentaje"
            htmlFor="discount-percent"
            hint={`Subtotal: ${formatMoney(totals.subtotalCents)} · Máximo ${discountLimit}%`}
          >
            <input
              id="discount-percent"
              className="input"
              type="number"
              min={0}
              max={discountLimit}
              step="0.01"
              value={discountInput}
              onChange={(event) => setDiscountInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyDiscount();
                }
              }}
              autoFocus
            />
          </FormField>
          <div className="row row--wrap">
            {[0, 5, 10, 20, 30].filter((value) => value <= discountLimit).map((value) => (
              <button
                key={value}
                type="button"
                className="chip"
                onClick={() => setDiscountInput(String(value))}
              >
                {value}%
              </button>
            ))}
          </div>
          {safeDiscount > 0 ? (
            <Button
              variant="ghost"
              onClick={() => {
                setDiscountCents(0);
                setDiscountOpen(false);
              }}
            >
              Quitar descuento
            </Button>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(qtyModalLine)}
        onClose={() => setQtyModalLine(null)}
        title="Cambiar cantidad"
        subtitle={
          qtyModalLine ? `${qtyModalLine.name} · Disp: ${formatQty(qtyModalLine.stock)}` : ''
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setQtyModalLine(null)}>
              Cancelar
            </Button>
            <Button onClick={applyCustomQty}>Guardar</Button>
          </>
        }
      >
        <div className="stack">
          <FormField
            label="Cantidad a vender"
            htmlFor="custom-qty-input"
            hint={`Stock máximo: ${qtyModalLine ? formatQty(qtyModalLine.stock) : 0}`}
          >
            <input
              id="custom-qty-input"
              className="input"
              type="number"
              step={qtyModalLine && isWholeUnit(qtyModalLine.unit) ? '1' : '0.001'}
              min={qtyModalLine && isWholeUnit(qtyModalLine.unit) ? '1' : '0.001'}
              max={qtyModalLine?.stock}
              value={customQtyInput}
              onChange={(e) => setCustomQtyInput(e.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyCustomQty();
                }
              }}
              autoFocus
            />
          </FormField>
          <div className="row row--wrap" style={{ gap: 6 }}>
            {(qtyModalLine && isWholeUnit(qtyModalLine.unit)
              ? [1, 2, 3, 5, 10]
              : [0.25, 0.5, 0.75, 1, 2, 5]
            ).map((presetVal) => (
              <button
                key={presetVal}
                type="button"
                className="chip"
                onClick={() => setCustomQtyInput(String(presetVal))}
                disabled={Boolean(qtyModalLine && presetVal > qtyModalLine.stock)}
              >
                {presetVal}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={paymentOpen}
        onClose={() => !processing && setPaymentOpen(false)}
        title="Cobrar venta"
        subtitle={`${formatQty(itemCount)} producto(s) · ${METHOD_LABELS[paymentMethod]}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaymentOpen(false)} disabled={processing}>
              Cancelar
            </Button>
            <Button onClick={() => void submitSale()} loading={processing} size="lg">
              <Check size={19} /> Cobrar {formatMoney(totals.totalCents)}
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="payment-total">
            <span className="payment-total__label">Total a cobrar</span>
            <span className="payment-total__value">{formatMoney(totals.totalCents)}</span>
          </div>

          <div className="payment-methods">
            {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((method) => {
              const Icon = METHOD_ICONS[method];
              return (
                <button
                  key={method}
                  type="button"
                  className={`payment-method ${paymentMethod === method ? 'payment-method--active' : ''}`}
                  onClick={() => setPaymentMethod(method)}
                >
                  <span className="payment-method__icon">
                    <Icon size={17} />
                  </span>
                  {METHOD_LABELS[method]}
                </button>
              );
            })}
          </div>

          {paymentMethod === 'cash' ? (
            <>
              <FormField label="Efectivo recibido" htmlFor="cash-received">
                <input
                  id="cash-received"
                  className="input"
                  inputMode="decimal"
                  value={cashInput}
                  onChange={(event) => setCashInput(event.target.value)}
                  autoFocus
                />
              </FormField>
              <div className="quick-cash">
                {QUICK_CASH.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="quick-cash__btn"
                    onClick={() =>
                      setCashInput(
                        formatMoneyInput(item.value === 0 ? totals.totalCents : item.value),
                      )
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className={`change-row ${changeCents < 0 ? 'change-row--due' : ''}`}>
                <span>{changeCents < 0 ? 'Falta' : 'Devuelta'}</span>
                <span className="tnum">{formatMoney(Math.abs(changeCents))}</span>
              </div>
            </>
          ) : null}

          {paymentMethod === 'credit' ? (
            <>
              <FormField label="Cliente" htmlFor="credit-customer">
                <select
                  id="credit-customer"
                  className="select"
                  value={customerId}
                  onChange={(event) => setCustomerId(event.target.value)}
                >
                  <option value="">Selecciona un cliente</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                      {customer.phone ? ` · ${customer.phone}` : ''}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField
                label="Abono inicial"
                htmlFor="credit-initial"
                optional
                hint="Si no abona nada ahora, todo el total queda fiado."
              >
                <input
                  id="credit-initial"
                  className="input"
                  inputMode="decimal"
                  value={initialPayment}
                  onChange={(event) => setInitialPayment(event.target.value)}
                  placeholder="0.00"
                />
              </FormField>
              {parseMoneyToCents(initialPayment) > 0 ? (
                <FormField label="Forma del abono inicial" htmlFor="credit-initial-method">
                  <select
                    id="credit-initial-method"
                    className="select"
                    value={initialPaymentMethod}
                    onChange={(event) =>
                      setInitialPaymentMethod(event.target.value as CreditPaymentMethod)
                    }
                  >
                    <option value="cash">Efectivo (entra a caja)</option>
                    <option value="transfer">Transferencia</option>
                    <option value="card">Tarjeta</option>
                  </select>
                </FormField>
              ) : null}
              <div className="alert alert--info">
                <Users size={17} />
                <div className="alert__content">
                  <div className="alert__title">Queda fiado: {formatMoney(creditBalance)}</div>
                  Puedes cobrarle después desde Fiados.
                </div>
              </div>
            </>
          ) : null}

          {paymentMethod === 'transfer' || paymentMethod === 'card' ? (
            <div className="alert alert--info">
              <Landmark size={17} />
              <div className="alert__content">
                Se registra el cobro exacto por {formatMoney(totals.totalCents)}. No entra efectivo
                a la caja.
              </div>
            </div>
          ) : null}

          <FormField label="Nota" htmlFor="sale-note" optional>
            <input
              id="sale-note"
              className="input"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              placeholder="Ej. cliente frecuente"
            />
          </FormField>
        </div>
      </Modal>

      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleDetected}
      />

      {completed ? (
        <div className="success-overlay" role="dialog" aria-modal="true">
          <div className="success-card">
            <div className="success-check">
              <Check />
            </div>
            <h2>Venta registrada</h2>
            <p className="success-card__meta">
              {completed.number} · {METHOD_LABELS[completed.paymentMethod]}
            </p>
            <div className="success-card__total">{formatMoney(completed.totalCents)}</div>
            {completed.paymentMethod === 'cash' && completed.changeCents > 0 ? (
              <div className="success-card__change">
                Devuelta: {formatMoney(completed.changeCents)}
              </div>
            ) : null}
            {completed.paymentMethod === 'credit' ? (
              <div className="success-card__change">
                Queda fiado: {formatMoney(completed.totalCents - completed.amountPaidCents)}
              </div>
            ) : null}
            <div className="success-card__actions">
              <Button variant="secondary" onClick={() => setCompleted(null)}>
                Nueva venta
              </Button>
              <Button onClick={() => navigate('/historial')}>
                Ver historial <ShoppingCart size={16} />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
