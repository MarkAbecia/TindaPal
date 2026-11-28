import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";

import { PhotoField } from "@/components/PhotoField";
import { Button, Chip, ChipRow, ErrorText, Field, Text } from "@/components/ui";
import {
  addExpense,
  deleteExpense,
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  setReceipt,
  useExpenses,
} from "@/features/expenses/api";
import { useProfile } from "@/features/profile/api";
import { manilaDate } from "@/lib/dates";
import { formatPHP, parsePesos } from "@/lib/money";
import { receiptUrl, removePhoto } from "@/lib/photos";
import { dbErrorKey } from "@/lib/supabase";
import { palette } from "@/lib/theme";

/** Owner only (RLS): gastos for one Manila day, taken off that day's tubo. */
export default function Expenses() {
  const { t } = useTranslation();
  const { day = manilaDate() } = useLocalSearchParams<{ day?: string }>();
  const profile = useProfile().data;
  const expenses = useExpenses(day);
  const [category, setCategory] = useState<ExpenseCategory>("kuryente");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [fromDrawer, setFromDrawer] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptOf, setReceiptOf] = useState<string | null>(null);
  const value = amount.trim() ? parsePesos(amount) : null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(dbErrorKey(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!profile || !value) return;
    if (
      await run(() =>
        addExpense(profile.store_id, day, {
          category,
          amount: value,
          note,
          fromDrawer,
        }),
      )
    ) {
      setAmount("");
      setNote("");
    }
  };

  return (
    <KeyboardAvoidingView
      className="flex-1"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerClassName="gap-4 p-4 pb-10"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-3 rounded-2xl border border-line bg-card p-4">
          <ChipRow
            selected={category}
            onSelect={setCategory}
            options={EXPENSE_CATEGORIES.map((c) => ({
              key: c,
              label: t(`expenses.categories.${c}`),
            }))}
          />
          <Field
            label={t("expenses.amount")}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0.00"
          />
          <Field
            label={t("expenses.note")}
            value={note}
            onChangeText={setNote}
            maxLength={200}
          />
          <View className="flex-row">
            <Chip
              label={`${fromDrawer ? "✓ " : ""}${t("expenses.fromDrawer")}`}
              selected={fromDrawer}
              onPress={() => setFromDrawer(!fromDrawer)}
            />
          </View>
          {error && <ErrorText>{t(error)}</ErrorText>}
          <Button
            icon="add"
            label={t("expenses.add")}
            onPress={save}
            busy={busy}
            disabled={!value}
          />
        </View>

        <View className="gap-2 rounded-2xl border border-line bg-card p-4">
          {(expenses.data ?? []).length === 0 && (
            <Text className="text-base text-muted">{t("expenses.none")}</Text>
          )}
          {(expenses.data ?? []).map((e) => (
            <View key={e.id} className="gap-2">
              <View className="flex-row items-center justify-between gap-2">
                <View className="shrink">
                  <Text weight="semibold" className="text-base">
                    {t(`expenses.categories.${e.category}`)}
                  </Text>
                  {(e.note || !e.fromDrawer) && (
                    <Text className="text-sm text-muted">
                      {[e.note, !e.fromDrawer && t("expenses.notFromDrawer")]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  )}
                </View>
                <View className="flex-row items-center gap-1">
                  <Text weight="bold" className="text-base">
                    {formatPHP(e.amount)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("photos.receipt")}
                    accessibilityState={{ expanded: receiptOf === e.id }}
                    onPress={() =>
                      setReceiptOf(receiptOf === e.id ? null : e.id)
                    }
                    className="h-12 w-12 items-center justify-center"
                  >
                    <Ionicons
                      name={e.receiptPath ? "receipt" : "receipt-outline"}
                      size={22}
                      color={e.receiptPath ? palette.brandInk : palette.muted}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("expenses.delete")}
                    onPress={() => run(() => deleteExpense(e.id))}
                    className="h-12 w-12 items-center justify-center"
                  >
                    <Ionicons
                      name="trash-outline"
                      size={22}
                      color={palette.muted}
                    />
                  </Pressable>
                </View>
              </View>
              {receiptOf === e.id && profile && (
                <Receipt expense={e} storeId={profile.store_id} />
              )}
            </View>
          ))}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The receipt photo of one gastos: private, shown through a link that lasts an hour. */
function Receipt({ expense, storeId }: { expense: Expense; storeId: string }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (expense.receiptPath)
      receiptUrl(expense.receiptPath).then(setUrl, () => setUrl(null));
  }, [expense.receiptPath]);
  return (
    <PhotoField
      label={t("photos.receipt")}
      bucket="receipts"
      storeId={storeId}
      preview={url}
      onChange={async (path) => {
        await setReceipt(expense.id, path);
        if (expense.receiptPath)
          void removePhoto("receipts", expense.receiptPath);
      }}
    />
  );
}
