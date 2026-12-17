// «إرجاع إلى مسودة» (owner, 2026-12-17: «a super admin only could bring it back from صادرة … this
// button is not appearing to any hr»), and the new-applicant form's «حفظ البيانات». Checked by source.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (file: string): string =>
  readFileSync(resolve(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

const PAGE = code('./pages/EvaluationBatchDetailPage.tsx');
const FORM = code('../applicants/components/ApplicantForm.tsx');

describe('«إرجاع إلى مسودة»', () => {
  it('is shown on an issued batch only to whoever holds the Super Admin key', () => {
    expect(PAGE).toContain("const mayReopen = can('evaluation.reopenIssued')");
    expect(PAGE).toMatch(/\{isIssued && mayReopen && \(/);
  });

  it('asks before it acts, and is said in both languages', () => {
    expect(PAGE).toMatch(/window\.confirm\(t\('batches\.reopen\.confirm'/);
    expect(translate('ar', 'batches.reopen.action')).toBe('إرجاع إلى مسودة');
    expect(translate('en', 'batches.reopen.action')).toBe('Return to draft');
  });
});

describe('the new-applicant form', () => {
  it('saves with «حفظ البيانات» / «Save data»', () => {
    expect(FORM).toContain("t('applicants.form.submitCreate')");
    expect(translate('ar', 'applicants.form.submitCreate')).toBe('حفظ البيانات');
    expect(translate('en', 'applicants.form.submitCreate')).toBe('Save data');
  });
});
