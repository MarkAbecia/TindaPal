import AsyncStorage from '@react-native-async-storage/async-storage';
import { useColorScheme } from 'react-native';
import { create } from 'zustand';

import type { Scheme } from '@/lib/theme';

export type ThemeChoice = Scheme | 'system';
export const THEME_CHOICES: ThemeChoice[] = ['light', 'dark', 'system'];
const KEY = 'tindapal-theme';

/** Light by default (brief); saved on this phone only, like the language. */
export const useThemeChoice = create<{ choice: ThemeChoice }>(() => ({ choice: 'light' }));

export async function restoreTheme(): Promise<void> {
  const saved = await AsyncStorage.getItem(KEY);
  if (saved === 'dark' || saved === 'system') useThemeChoice.setState({ choice: saved });
}

export function setThemeChoice(choice: ThemeChoice) {
  useThemeChoice.setState({ choice });
  void AsyncStorage.setItem(KEY, choice);
}

/** The scheme to draw now. */
export function useScheme(): Scheme {
  const choice = useThemeChoice((s) => s.choice);
  const system = useColorScheme();
  return choice === 'system' ? (system === 'dark' ? 'dark' : 'light') : choice;
}
