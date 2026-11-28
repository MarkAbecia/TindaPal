import { canSeeTab, TABS } from './roles';

const visible = (role: 'admin' | 'encoder') => TABS.filter((t) => canSeeTab(t, role)).map((t) => t.name);

describe('tabs per role', () => {
  it('admin sees Benta, Paninda, Serbisyo, Utang, Ulat', () => {
    expect(visible('admin')).toEqual(['index', 'paninda', 'serbisyo', 'utang', 'ulat']);
  });

  it('encoder sees the same minus Ulat', () => {
    expect(visible('encoder')).toEqual(['index', 'paninda', 'serbisyo', 'utang']);
  });
});
