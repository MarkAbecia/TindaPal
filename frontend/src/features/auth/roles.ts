import type Ionicons from '@expo/vector-icons/Ionicons';

export type Role = 'admin' | 'encoder';

type Tab = {
  name: 'index' | 'paninda' | 'serbisyo' | 'utang' | 'ulat';
  titleKey: string;
  icon: keyof typeof Ionicons.glyphMap;
  adminOnly?: boolean;
};

/** Bottom tabs in order. The UI hides admin-only tabs; RLS and the API enforce the real limits. */
export const TABS: Tab[] = [
  { name: 'index', titleKey: 'sales.title', icon: 'cart-outline' },
  { name: 'paninda', titleKey: 'products.title', icon: 'cube-outline' },
  { name: 'serbisyo', titleKey: 'services.title', icon: 'phone-portrait-outline' },
  { name: 'utang', titleKey: 'utang.title', icon: 'book-outline' },
  { name: 'ulat', titleKey: 'reports.title', icon: 'bar-chart-outline', adminOnly: true },
];

export const canSeeTab = (tab: Tab, role: Role) => !tab.adminOnly || role === 'admin';
