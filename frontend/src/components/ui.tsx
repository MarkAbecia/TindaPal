import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text as RNText,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { palette } from '@/lib/theme';

const WEIGHT = { body: 'font-body', semibold: 'font-semibold', bold: 'font-bold', heading: 'font-heading' };

/** Text with the app font. RN has no global font, so every label goes through this. */
export function Text({
  weight = 'body',
  className = '',
  ...props
}: TextProps & { weight?: keyof typeof WEIGHT; className?: string }) {
  // default color only when none is given: two text-color classes don't reliably resolve in order
  const color = /\btext-(fg|muted|white|brand|accent|danger)/.test(className) ? '' : 'text-fg';
  return <RNText className={`${WEIGHT[weight]} ${color} ${className}`} {...props} />;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  busy?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
};

/** 56 px tall: comfortably over the 48 px touch target for one-handed use. */
export function Button({ label, onPress, variant = 'primary', disabled, busy, icon }: ButtonProps) {
  const primary = variant === 'primary';
  const color = primary ? palette.onBrand : palette.brandInk;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      className={`min-h-[56px] flex-row items-center justify-center gap-2 rounded-2xl px-5 py-3 active:opacity-80 ${
        primary ? 'bg-brand' : 'border-2 border-brand bg-card'
      } ${disabled ? 'opacity-50' : ''}`}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={22} color={color} />}
          <Text weight="bold" className={`shrink text-center text-lg ${primary ? 'text-white' : 'text-brand-ink'}`}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <View accessibilityLiveRegion="polite" className="rounded-xl bg-danger-soft px-4 py-3">
      <Text weight="semibold" className="text-base text-danger-ink">
        {children}
      </Text>
    </View>
  );
}

/** Placeholder body for tabs whose feature lands in a later phase. */
export function ComingSoon({ icon, title, phase }: { icon: keyof typeof Ionicons.glyphMap; title: string; phase: number }) {
  const { t } = useTranslation();
  return (
    <View className="flex-1 items-center justify-center gap-3 bg-canvas px-8">
      <View className="h-20 w-20 items-center justify-center rounded-3xl bg-brand-soft">
        <Ionicons name={icon} size={40} color={palette.brand} />
      </View>
      <Text weight="heading" className="text-3xl">
        {title}
      </Text>
      <Text weight="semibold" className="text-lg text-muted">
        {t('common.comingSoon')}
      </Text>
      <Text className="text-center text-base text-muted">{t('common.comingSoonBody', { phase })}</Text>
    </View>
  );
}

/** Labelled text input (56 px). `error` is an i18n key. */
export function Field({
  label,
  error,
  hint,
  ...input
}: TextInputProps & { label: string; error?: string; hint?: string }) {
  const { t } = useTranslation();
  return (
    <View className="gap-1">
      <Text weight="semibold" className="text-base">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={palette.muted}
        className={`min-h-[56px] rounded-2xl border-2 bg-card px-4 font-body text-lg text-fg ${
          error ? 'border-danger' : 'border-line'
        }`}
        {...input}
      />
      {hint && !error && <Text className="text-sm text-muted">{hint}</Text>}
      {error && <Text className="text-base text-danger-ink">{t(error)}</Text>}
    </View>
  );
}

/** Pill toggle for filters and choices (48 px touch target). */
export function Chip({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-[48px] justify-center rounded-full border-2 px-4 ${
        selected ? 'border-brand bg-brand' : 'border-line bg-card'
      } ${disabled ? 'opacity-50' : ''}`}
    >
      <Text weight="semibold" className={`text-base ${selected ? 'text-white' : 'text-fg'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Horizontally scrolling single-choice chips. */
export function ChipRow<K extends string>({
  options,
  selected,
  onSelect,
}: {
  options: { key: K; label: string }[];
  selected: K;
  onSelect: (key: K) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      {options.map((o) => (
        <Chip key={o.key} label={o.label} selected={o.key === selected} onPress={() => onSelect(o.key)} />
      ))}
    </ScrollView>
  );
}

// amber = paubos, red = ubos (ink red with canvas text: 4.5:1 in light and dark), cream = waiting
const BADGE = {
  low: { box: 'bg-accent', text: 'text-accent-on' },
  out: { box: 'bg-danger-ink', text: 'text-canvas' },
  pending: { box: 'border border-line bg-surface', text: 'text-muted' },
};

export function Badge({ tone, label }: { tone: keyof typeof BADGE; label: string }) {
  return (
    <View className={`self-start rounded-full px-2 py-0.5 ${BADGE[tone].box}`}>
      <Text weight="bold" className={`text-xs ${BADGE[tone].text}`}>
        {label}
      </Text>
    </View>
  );
}
