import { useQuery } from '@tanstack/react-query';

import { submit } from '@/features/offline/outbox';
import { refresh } from '@/features/sales/api';
import { uuid } from '@/features/sales/cart';
import { type Centavos, dbCentavos, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';

export const EXPENSE_CATEGORIES = ['kuryente', 'tubig', 'renta', 'pamasahe', 'sira_expired', 'nawala', 'iba_pa'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type Expense = {
  id: string;
  category: ExpenseCategory;
  amount: Centavos;
  note: string | null;
  fromDrawer: boolean;
};

/** Admin only (RLS). `day` is a Manila YYYY-MM-DD. */
export function useExpenses(day: string) {
  return useQuery({
    queryKey: ['expenses', day],
    queryFn: async (): Promise<Expense[]> => {
      const { data, error } = await supabase
        .from('expenses')
        .select('id, category, amount, note, paid_from_drawer')
        .eq('expense_date', day)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data.map((e) => ({
        id: e.id,
        category: e.category,
        amount: dbCentavos(e.amount),
        note: e.note,
        fromDrawer: e.paid_from_drawer,
      }));
    },
  });
}

export async function addExpense(
  storeId: string,
  day: string,
  input: { category: ExpenseCategory; amount: Centavos; note: string; fromDrawer: boolean },
) {
  const sent = await submit(
    'expense',
    {
      id: uuid(),
      store_id: storeId,
      expense_date: day,
      category: input.category,
      amount: fromCentavos(input.amount),
      note: input.note.trim() || null,
      paid_from_drawer: input.fromDrawer,
    },
    { amount: input.amount },
  );
  if (sent) await refresh('expenses');
}

export async function deleteExpense(id: string) {
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) throw error;
  await refresh('expenses');
}
