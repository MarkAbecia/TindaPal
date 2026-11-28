import { addItem, cartTotal, itemCount, type Priced, sukli, switchAs, useCart } from './cart';

const kape: Priced = { id: 'kape', price: 900, packPrice: 8500, packSize: 10 };
const tuna: Priced = { id: 'tuna', price: 3800, packPrice: null, packSize: null };
const products = new Map([kape, tuna].map((p) => [p.id, p]));

describe('cart', () => {
  it('adds, increments and removes lines', () => {
    let lines = addItem([], 'kape');
    lines = addItem(lines, 'kape');
    lines = addItem(lines, 'tuna');
    expect(lines).toEqual([
      { productId: 'kape', as: 'piece', qty: 2 },
      { productId: 'tuna', as: 'piece', qty: 1 },
    ]);
    lines = addItem(lines, 'tuna', 'piece', -1);
    expect(lines).toEqual([{ productId: 'kape', as: 'piece', qty: 2 }]);
    expect(addItem([], 'kape', 'piece', -1)).toEqual([]);
  });

  it('keeps pieces and packs of one product apart', () => {
    const lines = addItem(addItem([], 'kape'), 'kape', 'pack');
    expect(itemCount(lines)).toBe(2);
    expect(cartTotal(lines, products)).toBe(900 + 8500);
  });

  it('switches piece <-> pack and merges', () => {
    let lines = addItem(addItem([], 'kape', 'piece', 2), 'kape', 'pack');
    lines = switchAs(lines, 'kape', 'piece');
    expect(lines).toEqual([{ productId: 'kape', as: 'pack', qty: 3 }]);
  });

  it('totals in integer centavos', () => {
    const lines = addItem(addItem([], 'kape', 'piece', 3), 'tuna', 'piece', 2);
    expect(cartTotal(lines, products)).toBe(3 * 900 + 2 * 3800);
    expect(cartTotal(lines, new Map())).toBe(0); // unknown products price at 0, never NaN
  });

  it('computes sukli only when paid covers the total', () => {
    expect(sukli(20000, 11200)).toBe(8800);
    expect(sukli(11200, 11200)).toBe(0);
    expect(sukli(10000, 11200)).toBeNull();
    expect(sukli(null, 11200)).toBeNull();
  });

  it('gets a new client id after each sale', () => {
    const first = useCart.getState().clientId;
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    useCart.getState().add('kape');
    expect(useCart.getState().clientId).toBe(first);
    useCart.getState().clear();
    expect(useCart.getState().clientId).not.toBe(first);
    expect(useCart.getState().lines).toEqual([]);
  });
});
