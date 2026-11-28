/** Asia/Manila date helpers (from PondoPal). PH has no DST, so a fixed +08:00 offset is exact. */
const OFFSET_MS = 8 * 60 * 60 * 1000;

/** YYYY-MM-DD in Manila. */
export function manilaDate(at: Date = new Date()): string {
  return new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD shifted by whole days. */
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
