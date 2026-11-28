import en from './en.json';
import tl from './tl.json';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

const lookup = (obj: object, path: string) =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], obj) as string;
const placeholders = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort();

describe('translations', () => {
  it('Tagalog has exactly the English keys', () => {
    expect(keys(tl).sort()).toEqual(keys(en).sort());
  });

  it('keeps every {{placeholder}}', () => {
    for (const k of keys(en)) {
      expect([k, placeholders(lookup(tl, k))]).toEqual([k, placeholders(lookup(en, k))]);
    }
  });

  it('has no empty strings', () => {
    for (const k of keys(en)) {
      expect([k, !!lookup(en, k).trim(), !!lookup(tl, k).trim()]).toEqual([k, true, true]);
    }
  });
});
