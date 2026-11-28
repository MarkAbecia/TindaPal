import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { palette } from '@/lib/theme';

import { Text } from './ui';

export const PIN_MIN = 4;
export const PIN_MAX = 6;

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'] as const;

/** Big 3x4 keypad. PINs are 4-6 digits, so OK submits (no auto-submit at a fixed length).
 * The parent remounts it (new `key`) to clear after a wrong PIN. */
export function PinPad({ onSubmit, busy }: { onSubmit: (pin: string) => void; busy?: boolean }) {
  const { t } = useTranslation();
  const [pin, setPin] = useState('');
  const canSubmit = pin.length >= PIN_MIN && !busy;

  const press = (key: (typeof KEYS)[number]) => {
    if (key === 'del') setPin((p) => p.slice(0, -1));
    else if (key === 'ok') canSubmit && onSubmit(pin);
    else setPin((p) => (p.length < PIN_MAX ? p + key : p));
  };

  return (
    <View className="w-full max-w-[340px] gap-6 self-center">
      <View
        accessible
        accessibilityLabel={t('pin.entered', { count: pin.length })}
        className="h-6 flex-row items-center justify-center gap-4"
      >
        {Array.from({ length: Math.max(PIN_MIN, pin.length) }, (_, i) => (
          <View
            key={i}
            className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-brand' : 'border-2 border-line bg-card'}`}
          />
        ))}
      </View>
      <View className="flex-row flex-wrap justify-between gap-y-3">
        {KEYS.map((key) => {
          const isOk = key === 'ok';
          const disabled = isOk ? !canSubmit : busy;
          return (
            <Pressable
              key={key}
              testID={`pin-${key}`}
              accessibilityRole="button"
              accessibilityLabel={key === 'del' ? t('pin.delete') : isOk ? t('pin.ok') : key}
              accessibilityState={{ disabled: !!disabled }}
              disabled={disabled}
              onPress={() => press(key)}
              className={`h-[68px] w-[31%] items-center justify-center rounded-2xl active:opacity-70 ${
                isOk ? 'bg-brand' : 'border border-line bg-card'
              } ${disabled ? 'opacity-40' : ''}`}
            >
              {key === 'del' ? (
                <Ionicons name="backspace-outline" size={28} color={palette.fg} />
              ) : (
                <Text weight="bold" className={`text-2xl ${isOk ? 'text-white' : ''}`}>
                  {isOk ? t('pin.ok') : key}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
