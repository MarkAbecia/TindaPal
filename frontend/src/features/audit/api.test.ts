import { describe as describeChange } from './api';

// hoisted above the import by babel-jest
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

test('an update lists only the fields that changed, without bookkeeping columns', () => {
  expect(
    describeChange(
      'update',
      { id: 'x', name: 'Kape', price: 9, updated_at: 'a' },
      { id: 'x', name: 'Kape', price: 10, updated_at: 'b' },
    ),
  ).toEqual(['price: 9 → 10']);
});

test('a new or deleted row shows what it was', () => {
  expect(describeChange('insert', null, { id: 'x', total: 18, note: 'n' })).toEqual(['total: 18']);
  expect(describeChange('delete', { full_name: 'Nene' }, null)).toEqual(['full_name: Nene']);
});

test('long values are cut short', () => {
  const [line] = describeChange('insert', null, { name: 'x'.repeat(50) });
  expect(line.length).toBeLessThan(40);
});
