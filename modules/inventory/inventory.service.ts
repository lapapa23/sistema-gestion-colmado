import { PermissionError, ValidationError } from '@core/errors';
import { db, getDeviceCode } from '@core/database/db';
import { loadActor } from '@core/security/actor';
import { enqueueOutbox, logAudit } from '@core/security/audit';
import { can } from '@core/security/permissions';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';
import { normalizeBarcode, requiredText } from '@core/utils/validation';
import type { Product, StockMovement, StockMovementType, User } from '@shared/models/types';

export interface ProductInput {
  name: string;
  barcode: string;
  sku: string;
  category: string;
  unit: string;
  costCents: number;
  priceCents: number;
  minStock: number;
  stock: number;
  active: boolean;
}

export interface AdjustStockInput {
  productId: string;
  mode: 'in' | 'out' | 'set';
  qty: number;
  reason: string;
}

export interface InventorySummary {
  totalProducts: number;
  activeProducts: number;
  lowStock: Product[];
  inventoryValueCents: number;
  retailValueCents: number;
}

function validateProductInput(input: ProductInput): ProductInput {
  const name = requiredText(input.name, 'El nombre del producto', 2, 100);
  const category = requiredText(input.category || 'General', 'La categoría', 2, 50);
  const unit = requiredText(input.unit || 'Unidad', 'La unidad', 2, 30);
  const barcode = normalizeBarcode(input.barcode);
  const sku = (input.sku || '').trim().toUpperCase();

  if (barcode && !/^[A-Za-z0-9._-]{4,64}$/.test(barcode)) {
    throw new ValidationError('El código de barras debe tener entre 4 y 64 caracteres válidos.');
  }
  if (!Number.isFinite(input.priceCents) || input.priceCents <= 0) {
    throw new ValidationError('El precio de venta debe ser mayor que cero.');
  }
  if (!Number.isFinite(input.costCents) || input.costCents < 0) {
    throw new ValidationError('El costo no puede ser negativo.');
  }
  if (!Number.isFinite(input.stock) || input.stock < 0) {
    throw new ValidationError('El stock no puede ser negativo.');
  }
  const stock = Math.round(input.stock * 1000) / 1000;
  if (unit.toLowerCase() === 'unidad' && !Number.isInteger(stock)) {
    throw new ValidationError('El stock para productos por unidad debe ser un número entero.');
  }
  if (!Number.isFinite(input.minStock) || input.minStock < 0) {
    throw new ValidationError('El mínimo de stock no puede ser negativo.');
  }

  return {
    ...input,
    name,
    category,
    unit,
    barcode,
    sku,
    stock,
    minStock: Math.round(input.minStock * 1000) / 1000,
    priceCents: Math.round(input.priceCents),
    costCents: Math.round(input.costCents),
  };
}

async function findActiveDuplicateByField(
  index: 'barcode' | 'sku',
  value: string,
  excludeId?: string,
): Promise<Product | undefined> {
  if (!value) return undefined;
  const matches = await db.products.where(index).equals(value).toArray();
  return matches.find((item) => !item.deleted && item.id !== excludeId);
}

