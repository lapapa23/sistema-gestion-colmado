import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownUp,
  Boxes,
  ClipboardList,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Warehouse,
} from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import {
  adjustStock,
  createProduct,
  deactivateProduct,
  deleteProduct,
  getInventorySummary,
  listCategories,
  listProducts,
  listStockMovements,
  updateProduct,
  type ProductInput,
} from '@modules/inventory/inventory.service';
import { can } from '@core/security/permissions';
import { toUserMessage } from '@core/errors';
import { formatMoney, formatQty, formatMoneyInput, parseMoneyToCents } from '@core/utils/money';
import { formatDateTime } from '@core/utils/date';
import { PageHeader } from '@shared/components/PageHeader';
import { StatCard } from '@shared/components/StatCard';
import { SearchInput } from '@shared/components/SearchInput';
import { Button } from '@shared/components/Button';
import { Badge } from '@shared/components/Badge';
import { Modal } from '@shared/components/Modal';
import { FormField } from '@shared/components/FormField';
import { EmptyState } from '@shared/components/EmptyState';
import { ConfirmDialog } from '@shared/components/ConfirmDialog';
import { Tabs } from '@shared/components/Tabs';
import { useToast } from '@shared/components/ToastProvider';
import type {
  Product,
  StockMovement,
  StockMovementType,
} from '@shared/models/types';

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  initial: 'Stock inicial',
  sale: 'Venta',
  purchase: 'Entrada',
  adjustment_in: 'Ajuste hacia arriba',
  adjustment_out: 'Ajuste hacia abajo',
};

const emptyForm: ProductInput = {
  name: '',
  barcode: '',
  sku: '',
  category: 'General',
  unit: 'Unidad',
  costCents: 0,
  priceCents: 0,
  minStock: 0,
  stock: 0,
  active: true,
};

function toForm(product: Product): ProductInput {
  return {
    name: product.name,
    barcode: product.barcode,
    sku: product.sku,
    category: product.category,
    unit: product.unit,
    costCents: product.costCents,
    priceCents: product.priceCents,
    minStock: product.minStock,
    stock: product.stock,
    active: product.active,
  };
}

function stockTone(product: Product): 'success' | 'warning' | 'danger' {
  if (product.stock <= 0) return 'danger';
  if (product.stock <= product.minStock) return 'warning';
  return 'success';
}

