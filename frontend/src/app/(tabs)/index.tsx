import { useTranslation } from 'react-i18next';

import { ComingSoon } from '@/components/ui';

export default function Benta() {
  const { t } = useTranslation();
  return <ComingSoon icon="cart-outline" title={t('sales.title')} phase={2} />;
}
