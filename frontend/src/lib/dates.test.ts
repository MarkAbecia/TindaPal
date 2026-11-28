import { addDays, manilaDate } from './dates';

describe('dates', () => {
  it('uses the Manila calendar day, not UTC', () => {
    expect(manilaDate(new Date('2026-11-27T16:10:00Z'))).toBe('2026-11-28'); // 00:10 Manila
    expect(manilaDate(new Date('2026-11-27T15:30:00Z'))).toBe('2026-11-27'); // 23:30 Manila
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});