export function InventoryPage() {
  const auth = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('products');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Todas');
  const [onlyLow, setOnlyLow] = useState(false);
  const [productModal, setProductModal] = useState<'create' | 'edit' | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [adjusting, setAdjusting] = useState<Product | null>(null);
  const [deactivating, setDeactivating] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<ProductInput>(emptyForm);
  const [costInput, setCostInput] = useState('0.00');
  const [priceInput, setPriceInput] = useState('0.00');
  const [adjustMode, setAdjustMode] = useState<'in' | 'out' | 'set'>('in');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');

  const products = useLiveQuery(() => listProducts(true), [], [] as Product[]);
  const categories = useLiveQuery(() => listCategories(), [], [] as string[]);
  const summary = useLiveQuery(() => getInventorySummary(), [], null);
  const movements = useLiveQuery(() => listStockMovements(150), [], [] as StockMovement[]);

  const user = auth.user;
  const canManage = user ? can(user, 'inventory.manage') : false;
  const formWholeUnit = form.unit.trim().toLowerCase() === 'unidad';
  const adjustWholeUnit = adjusting?.unit.trim().toLowerCase() === 'unidad';

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      if (category !== 'Todas' && product.category !== category) return false;
      if (onlyLow && product.stock > product.minStock) return false;
      if (!term) return true;
      return (
        product.name.toLowerCase().includes(term) ||
        product.barcode.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term)
      );
    });
  }, [products, search, category, onlyLow]);

  if (!user) return null;

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setCostInput('0.00');
    setPriceInput('0.00');
    setProductModal('create');
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    setForm(toForm(product));
    setCostInput(formatMoneyInput(product.costCents));
    setPriceInput(formatMoneyInput(product.priceCents));
    setProductModal('edit');
  };

  const openAdjust = (product: Product) => {
    setAdjusting(product);
    setAdjustMode('in');
    setAdjustQty('1');
    setAdjustReason('');
  };

  const patchForm = (patch: Partial<ProductInput>) => {
    setForm((current) => ({ ...current, ...patch }));
  };

  const saveProduct = async () => {
    const priceCents = parseMoneyToCents(priceInput);
    const costCents = parseMoneyToCents(costInput);
    if (!Number.isFinite(priceCents)) {
      toast.error('El precio de venta no es válido.');
      return;
    }
    if (!Number.isFinite(costCents)) {
      toast.error('El costo no es válido.');
      return;
    }
    if (priceCents > 0 && costCents > priceCents) {
      toast.warning('El costo es mayor que el precio de venta. Revisa el margen.');
    }

    setSaving(true);
    try {
      const payload: ProductInput = {
        ...form,
        priceCents,
        costCents,
      };
      if (productModal === 'edit' && editing) {
        await updateProduct(user, editing.id, payload);
        toast.success('Producto actualizado.');
      } else {
        await createProduct(user, payload);
        toast.success('Producto agregado al inventario.');
      }
      setProductModal(null);
      setEditing(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const applyAdjustment = async () => {
    if (!adjusting) return;
    const qty = Number(adjustQty.replace(',', '.'));
    if (!Number.isFinite(qty) || qty < 0) {
      toast.error('Escribe una cantidad válida.');
      return;
    }
    setSaving(true);
    try {
      await adjustStock(user, {
        productId: adjusting.id,
        mode: adjustMode,
        qty,
        reason: adjustReason,
      });
      toast.success(`Stock de "${adjusting.name}" actualizado.`);
      setAdjusting(null);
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
      await deactivateProduct(user, deactivating.id);
      toast.success(`"${deactivating.name}" quedó inactivo.`);
      setDeactivating(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await deleteProduct(user, deleting.id);
      toast.success(`Producto "${deleting.name}" eliminado del catálogo.`);
      setDeleting(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Operación"
        title="Inventario"
        subtitle="Controla tus productos, existencias y movimientos. Todo funciona sin internet."
        actions={
          canManage ? (
            <Button onClick={openCreate}>
              <Plus size={18} /> Nuevo producto
            </Button>
          ) : null
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Productos activos"
          value={summary?.activeProducts ?? 0}
          meta={`${summary?.totalProducts ?? 0} en total`}
          icon={<Boxes size={20} />}
        />
        <StatCard
          label="Valor del inventario"
          value={formatMoney(summary?.inventoryValueCents ?? 0)}
          meta="Calculado al costo"
          icon={<Warehouse size={20} />}
          tone="info"
          delay={60}
        />
        <StatCard
          label="Valor a la venta"
          value={formatMoney(summary?.retailValueCents ?? 0)}
          meta="Si vendes todo el stock"
          icon={<TrendingUp size={20} />}
          tone="accent"
          delay={120}
        />
        <StatCard
          label="Stock bajo"
          value={summary?.lowStock.length ?? 0}
          meta="Productos por reponer"
          icon={<TrendingDown size={20} />}
          tone="danger"
          delay={180}
        />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="toolbar">
          <Tabs
            items={[
              { id: 'products', label: 'Productos', count: products.length },
              { id: 'movements', label: 'Movimientos', count: movements.length },
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === 'products' ? (
            <>
              <div className="toolbar__grow">
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder="Buscar por nombre, código o SKU"
                />
              </div>
              <select
                className="select"
                style={{ width: 170 }}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label="Filtrar por categoría"
              >
                <option value="Todas">Todas las categorías</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <Button
                variant={onlyLow ? 'soft' : 'secondary'}
                size="sm"
                onClick={() => setOnlyLow((current) => !current)}
              >
                <TrendingDown size={16} /> Solo stock bajo
              </Button>
            </>
          ) : null}
        </div>

        {tab === 'products' ? (
          filtered.length === 0 ? (
            <EmptyState
              icon={<Search size={26} />}
              title={products.length === 0 ? 'Tu inventario está vacío' : 'No hay productos que coincidan'}
              description={
                products.length === 0
                  ? 'Agrega tu primer producto para empezar a vender.'
                  : 'Cambia la búsqueda o los filtros.'
              }
              action={
                canManage ? (
                  <Button size="sm" onClick={openCreate}>
                    <PackagePlus size={16} /> Nuevo producto
                  </Button>
                ) : null
              }
            />
          ) : (
            <>
              <div className="table-wrap table-desktop">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Categoría</th>
                      <th className="text-right">Costo</th>
                      <th className="text-right">Precio</th>
                      <th>Stock</th>
                      <th>Estado</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((product) => (
                      <tr key={product.id}>
                        <td>
                          <div className="product-name">
                            <strong>{product.name}</strong>
                            <span>
                              {product.sku}
                              {product.barcode ? ` · ${product.barcode}` : ''}
                            </span>
                          </div>
                        </td>
                        <td>{product.category}</td>
                        <td className="text-right tnum">{formatMoney(product.costCents)}</td>
                        <td className="text-right tnum">{formatMoney(product.priceCents)}</td>
                        <td>
                          <span
                            className={`stock-pill ${
                              product.stock <= 0
                                ? 'stock-pill--out'
                                : product.stock <= product.minStock
                                  ? 'stock-pill--low'
                                  : ''
                            }`}
                          >
                            {formatQty(product.stock)} {product.unit.toLowerCase()}
                          </span>
                        </td>
                        <td>
                          <Badge tone={product.active ? 'success' : 'neutral'}>
                            {product.active ? 'Activo' : 'Inactivo'}
                          </Badge>
                        </td>
                        <td>
                          <div className="table-actions">
                            {canManage ? (
                              <>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Ajustar stock"
                                  aria-label={`Ajustar stock de ${product.name}`}
                                  onClick={() => openAdjust(product)}
                                >
                                  <ArrowDownUp size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Editar"
                                  aria-label={`Editar ${product.name}`}
                                  onClick={() => openEdit(product)}
                                >
                                  <Pencil size={15} />
                                </button>
                                {product.active ? (
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Desactivar"
                                    aria-label={`Desactivar ${product.name}`}
                                    onClick={() => setDeactivating(product)}
                                  >
                                    <Power size={15} />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="icon-btn icon-btn--danger"
                                  title="Eliminar producto"
                                  aria-label={`Eliminar ${product.name}`}
                                  onClick={() => setDeleting(product)}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards">
                {filtered.map((product) => (
                  <div className="mobile-card" key={product.id}>
                    <div className="mobile-card__head">
                      <div className="product-name">
                        <strong>{product.name}</strong>
                        <span>{product.category}</span>
                      </div>
                      <Badge tone={stockTone(product)}>
                        {formatQty(product.stock)} {product.unit.toLowerCase()}
                      </Badge>
                    </div>
                    <div className="row row--between" style={{ marginTop: 10 }}>
                      <span className="muted-soft">
                        Costo {formatMoney(product.costCents)} · Venta {formatMoney(product.priceCents)}
                      </span>
                      {canManage ? (
                        <div className="row" style={{ gap: 4 }}>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Ajustar ${product.name}`}
                            onClick={() => openAdjust(product)}
                          >
                            <ArrowDownUp size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Editar ${product.name}`}
                            onClick={() => openEdit(product)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--danger"
                            aria-label={`Eliminar ${product.name}`}
                            onClick={() => setDeleting(product)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )
        ) : movements.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={26} />}
            title="Sin movimientos"
            description="Las entradas, ventas y ajustes aparecerán aquí."
          />
        ) : (
          <div className="ledger">
            {movements.map((movement) => (
              <div className="ledger__item" key={movement.id}>
                <span
                  className={`ledger__icon ${movement.qty >= 0 ? 'ledger__icon--payment' : ''}`}
                >
                  {movement.qty >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                </span>
                <div className="ledger__main">
                  <div className="ledger__title">{movement.productName}</div>
                  <div className="ledger__meta">
                    {MOVEMENT_LABELS[movement.type]} · {movement.userName} ·{' '}
                    {formatDateTime(movement.createdAt)}
                    {movement.reason ? ` · ${movement.reason}` : ''}
                  </div>
                </div>
                <div className="ledger__amount">
                  <div>{movement.qty > 0 ? `+${formatQty(movement.qty)}` : formatQty(movement.qty)}</div>
                  <div className="ledger__balance">Quedan {formatQty(movement.stockAfter)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={productModal !== null}
        onClose={() => !saving && setProductModal(null)}
        title={productModal === 'edit' ? 'Editar producto' : 'Nuevo producto'}
        subtitle="Los precios y costos se guardan en pesos dominicanos."
        size="wide"
        footer={
          <>
            <Button variant="ghost" onClick={() => setProductModal(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void saveProduct()} loading={saving}>
              <Package size={17} /> {productModal === 'edit' ? 'Guardar cambios' : 'Agregar producto'}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <FormField label="Nombre del producto" htmlFor="product-name" full>
            <input
              id="product-name"
              className="input"
              value={form.name}
              onChange={(event) => patchForm({ name: event.target.value })}
              maxLength={100}
              placeholder="Ej. Arroz Selecto 5 lb"
              autoFocus
            />
          </FormField>
          <FormField label="Código de barras" htmlFor="product-barcode" optional>
            <input
              id="product-barcode"
              className="input"
              value={form.barcode}
              onChange={(event) => patchForm({ barcode: event.target.value })}
              maxLength={64}
              placeholder="Ej. 7460001234567"
            />
          </FormField>
          <FormField label="SKU" htmlFor="product-sku" optional>
            <input
              id="product-sku"
              className="input"
              value={form.sku}
              onChange={(event) => patchForm({ sku: event.target.value })}
              maxLength={40}
              placeholder="Se genera solo si lo dejas vacío"
            />
          </FormField>
          <FormField label="Categoría" htmlFor="product-category">
            <input
              id="product-category"
              className="input"
              value={form.category}
              onChange={(event) => patchForm({ category: event.target.value })}
              maxLength={50}
              list="inventory-categories"
            />
            <datalist id="inventory-categories">
              {categories.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </FormField>
          <FormField label="Unidad" htmlFor="product-unit">
            <select
              id="product-unit"
              className="select"
              value={form.unit}
              onChange={(event) => patchForm({ unit: event.target.value })}
            >
              <option value="Unidad">Unidad</option>
              <option value="Libra">Libra</option>
              <option value="Kilogramo">Kilogramo</option>
              <option value="Litro">Litro</option>
              <option value="Caja">Caja</option>
              <option value="Paquete">Paquete</option>
            </select>
          </FormField>
          <FormField label="Costo (RD$)" htmlFor="product-cost">
            <input
              id="product-cost"
              className="input"
              inputMode="decimal"
              value={costInput}
              onChange={(event) => setCostInput(event.target.value)}
              placeholder="0.00"
            />
          </FormField>
          <FormField label="Precio de venta (RD$)" htmlFor="product-price">
            <input
              id="product-price"
              className="input"
              inputMode="decimal"
              value={priceInput}
              onChange={(event) => setPriceInput(event.target.value)}
              placeholder="0.00"
            />
          </FormField>
          <FormField
            label={productModal === 'edit' ? 'Stock actual' : 'Stock inicial'}
            htmlFor="product-stock"
            hint={
              productModal === 'edit'
                ? 'Para cambiar el stock usa el botón de ajuste.'
                : 'Cantidad disponible al momento de crearlo.'
            }
          >
            <input
              id="product-stock"
              className="input"
              type="number"
              inputMode={formWholeUnit ? 'numeric' : 'decimal'}
              min={0}
              step={formWholeUnit ? '1' : '0.001'}
              value={Number.isFinite(form.stock) ? form.stock : 0}
              onChange={(event) => {
                const val = Number(event.target.value);
                patchForm({ stock: Number.isFinite(val) && val >= 0 ? val : 0 });
              }}
              disabled={productModal === 'edit'}
            />
          </FormField>
          <FormField label="Mínimo de stock" htmlFor="product-min">
            <input
              id="product-min"
              className="input"
              type="number"
              inputMode={formWholeUnit ? 'numeric' : 'decimal'}
              min={0}
              step={formWholeUnit ? '1' : '0.001'}
              value={Number.isFinite(form.minStock) ? form.minStock : 0}
              onChange={(event) => {
                const val = Number(event.target.value);
                patchForm({ minStock: Number.isFinite(val) && val >= 0 ? val : 0 });
              }}
            />
          </FormField>
          <FormField label="Estado" htmlFor="product-active">
            <select
              id="product-active"
              className="select"
              value={form.active ? 'yes' : 'no'}
              onChange={(event) => patchForm({ active: event.target.value === 'yes' })}
            >
              <option value="yes">Activo (se puede vender)</option>
              <option value="no">Inactivo</option>
            </select>
          </FormField>
        </div>
      </Modal>

      <Modal
        open={Boolean(adjusting)}
        onClose={() => !saving && setAdjusting(null)}
        title="Ajustar stock"
        size="sm"
        subtitle={adjusting ? `${adjusting.name} · actual ${formatQty(adjusting.stock)}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjusting(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void applyAdjustment()} loading={saving}>
              Guardar ajuste
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="tabs">
            {[
              { id: 'in', label: 'Entrada' },
              { id: 'out', label: 'Salida' },
              { id: 'set', label: 'Fijar' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`tab ${adjustMode === item.id ? 'tab--active' : ''}`}
                onClick={() => setAdjustMode(item.id as 'in' | 'out' | 'set')}
              >
                {item.label}
              </button>
            ))}
          </div>
          <FormField
            label={adjustMode === 'set' ? 'Nuevo stock' : 'Cantidad'}
            htmlFor="adjust-qty"
            hint={
              adjustMode === 'in'
                ? 'Suma unidades al stock actual.'
                : adjustMode === 'out'
                  ? 'Resta unidades al stock actual.'
                  : 'Deja el stock exactamente en esta cantidad.'
            }
          >
            <input
              id="adjust-qty"
              className="input"
              type="number"
              inputMode={adjustWholeUnit ? 'numeric' : 'decimal'}
              min={0}
              step={adjustWholeUnit ? '1' : '0.001'}
              value={adjustQty}
              onChange={(event) => setAdjustQty(event.target.value)}
              autoFocus
            />
          </FormField>
          <FormField label="Motivo" htmlFor="adjust-reason" optional>
            <input
              id="adjust-reason"
              className="input"
              value={adjustReason}
              onChange={(event) => setAdjustReason(event.target.value)}
              maxLength={200}
              placeholder="Ej. compra a proveedor, merma, conteo físico"
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivating)}
        title="Desactivar producto"
        description={
          deactivating
            ? `"${deactivating.name}" dejará de aparecer en el POS. Su historial se conserva.`
            : ''
        }
        confirmLabel="Desactivar"
        loading={saving}
        onConfirm={() => void confirmDeactivate()}
        onClose={() => setDeactivating(null)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Eliminar producto"
        description={
          deleting
            ? `¿Seguro que deseas eliminar "${deleting.name}"? Se quitará del catálogo y de la lista.`
            : ''
        }
        confirmLabel="Eliminar"
        tone="danger"
        loading={saving}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
