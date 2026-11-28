import { useTranslation } from 'react-i18next';

import { ComingSoon } from '@/components/ui';

export default function Paninda() {
  const { t } = useTranslation();
  return <ComingSoon icon="cube-outline" title={t('products.title')} phase={2} />;
}
