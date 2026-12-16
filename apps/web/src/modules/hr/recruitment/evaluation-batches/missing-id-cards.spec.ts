// «بيانات ناقصة» on a security check also names whoever has no National-ID card on file, with a
// button that uploads one to their folder (owner, 2026-12-16: «if someone dont have id card put it
// here too … submitted to his folder and being fixed»). Checked by source, as the other batch
// screens are: what matters is which route it reads, which upload it uses, and the words it shows.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(resolve(HERE, file), 'utf8');
const code = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

const PAGE = code(read('./pages/EvaluationBatchDetailPage.tsx'));
const API = code(read('./api/evaluation-batch-api.ts'));
const QUERIES = code(read('./api/evaluation-batch-queries.ts'));
const REPLACE = code(read('../applicants/components/card-replace.tsx'));

describe('who has no ID card', () => {
  it('is asked of the server, and only on a security check', () => {
    expect(API).toContain('`/hr/evaluation-batches/${id}/missing-cards`');
    expect(QUERIES).toContain("[MODULE, FEATURE, id, 'missingCards']");
    expect(PAGE).toContain('useBatchMissingCards(id, isSecurityCheck)');
  });

  it('puts them in «بيانات ناقصة», beside those with no address or mother’s name', () => {
    expect(PAGE).toMatch(/noIdCard: noCard\.has\(i\.applicantId\)/);
    expect(PAGE).toMatch(/r\.noAddress \|\| r\.noMother \|\| r\.noIdCard/);
    expect(PAGE).toContain("t('batches.incomplete.noIdCard')");
  });
});

describe('uploading the card from there', () => {
  it('files it as the front in the applicant’s folder, through HR’s card upload', () => {
    expect(PAGE).toContain('<ReplaceCardInput');
    expect(PAGE).toContain('side="front"');
    expect(REPLACE).toContain('await staffReplaceCard(applicantId, side, file)');
  });

  it('is offered only to whoever may file a card, and the list is asked again once it is saved', () => {
    expect(PAGE).toContain('<Can permission="applicantDocument.review">');
    expect(PAGE).toContain('onDone={refreshMissingCards}');
    expect(QUERIES).toContain('qc.invalidateQueries({ queryKey: missingCardsKey(id) })');
  });

  it('says it was saved and will be cut, not that an old photo was kept', () => {
    expect(PAGE).toContain("doneMessage={t('batches.incomplete.idCardUploaded')}");
    expect(REPLACE).toContain("doneMessage ?? t('applicants.idCard.replace.done')");
  });
});

describe('every word it shows', () => {
  it.each([
    'batches.incomplete.noIdCard',
    'batches.incomplete.uploadIdCard',
    'batches.incomplete.idCardUploaded',
  ])('%s exists in both languages', (key) => {
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, key), `${key} ${locale}`).not.toBe(key);
    }
  });
});
