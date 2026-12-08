// The three questions vault settings asks, against gold's own confirms (VaultSettings.jsx:59,75,131):
// a vault delete took the plain «تأكيد» button, the floor delete said «حذف» in red, and the drawer
// regeneration said «توليد» in red. The port had asked all three through `window.confirm`, whose
// OK/Cancel says neither the word nor the danger.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { translate } from '../../../platform/localization/i18n';
import { vaultSettingsQuestions } from './GoldVaultSettingsPage';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

describe('vault settings confirm questions', () => {
  it('asks a vault delete with the default «تأكيد» button, not in red', () => {
    const q = vaultSettingsQuestions.deleteVault(ar, 'الخزينة الرئيسية');
    expect(q.message).toBe('حذف "الخزينة الرئيسية"؟');
    expect(q.confirmLabel).toBeUndefined();
    expect(q.danger).toBeUndefined();
  });

  it('asks a floor delete with a red «حذف»', () => {
    const q = vaultSettingsQuestions.deleteFloor(ar, 'الدور الأرضي');
    expect(q.message).toBe('حذف الدور "الدور الأرضي"؟');
    expect(q.confirmLabel).toBe('حذف');
    expect(q.danger).toBe(true);
  });

  it('asks a regeneration with a red «توليد»', () => {
    const q = vaultSettingsQuestions.regenerate(ar);
    expect(q.message).toBe('سيُعاد توليد الأدراج وتُحذف الحالية. متابعة؟');
    expect(q.confirmLabel).toBe('توليد');
    expect(q.danger).toBe(true);
  });

  it('no longer asks through the browser', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'GoldVaultSettingsPage.tsx'),
      'utf8',
    );
    expect(source).not.toMatch(/window\.confirm/u);
    expect(source).toMatch(/\{confirmElement\}/u);
  });
});
