import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Chip, Text } from '@/components/ui';
import { formatPHP } from '@/lib/money';

import type { Wallet } from './api';
import { budgetShare, walletLevel } from './logic';

const BAR = { ok: 'bg-brand', low: 'bg-accent', empty: 'bg-danger' };
const AMOUNT = { ok: 'text-fg', low: 'text-fg', empty: 'text-danger-ink' };

/** "₱3,200 of ₱5,000 left" with a bar: amber at the low level, red at zero. */
export function WalletCard({ wallet }: { wallet: Wallet }) {
  const { t } = useTranslation();
  const level = walletLevel(wallet.balance, wallet.low);
  const share = budgetShare(wallet.balance, wallet.budget);
  return (
    <View className="gap-2 rounded-2xl border border-line bg-card p-3">
      <View className="flex-row items-baseline justify-between gap-2">
        <Text weight="bold" className="shrink text-lg">
          {wallet.name}
        </Text>
        <Text weight="heading" className={`text-2xl leading-[32px] ${AMOUNT[level]}`}>
          {formatPHP(wallet.balance)}
        </Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
        className="h-3 overflow-hidden rounded-full bg-surface"
      >
        <View className={`h-3 rounded-full ${BAR[level]}`} style={{ width: `${share * 100}%` }} />
      </View>
      <Text className="text-sm text-muted">
        {t('wallets.left', { balance: formatPHP(wallet.balance), budget: formatPHP(wallet.budget) })}
        {level !== 'ok' && ` · ${t(level === 'low' ? 'wallets.low' : 'wallets.empty')}`}
      </Text>
    </View>
  );
}

/** Pick one wallet among several of the same kind (renders nothing when there is only one). */
export function WalletPicker({
  wallets,
  selected,
  onSelect,
}: {
  wallets: Wallet[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  if (wallets.length < 2) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {wallets.map((w) => (
        <Chip key={w.id} label={`${w.name} · ${formatPHP(w.balance)}`} selected={selected === w.id} onPress={() => onSelect(w.id)} />
      ))}
    </View>
  );
}
