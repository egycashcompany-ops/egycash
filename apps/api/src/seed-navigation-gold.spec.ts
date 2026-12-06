// The Gold Vault sidebar, checked against the standalone gold system it was ported from.
//
// The owner's rule for the port is that the gold screens look and behave exactly as the old system
// did. Its menu (gold/frontend/src/components/Sidebar.jsx) is the reference: the same rows, under
// the same names, in the same order, less the four surfaces ECMS owns (users, roles, branches, the
// audit log) and the supervisors list the ECMS directory replaced.
import { describe, expect, it } from 'vitest';
import { NAVIGATION_CATALOG } from './seed-navigation';

const gold = NAVIGATION_CATALOG.find((category) => category.en === 'Gold Vault');

describe('the Gold Vault navigation rows', () => {
  it('lists the old sidebar’s screens, in its order, under its names', () => {
    expect(gold?.apps.map((app) => [app.route, app.ar])).toEqual([
      ['/gold', 'لوحة التحكم'],
      ['/gold/vaults', 'الخزائن'],
      ['/gold/vault-settings', 'إعدادات الخزائن'],
      ['/gold/bars', 'السبائك'],
      ['/gold/receiving', 'الدخول'],
      ['/gold/delivery', 'الخروج'],
      ['/gold/transfers', 'التحويلات'],
      ['/gold/keys', 'المفاتيح'],
      ['/gold/companies', 'الشركات والصناديق'],
      ['/gold/representatives', 'المندوبون'],
      // «بوابة العملاء» came BEFORE «التقارير» in the old menu.
      ['/gold/portal-accounts', 'بوابة العملاء'],
      ['/gold/reports', 'التقارير'],
    ]);
  });

  it('carries a live installation from the five names it shipped under, and only those', () => {
    // `previousName` renames a stored row only while it still wears that exact name, so these are
    // the names the port first shipped — the page titles — and nothing else is touched.
    const renamed = Object.fromEntries(
      (gold?.apps ?? [])
        .filter((app) => app.previousName !== undefined)
        .map((app) => [app.route, app.previousName]),
    );
    expect(renamed).toEqual({
      '/gold/receiving': { en: 'Receiving', ar: 'عمليات الدخول' },
      '/gold/delivery': { en: 'Delivery', ar: 'عمليات الخروج' },
      '/gold/transfers': { en: 'Transfers', ar: 'عمليات التحويل' },
      '/gold/portal-accounts': { en: 'Portal Accounts', ar: 'حسابات بوابة العملاء' },
      '/gold/reports': { en: 'Vault Reports', ar: 'تقارير الخزينة' },
    });
    // The English names had no counterpart in the Arabic-only original, and stay as shipped.
    for (const app of gold?.apps ?? []) {
      if (app.previousName !== undefined) expect(app.previousName.en).toBe(app.en);
    }
  });
});
