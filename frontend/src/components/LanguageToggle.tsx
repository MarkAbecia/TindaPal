import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { currentLanguage, type Language, LANGUAGES, setLanguage } from '@/lib/i18n';

import { Text } from './ui';

/** EN | TL switch. `onChange` lets a signed-in screen also save the choice to the profile. */
export function LanguageToggle({ onChange }: { onChange?: (lang: Language) => void }) {
  'use no memo'; // React Compiler would cache currentLanguage() and show the old choice
  const { t } = useTranslation(); // re-renders on language change
  const active = currentLanguage();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.language')} className="flex-row rounded-full border-2 border-brand bg-card p-1">
      {LANGUAGES.map((lang) => {
        const selected = lang === active;
        return (
          <Pressable
            key={lang}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={lang === 'en' ? 'English' : 'Tagalog'}
            onPress={() => {
              void setLanguage(lang);
              onChange?.(lang);
            }}
            className={`min-h-[48px] min-w-[64px] items-center justify-center rounded-full px-4 ${selected ? 'bg-brand' : ''}`}
          >
            <Text weight="bold" className={`text-base ${selected ? 'text-white' : 'text-brand-ink'}`}>
              {lang.toUpperCase()}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
