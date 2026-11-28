import { useTranslation } from 'react-i18next';

import { ComingSoon } from '@/components/ui';

export default function Serbisyo() {
  const { t } = useTranslation();
  return <ComingSoon icon="phone-portrait-outline" title={t('services.title')} phase={3} />;
}
