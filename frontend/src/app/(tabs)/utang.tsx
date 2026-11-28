import { useTranslation } from 'react-i18next';

import { ComingSoon } from '@/components/ui';

export default function Utang() {
  const { t } = useTranslation();
  return <ComingSoon icon="book-outline" title={t('utang.title')} phase={3} />;
}
