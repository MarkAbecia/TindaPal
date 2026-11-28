import { findByBarcode, fromProduct, type ProductForm, productSchema, toInput, unitProfit } from './form';

const base: ProductForm = { ...fromProduct(), name: 'Kape', unit: 'sachet', price: '9' };
const errors = (isAdmin: boolean, v: ProductForm) => {
  const r = productSchema(isAdmin).safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('product form', () => {
  it('admin must price the product; encoder must not', () => {
    expect(errors(true, { ...base, price: '' })).toEqual(['products.priceRequired']);
    expect(errors(true, { ...base, price: '9.999' })).toEqual(['products.badAmount']);
    expect(errors(false, { ...base, price: '' })).toEqual([]);
    expect(toInput({ ...base, hasPack: true, packName: 'tie', packSize: '10', packPrice: '85' }, false, 'pending'))
      .toMatchObject({ price: null, packName: null, packSize: null, packPrice: null, status: 'pending' });
  });

  it('a pack needs a name, size >= 2 and a price', () => {
    const pack = { ...base, hasPack: true, packName: 'tie', packSize: '10', packPrice: '85' };
    expect(errors(true, pack)).toEqual([]);
    expect(errors(true, { ...pack, packSize: '1' })).toEqual(['products.packIncomplete']);
    expect(errors(true, { ...pack, packName: ' ' })).toEqual(['products.packIncomplete']);
    expect(errors(true, { ...pack, packPrice: 'x' })).toEqual(['products.packIncomplete']);
  });

  it('maps to centavos and trims', () => {
    const input = toInput({ ...base, name: ' Kape ', price: '9.50', hasPack: true, packName: 'tie', packSize: '10', packPrice: '85' }, true, 'active');
    expect(input).toEqual({
      name: 'Kape', categoryId: null, unit: 'sachet', price: 950, packName: 'tie', packSize: 10,
      packPrice: 8500, lowStockAt: 5, status: 'active', barcode: null,
    });
  });

  it('round-trips a product', () => {
    const p = { id: '1', categoryId: 'c', name: 'Kape', unit: 'sachet', packName: 'tie', packSize: 10,
      price: 900, packPrice: 8500, stockQty: 3, lowStockAt: 20, status: 'active' as const,
      barcode: '4800016644207', photoPath: null };
    expect(toInput(fromProduct(p), true, 'active')).toMatchObject({ price: 900, packPrice: 8500, packSize: 10, lowStockAt: 20,
      barcode: '4800016644207' });
    expect(findByBarcode([p], ' 4800016644207 ')).toBe(p);
    expect(findByBarcode([p], '123')).toBeUndefined();
  });

  it('a scanned barcode fills a new product; a blank one is stored as none', () => {
    expect(fromProduct(undefined, '4800016644207').barcode).toBe('4800016644207');
    expect(toInput({ ...base, barcode: '  ' }, true, 'active').barcode).toBeNull();
    expect(errors(true, { ...base, barcode: '9'.repeat(65) })).toEqual(['products.badBarcode']);
  });

  it('computes tubo and margin', () => {
    expect(unitProfit(900, 738)).toEqual({ profit: 162, marginPct: 18 });
    expect(unitProfit(900, undefined)).toBeNull();
    expect(unitProfit(0, 100)).toEqual({ profit: -100, marginPct: null });
  });
});