export async function createProduct(
  actorInput: Pick<User, 'id'>,
  input: ProductInput,
): Promise<Product> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'inventory.manage')) {
    throw new PermissionError('No tienes permiso para crear productos.');
  }
  const data = validateProductInput(input);

  if (await findActiveDuplicateByField('barcode', data.barcode)) {
    throw new ValidationError('Ya existe un producto con ese código de barras.');
  }
  if (await findActiveDuplicateByField('sku', data.sku)) {
    throw new ValidationError('Ya existe un producto con ese SKU.');
  }

  const timestamp = nowIso();
  const product: Product = {
    id: newId('prd'),
    sku: data.sku || `SKU-${Date.now().toString(36).toUpperCase()}`,
    barcode: data.barcode,
    name: data.name,
    category: data.category,
    unit: data.unit,
    costCents: data.costCents,
    priceCents: data.priceCents,
    stock: data.stock,
    minStock: data.minStock,
    active: data.active,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await db.transaction(
    'rw',
    [db.products, db.stockMovements, db.auditLogs, db.outbox],
    async () => {
      await db.products.add(product);
      await enqueueOutbox('products', product.id, 'upsert', product);

      if (product.stock > 0) {
        const movement: StockMovement = {
          id: newId('stk'),
          productId: product.id,
          productName: product.name,
          type: 'initial',
          qty: product.stock,
          stockAfter: product.stock,
          reason: 'Stock inicial',
          userId: actor.id,
          userName: actor.name,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await db.stockMovements.add(movement);
        await enqueueOutbox('stockMovements', movement.id, 'upsert', movement);
      }

      await logAudit({
        user: actor,
        action: 'inventory.create',
        entity: 'products',
        entityId: product.id,
        details: `Producto "${product.name}" creado con stock ${product.stock}.`,
      });
    },
  );

  return product;
}

export async function updateProduct(
  actorInput: Pick<User, 'id'>,
  productId: string,
  input: ProductInput,
): Promise<Product> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'inventory.manage')) {
    throw new PermissionError('No tienes permiso para editar productos.');
  }
  const data = validateProductInput(input);

  // Todo se lee y se escribe dentro de la misma transaccion: si otra pestana
  // vende el producto mientras se edita, no se pisa el stock con el valor viejo.
  return db.transaction('rw', [db.products, db.auditLogs, db.outbox], async () => {
    const current = await db.products.get(productId);
    if (!current || current.deleted) throw new ValidationError('El producto no existe.');

    if (await findActiveDuplicateByField('barcode', data.barcode, productId)) {
      throw new ValidationError('Ya existe otro producto con ese código de barras.');
    }
    if (await findActiveDuplicateByField('sku', data.sku, productId)) {
      throw new ValidationError('Ya existe otro producto con ese SKU.');
    }

    const next: Product = {
      ...current,
      sku: data.sku || current.sku,
      barcode: data.barcode,
      name: data.name,
      category: data.category,
      unit: data.unit,
      costCents: data.costCents,
      priceCents: data.priceCents,
      minStock: data.minStock,
      active: data.active,
      updatedAt: nowIso(),
    };

    await db.products.put(next);
    await enqueueOutbox('products', next.id, 'upsert', next);
    await logAudit({
      user: actor,
      action: 'inventory.update',
      entity: 'products',
      entityId: next.id,
      details: `Producto "${next.name}" actualizado.`,
    });

    return next;
  });
}

export async function adjustStock(
  actorInput: Pick<User, 'id'>,
  input: AdjustStockInput,
): Promise<Product> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'inventory.manage')) {
    throw new PermissionError('No tienes permiso para ajustar stock.');
  }
  const qty = Math.round(input.qty * 1000) / 1000;
  if (!Number.isFinite(qty) || qty < 0 || (input.mode !== 'set' && qty <= 0)) {
    throw new ValidationError('La cantidad debe ser mayor que cero.');
  }
  if (input.mode === 'set' && qty < 0) {
    throw new ValidationError('El stock no puede ser negativo.');
  }

  // El stock se lee dentro de la transaccion: una venta simultanea en otra
  // pestana no puede quedar pisada por un ajuste calculado con datos viejos.
  return db.transaction(
    'rw',
    [db.products, db.stockMovements, db.auditLogs, db.outbox],
    async () => {
      const product = await db.products.get(input.productId);
      if (!product || product.deleted) throw new ValidationError('El producto no existe.');
      if (product.unit.trim().toLowerCase() === 'unidad' && !Number.isInteger(qty)) {
        throw new ValidationError('Los productos por unidad solo aceptan cantidades enteras.');
      }

      let nextStock: number;
      let delta: number;
      let type: StockMovementType;

      if (input.mode === 'in') {
        nextStock = Math.round((product.stock + qty) * 1000) / 1000;
        delta = qty;
        type = 'purchase';
      } else if (input.mode === 'out') {
        if (product.stock < qty) {
          throw new ValidationError(
            `No hay suficiente stock. Disponible: ${product.stock} ${product.unit.toLowerCase()}.`,
          );
        }
        nextStock = Math.round((product.stock - qty) * 1000) / 1000;
        delta = -qty;
        type = 'adjustment_out';
      } else {
        nextStock = qty;
        delta = Math.round((qty - product.stock) * 1000) / 1000;
        if (delta === 0) {
          return product;
        }
        type = delta > 0 ? 'adjustment_in' : 'adjustment_out';
      }

      const timestamp = nowIso();
      const updated: Product = { ...product, stock: nextStock, updatedAt: timestamp };
      const movement: StockMovement = {
        id: newId('stk'),
        productId: product.id,
        productName: product.name,
        type,
        qty: delta,
        stockAfter: nextStock,
        reason: input.reason.trim() || 'Ajuste manual',
        userId: actor.id,
        userName: actor.name,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      await db.products.put(updated);
      await db.stockMovements.add(movement);
      await enqueueOutbox('products', updated.id, 'upsert', updated);
      await enqueueOutbox('stockMovements', movement.id, 'upsert', movement);
      await logAudit({
        user: actor,
        action: 'inventory.adjust',
        entity: 'products',
        entityId: updated.id,
        details: `Ajuste de stock de "${updated.name}": ${delta > 0 ? '+' : ''}${delta} (${movement.reason}).`,
      });

      return updated;
    },
  );
}

