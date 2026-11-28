import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/lib/supabase';

type Json = Record<string, unknown> | null;
export type AuditEntry = {
  id: string;
  at: string;
  who: string | null;
  action: 'insert' | 'update' | 'delete';
  entity: string;
  changes: string[];
};

// bookkeeping columns that change on every write and say nothing to the owner
const SKIP = new Set(['id', 'store_id', 'created_at', 'created_by', 'updated_at']);
// for a new or deleted row, the fields that say what it was
const SHOW = ['name', 'full_name', 'total', 'amount', 'counted', 'actual', 'qty_change', 'type', 'reason'];

const short = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 30 ? `${s.slice(0, 29)}…` : s;
};

/** "field: old → new" for an update; the identifying fields for an insert/delete. */
export function describe(action: string, before: Json, after: Json): string[] {
  if (action === 'update' && before && after) {
    return Object.keys(after)
      .filter((k) => !SKIP.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .map((k) => `${k}: ${short(before[k])} → ${short(after[k])}`);
  }
  const row = after ?? before ?? {};
  return SHOW.filter((k) => row[k] != null).map((k) => `${k}: ${short(row[k])}`);
}

/** Owner only (RLS): one Manila day of the audit log, newest first. `entity` null = everything. */
export function useAuditLog(day: string, entity: string | null) {
  return useQuery({
    queryKey: ['audit', day, entity],
    queryFn: async (): Promise<AuditEntry[]> => {
      const start = `${day}T00:00:00+08:00`;
      const end = new Date(Date.parse(start) + 86_400_000).toISOString();
      let q = supabase
        .from('audit_logs')
        .select('id, created_at, user_id, action, entity, before, after')
        .gte('created_at', start)
        .lt('created_at', end)
        .order('created_at', { ascending: false })
        .limit(200);
      if (entity) q = q.eq('entity', entity);
      const [logs, people] = await Promise.all([q, supabase.from('profiles').select('id, full_name')]);
      if (logs.error) throw logs.error;
      if (people.error) throw people.error;
      const names = new Map(people.data.map((p) => [p.id, p.full_name]));
      return logs.data.map((r) => ({
        id: r.id,
        at: r.created_at,
        who: r.user_id ? (names.get(r.user_id) ?? null) : null,
        action: r.action,
        entity: r.entity,
        changes: describe(r.action, r.before, r.after),
      }));
    },
  });
}
