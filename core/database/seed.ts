import type { Customer, Product } from '@shared/models/types';
import { nowIso } from '@core/utils/date';
import { newId } from '@core/utils/id';

interface SeedProduct {
  name: string;
  barcode: string;
  category: string;
  unit: string;
  costCents: number;
  priceCents: number;
  stock: number;
  minStock: number;
}

const DEMO_PRODUCTS: SeedProduct[] = [
  { name: 'Arroz Selecto 5 lb', barcode: '746000100001', category: 'Granos', unit: 'Unidad', costCents: 23000, priceCents: 27500, stock: 24, minStock: 6 },
  { name: 'Aceite Mazola 32 oz', barcode: '746000100002', category: 'Aceites', unit: 'Unidad', costCents: 28500, priceCents: 32500, stock: 18, minStock: 5 },
  { name: 'Habichuelas Rojas 1 lb', barcode: '746000100003', category: 'Granos', unit: 'Libra', costCents: 6500, priceCents: 8500, stock: 30, minStock: 8 },
  { name: 'Salami Induveca 1 lb', barcode: '746000100004', category: 'Embutidos', unit: 'Libra', costCents: 16000, priceCents: 19500, stock: 12, minStock: 4 },
  { name: 'Queso de Freír 1 lb', barcode: '746000100005', category: 'Lácteos', unit: 'Libra', costCents: 19500, priceCents: 24000, stock: 10, minStock: 3 },
  { name: 'Huevos (unidad)', barcode: '746000100006', category: 'Lácteos', unit: 'Unidad', costCents: 950, priceCents: 1200, stock: 120, minStock: 30 },
  { name: 'Leche Rica 1 L', barcode: '746000100007', category: 'Lácteos', unit: 'Unidad', costCents: 7800, priceCents: 9500, stock: 20, minStock: 6 },
  { name: 'Café Santo Domingo 1 lb', barcode: '746000100008', category: 'Café', unit: 'Unidad', costCents: 17500, priceCents: 21000, stock: 8, minStock: 4 },
  { name: 'Azúcar Crema 1 lb', barcode: '746000100009', category: 'Granos', unit: 'Libra', costCents: 4200, priceCents: 5500, stock: 40, minStock: 10 },
  { name: 'Refresco Coca-Cola 2 L', barcode: '746000100010', category: 'Bebidas', unit: 'Unidad', costCents: 10000, priceCents: 12500, stock: 15, minStock: 5 },
  { name: 'Agua Planeta Azul 1 L', barcode: '746000100011', category: 'Bebidas', unit: 'Unidad', costCents: 2500, priceCents: 3500, stock: 36, minStock: 12 },
  { name: 'Pan Sobao (unidad)', barcode: '746000100012', category: 'Panadería', unit: 'Unidad', costCents: 1000, priceCents: 1500, stock: 25, minStock: 10 },
  { name: 'Detergente Ariel 1 kg', barcode: '746000100013', category: 'Limpieza', unit: 'Unidad', costCents: 15000, priceCents: 18500, stock: 6, minStock: 3 },
  { name: 'Papel Higiénico 4 rollos', barcode: '746000100014', category: 'Limpieza', unit: 'Unidad', costCents: 13500, priceCents: 16500, stock: 9, minStock: 4 },
  { name: 'Sopa Maggi', barcode: '746000100015', category: 'Abarrotes', unit: 'Unidad', costCents: 3500, priceCents: 4500, stock: 3, minStock: 6 },
  { name: 'Sardinas', barcode: '746000100016', category: 'Abarrotes', unit: 'Unidad', costCents: 5000, priceCents: 6500, stock: 14, minStock: 5 },
  { name: 'Spaghetti', barcode: '746000100017', category: 'Abarrotes', unit: 'Unidad', costCents: 3800, priceCents: 5000, stock: 22, minStock: 6 },
  { name: 'Sal', barcode: '746000100018', category: 'Abarrotes', unit: 'Unidad', costCents: 1800, priceCents: 2500, stock: 18, minStock: 5 },
];

const DEMO_CUSTOMERS: Array<Pick<Customer, 'name' | 'phone' | 'address'>> = [
  { name: 'Juan Pérez', phone: '809-555-0101', address: 'Calle Duarte 12' },
  { name: 'María Rodríguez', phone: '829-555-0102', address: 'Av. Independencia 45' },
  { name: 'Pedro Familia', phone: '849-555-0103', address: 'Barrio Los Minas' },
];

export async function seedDemoData(): Promise<{ products: Product[]; customers: Customer[] }> {
  const timestamp = nowIso();
  const products: Product[] = DEMO_PRODUCTS.map((item, index) => ({
    id: newId('prd'),
    sku: `SKU-${String(index + 1).padStart(3, '0')}`,
    barcode: item.barcode,
    name: item.name,
    category: item.category,
    unit: item.unit,
    costCents: item.costCents,
    priceCents: item.priceCents,
    stock: item.stock,
    minStock: item.minStock,
    active: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));

  const customers: Customer[] = DEMO_CUSTOMERS.map((item) => ({
    id: newId('cus'),
    name: item.name,
    phone: item.phone,
    address: item.address,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));

  return { products, customers };
}
