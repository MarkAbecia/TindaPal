import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from '@/locales/en.json';
import tl from '@/locales/tl.json';

export const LANGUAGES = ['en', 'tl'] as const;
export type Language = (typeof LANGUAGES)[number];

const STORAGE_KEY = 'tindapal.language';

/** Phone language -> app language. Tagalog/Filipino phones get Tagalog. */
export function deviceLanguage(): Language {
  const code = getLocales()[0]?.languageCode;
  return code === 'tl' || code === 'fil' ? 'tl' : 'en';
}

const i18n = createInstance();
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, tl: { translation: tl } },
  lng: deviceLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes
});

/** Last choice made on this phone (before anyone signs in), else the phone's language. */
export async function restoreLanguage(): Promise<void> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  if (saved === 'en' || saved === 'tl') await i18n.changeLanguage(saved);
}

export async function setLanguage(lang: Language): Promise<void> {
  await i18n.changeLanguage(lang);
  await AsyncStorage.setItem(STORAGE_KEY, lang);
}

export const currentLanguage = (): Language => (i18n.language === 'tl' ? 'tl' : 'en');

export default i18n;