export async function deactivateProduct(
  actorInput: Pick<User, 'id'>,
  productId: string,
): Promise<void> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'inventory.manage')) {
    throw new PermissionError('No tienes permiso para desactivar productos.');
  }
  await db.transaction('rw', [db.products, db.auditLogs, db.outbox], async () => {
    const product = await db.products.get(productId);
    if (!product || product.deleted) throw new ValidationError('El producto no existe.');
    const updated: Product = { ...product, active: false, updatedAt: nowIso() };
    await db.products.put(updated);
    await enqueueOutbox('products', updated.id, 'upsert', updated);
    await logAudit({
      user: actor,
      action: 'inventory.deactivate',
      entity: 'products',
      entityId: updated.id,
      details: `Producto "${updated.name}" desactivado.`,
    });
  });
}

export async function deleteProduct(
  actorInput: Pick<User, 'id'>,
  productId: string,
): Promise<void> {
  const actor = await loadActor(actorInput);
  if (!can(actor, 'inventory.manage')) {
    throw new PermissionError('No tienes permiso para eliminar productos.');
  }
  await db.transaction('rw', [db.products, db.auditLogs, db.outbox], async () => {
    const product = await db.products.get(productId);
    if (!product || product.deleted) throw new ValidationError('El producto no existe.');
    const updated: Product = { ...product, deleted: true, active: false, updatedAt: nowIso() };
    await db.products.put(updated);
    await enqueueOutbox('products', updated.id, 'delete', updated);
    await logAudit({
      user: actor,
      action: 'inventory.delete',
      entity: 'products',
      entityId: updated.id,
      details: `Producto "${updated.name}" eliminado del catálogo.`,
    });
  });
}

export async function listProducts(includeInactive = true): Promise<Product[]> {
  const products = await db.products.toArray();
  return products
    .filter((product) => !product.deleted && (includeInactive || product.active))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function findProductByBarcode(barcode: string): Promise<Product | undefined> {
  const normalized = normalizeBarcode(barcode);
  return findActiveDuplicateByField('barcode', normalized);
}

export async function getLowStockProducts(): Promise<Product[]> {
  const products = await listProducts(false);
  return products
    .filter((product) => product.stock <= product.minStock)
    .sort((a, b) => a.stock - b.stock);
}

export async function getInventorySummary(): Promise<InventorySummary> {
  const products = await listProducts(true);
  const active = products.filter((product) => product.active);
  return {
    totalProducts: products.length,
    activeProducts: active.length,
    lowStock: products.filter((product) => product.active && product.stock <= product.minStock),
    inventoryValueCents: active.reduce(
      (sum, product) => sum + Math.round(product.costCents * product.stock),
      0,
    ),
    retailValueCents: active.reduce(
      (sum, product) => sum + Math.round(product.priceCents * product.stock),
      0,
    ),
  };
}

export async function listCategories(): Promise<string[]> {
  const products = await listProducts(true);
  return Array.from(new Set(products.map((product) => product.category))).sort((a, b) =>
    a.localeCompare(b),
  );
}

export async function getCurrentDeviceLabel(): Promise<string> {
  return getDeviceCode();
}

export async function listStockMovements(limit = 100): Promise<StockMovement[]> {
  return db.stockMovements.orderBy('createdAt').reverse().limit(limit).toArray();
}
