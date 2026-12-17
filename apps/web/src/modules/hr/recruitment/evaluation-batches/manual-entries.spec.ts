// «إضافة شخص للكشف» on the batch page, checked by source — the screen needs a live client, and what
// matters here is what it REFUSES to show:
//
//   1. «إضافة شخص للكشف», the popup and the remove buttons are for holders of
//      `securityCheck.addToList` only.
//   2. The card's eye button is for holders of `securityCheck.viewIdCard` only; the row itself
//      (name, job, masked ID) stays for everyone who can see the batch.
//   3. «السجل» is for either holder, or whoever reads the audit log anyway.
//   4. Every key it prints exists in both languages, and the audit screen names the three acts.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, type Locale } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { auditActionLabelKey } from '../../../system-admin/audit/lib/audit-labels';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (file: string): string =>
  readFileSync(resolve(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

const DETAIL = code('./pages/EvaluationBatchDetailPage.tsx');
const ACTIVITY = code('./components/ManualEntryActivity.tsx');
const DIALOG = code('./components/ManualEntryDialog.tsx');

describe('who sees what of the hand-added list', () => {
  it('offers adding and removing only to holders of securityCheck.addToList', () => {
    expect(DETAIL).toContain("const mayAddToList = can('securityCheck.addToList');");
    expect(DETAIL).toContain('{isSecurityCheck && !terminal && mayAddToList && (');
    expect(DETAIL).toContain('{!terminal && mayAddToList && (');
    // The popup is not even mounted for anyone else.
    expect(DETAIL.indexOf('{isSecurityCheck && !terminal && mayAddToList && (\n        <ManualEntryDialog')).toBeGreaterThan(-1);
  });

  it('shows the card button only to holders of securityCheck.viewIdCard — the row to everyone', () => {
    expect(DETAIL).toContain("const mayViewManualCard = can('securityCheck.viewIdCard');");
    expect(DETAIL).toContain('{e.cardFileId !== null && mayViewManualCard && (');
    // The row itself is not gated: name, job and the masked ID.
    expect(DETAIL).toContain("{e.nationalIdMasked || '—'}");
  });

  it('shows «السجل» to either holder or an audit reader, and looks again after each act', () => {
    expect(DETAIL).toContain("const seesManualActivity = mayAddToList || mayViewManualCard || can('auditLog.view');");
    expect(DETAIL).toContain('{isSecurityCheck && seesManualActivity && <ManualEntryActivity batchId={batch.id} />}');
    expect(ACTIVITY).toContain('<Timeline');
    expect(ACTIVITY).toContain('<ActorLink actor={row.actor} />');
    expect(DETAIL).toContain('.then(refreshManualActivity)');
  });
});

describe('the words', () => {
  it('exist in both languages', () => {
    const used = [...`${DETAIL}\n${ACTIVITY}\n${DIALOG}`.matchAll(/t\('(batches\.manual\.[a-zA-Z.]+)'/g)].map((m) => m[1] ?? '');
    const acts = ['added', 'removed', 'cardViewed'].map((act) => `batches.manual.activity.${act}`);
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of [...used, ...acts]) expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
    }
  });

  it('name the three audit acts on the audit screen', () => {
    for (const action of ['batchManualEntryAdded', 'batchManualEntryRemoved', 'batchManualEntryCardViewed'] as const) {
      expect(AUDIT_ACTIONS).toContain(action);
      for (const locale of ['ar', 'en'] as Locale[]) {
        expect(translate(locale, auditActionLabelKey(action))).not.toBe(auditActionLabelKey(action));
      }
    }
  });
});

describe('the manual entry job', () => {
  it('starts as «أخصائي» and stays editable', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./components/ManualEntryDialog.tsx', import.meta.url), 'utf8');
    expect(src).toContain("DEFAULT_MANUAL_POSITION = 'أخصائي'");
    expect(src).toMatch(/position: DEFAULT_MANUAL_POSITION/);
    expect(src).toMatch(/value=\{form\.position\}[^>]*onChange/);
  });
});
