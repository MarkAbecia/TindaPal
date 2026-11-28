import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ComingSoon } from '@/components/ui';
import { useProfile } from '@/features/profile/api';

export default function Ulat() {
  const { t } = useTranslation();
  // UI only: report data itself is admin-only in RLS/the API
  if (useProfile().data?.role !== 'admin') return <Redirect href="/" />;
  return <ComingSoon icon="bar-chart-outline" title={t('reports.title')} phase={2} />;
}
