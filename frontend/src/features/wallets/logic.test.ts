import { budgetShare, type FeeRule, feeFor, refDigits, walletLevel } from './logic';

const rules: FeeRule[] = [
  { id: '1', walletId: 'g', appliesTo: 'cash_in', min: 100, max: 50000, fee: 1000 },
  { id: '2', walletId: 'g', appliesTo: 'cash_in', min: 50001, max: 100000, fee: 2000 },
  { id: '3', walletId: 'g', appliesTo: 'cash_out', min: 100, max: 100000, fee: 1500 },
  { id: '4', walletId: 'm', appliesTo: 'cash_in', min: 100, max: 100000, fee: 500 },
];

describe('wallet logic', () => {
  it('picks the bracket for the wallet, kind and amount', () => {
    expect(feeFor(rules, 'g', 'cash_in', 50000)).toBe(1000); // ₱500.00 is the top of bracket 1
    expect(feeFor(rules, 'g', 'cash_in', 50001)).toBe(2000);
    expect(feeFor(rules, 'g', 'cash_out', 50000)).toBe(1500);
    expect(feeFor(rules, 'm', 'cash_in', 50000)).toBe(500);
    expect(feeFor(rules, 'g', 'cash_in', 100001)).toBeNull(); // no bracket: blocked
  });

  it('colors the balance and fills the budget bar', () => {
    expect(walletLevel(0, 100000)).toBe('empty');
    expect(walletLevel(100000, 100000)).toBe('low');
    expect(walletLevel(100001, 100000)).toBe('ok');
    expect(budgetShare(320000, 500000)).toBe(0.64);
    expect(budgetShare(600000, 500000)).toBe(1);
    expect(budgetShare(-5, 500000)).toBe(0);
  });

  it('keeps only the last 4-6 reference digits', () => {
    expect(refDigits('Ref No. 1234 567 890')).toBe('567890');
    expect(refDigits('4821')).toBe('4821');
    expect(refDigits('12')).toBeNull();
  });
});
