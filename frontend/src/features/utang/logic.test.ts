import { daysOld, last4, overLimit } from './logic';

describe('utang logic', () => {
  it('counts Manila days, not 24-hour blocks', () => {
    const now = new Date('2026-11-28T00:30:00+08:00');
    expect(daysOld('2026-11-27T23:50:00+08:00', now)).toBe(1); // 40 minutes ago, but yesterday
    expect(daysOld('2026-11-28T00:05:00+08:00', now)).toBe(0);
    expect(daysOld('2026-10-29T12:00:00+08:00', now)).toBe(30);
    expect(daysOld(null, now)).toBeNull();
  });

  it('warns past the limit only when there is one', () => {
    expect(overLimit(40000, 50000, 10000)).toBe(false); // exactly at the limit
    expect(overLimit(40000, 50000, 10001)).toBe(true);
    expect(overLimit(999999, null, 1)).toBe(false);
  });

  it('keeps only the last 4 digits', () => {
    expect(last4('0917 123 4567')).toBe('4567');
    expect(last4('4567')).toBe('4567');
    expect(last4('45')).toBeNull();
  });
});
