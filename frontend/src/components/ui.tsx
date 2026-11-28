import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text as RNText, type TextProps, View } from 'react-native';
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
