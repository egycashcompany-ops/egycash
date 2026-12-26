// Every string the Marketing and Contracts screens ask for must resolve in BOTH locales, as
// `administration-i18n.spec.ts` holds: `translate()` answers a missing key with the key itself, which
// typecheck, lint and a render test all pass. One half holds the words picked by a template key, one
// scans the sources for every literal key, and the last finds a word the catalog keeps and nothing asks.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_KINDS,
  CLIENT_SOURCES,
  MARKETING_AGREEMENT_ACTS,
  MARKETING_AGREEMENT_STATUSES,
  MARKETING_ANNEX_KINDS,
  MARKETING_CONTRACT_STANDINGS,
  MARKETING_LINK_STATES,
  MARKETING_PRICE_PROBLEMS,
  MARKETING_RENEWAL_MODES,
  MARKETING_SERVICE_LINES,
  MARKETING_UNPRICED_REASONS,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { PLURAL_FORMS } from '../../shared/lib/plural';
import { MARKETING_LISTS } from './api/marketing-keys';
import { actWordKey } from './lib/agreement-view';
import { LINE_FIELDS } from './lib/price-forms';

const LOCALES: Locale[] = ['en', 'ar'];
const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG = readFileSync(join(HERE, '../../platform/localization/i18n.ts'), 'utf8');

/** What `shared/ui/RecordPapers.tsx` and `usePaperKinds` ask for under the `words` a card gives them. */
const PAPER_WORDS = [
  'title',
  'caption',
  'add',
  'added',
  'empty',
  'full',
  'kind',
  'label',
  'labelHint',
  'file',
  'fileHint',
  'wrongType',
  'open',
  'openNewTab',
  'remove',
  'removeBody',
  'removed',
  'stillScanning',
  'loadFailed',
  'scan.pending',
  'scan.blocked',
  'scan.unavailable',
  'size.kb',
  'size.mb',
  'kindsFailed',
  'noKinds',
] as const;

/** Keys asked for through a template, or by the shared pieces under a prefix this module gives. */
const PICKED: readonly string[] = [
  ...CLIENT_KINDS.map((kind) => `marketing.kinds.${kind}`),
  ...CLIENT_SOURCES.map((source) => `marketing.sources.${source}`),
  ...MARKETING_SERVICE_LINES.map((line) => `marketing.lines.${line}`),
  ...MARKETING_LINK_STATES.filter((state) => state !== 'linked').map(
    (state) => `marketing.clients.links.state.${state}`,
  ),
  ...MARKETING_LISTS.flatMap((list) => [
    `marketing.setup.tab.${list}`,
    ...['add', 'edit', 'created', 'updated', 'empty'].map(
      (word) => `marketing.setup.${list}.${word}`,
    ),
  ]),
  ...['register', 'linking'].map((tab) => `marketing.clients.tab.${tab}`),
  ...['unset', 'unsaved', 'saved', 'leaveBody'].flatMap((counted) =>
    PLURAL_FORMS.map((form) => `marketing.branchAreas.${counted}.${form}`),
  ),
  ...['moved', 'gone', 'retired'].map((why) => `marketing.branchAreas.refused.${why}`),
  ...['clients', 'agreements'].flatMap((owner) =>
    PAPER_WORDS.map((word) => `marketing.${owner}.papers.${word}`),
  ),
  // Contracts and annexes.
  ...MARKETING_AGREEMENT_STATUSES.map((status) => `marketing.agreements.status.${status}`),
  ...MARKETING_CONTRACT_STANDINGS.map((standing) => `marketing.agreements.standing.${standing}`),
  ...MARKETING_RENEWAL_MODES.map((mode) => `marketing.agreements.renewal.${mode}`),
  ...MARKETING_AGREEMENT_ACTS.flatMap((act) =>
    (['contract', 'annex'] as const).map((kind) => actWordKey(act, kind)),
  ),
  ...['submit', 'delete'].map((act) => `marketing.agreements.confirm.${act}.annexPlain`),
  ...['pricesIncomplete', 'pricesIncompleteHere'].map(
    (why) => `marketing.agreements.refusals.${why}`,
  ),
  ...['submit', 'withdraw', 'reopen', 'delete', 'sign', 'register'].flatMap((act) => [
    `marketing.agreements.done.${act}`,
    ...['contract', 'annex'].map((kind) => `marketing.agreements.confirm.${act}.${kind}`),
  ]),
  ...['approved', 'rejected'].map((decision) => `marketing.agreements.done.${decision}`),
  ...['rejected', 'withdrawn', 'reopened'].map((end) => `marketing.agreements.rounds.${end}`),
  ...['noChain', 'emptyStep', 'onlySubmitter'].map(
    (why) => `marketing.agreements.refusals.chain.${why}`,
  ),
  ...['ownSubmission', 'decidedAnotherStep', 'notYourStep'].map(
    (why) => `marketing.agreements.refusals.decision.${why}`,
  ),
  ...['closed', 'afterLastDay', 'contractNotRegistered'].map(
    (why) => `marketing.agreements.refusals.registration.${why}`,
  ),
  ...[
    'endsOn.required',
    'endsOn.beforeStart',
    'termMonths.required',
    'effectiveFrom.beforeContract',
    'effectiveFrom.afterLastDay',
    'effectiveFrom.afterEnd',
    'newEndsOn.required',
    'newEndsOn.beforeStart',
    'terminatedOn.beforeContract',
    'terminatedOn.afterEnd',
    'signedOn.inFuture',
  ].map((day) => `marketing.agreements.days.${day}`),
  ...['months', 'days'].flatMap((counted) =>
    PLURAL_FORMS.map((form) => `marketing.contracts.${counted}.${form}`),
  ),
  ...['renewalNote', 'paymentTerms', 'penalties', 'notes'].map(
    (field) => `marketing.contracts.fields.${field}`,
  ),
  ...['termMonths', 'noticeDays', 'increase', 'vat'].map(
    (field) => `marketing.contracts.errors.${field}`,
  ),
  ...MARKETING_ANNEX_KINDS.flatMap((kind) => [
    `marketing.annexes.kinds.${kind}`,
    `marketing.annexes.kindHints.${kind}`,
  ]),
  // Prices.
  ...['units', 'firstUnits', 'cartons'].flatMap((counted) =>
    PLURAL_FORMS.map((form) => `marketing.prices.${counted}.${form}`),
  ),
  ...['measure', 'size', 'currencies', 'fraction'].map(
    (column) => `marketing.prices.columns.${column}`,
  ),
  ...['whole', 'exact'].map((how) => `marketing.prices.fraction.${how}`),
  ...['none', 'each', 'firstThenEach'].map((charge) => `marketing.prices.row.charges.${charge}`),
  ...LINE_FIELDS.map((field) => `marketing.prices.row.${field}`),
  ...['unit', 'row'].flatMap((what) => [
    `marketing.prices.remove.${what}`,
    `marketing.prices.remove.${what}Body`,
  ]),
  ...['merged', 'changed', 'closed'].map((notice) => `marketing.prices.${notice}`),
  ...[...MARKETING_PRICE_PROBLEMS, 'linesMeetInRow', 'serviceGone'].map(
    (problem) => `marketing.prices.problems.${problem}`,
  ),
  ...MARKETING_UNPRICED_REASONS.map((reason) => `marketing.prices.trial.unpriced.${reason}`),
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/u.test(entry.name) && !entry.name.includes('.spec.') ? [full] : [];
  });

/** `marketing.…` keys a source spells out: whole, or after a prefix the file names once (`${P}.title`). */
const spelled = (source: string): string[] => {
  const prefixes = new Map(
    [...source.matchAll(/const ([A-Z]+) = '(marketing\.[a-zA-Z.]+)'/gu)].map((m) => [m[1], m[2]]),
  );
  const whole = [
    ...source.matchAll(/(?<!const [A-Z]+ = )['"](marketing\.[a-zA-Z0-9_.]+)['"]/gu),
  ].map((m) => m[1] as string);
  const under = [...source.matchAll(/`\$\{([A-Z]+)\}\.([a-zA-Z0-9_.]+)`/gu)].flatMap((m) =>
    prefixes.has(m[1]) ? [`${prefixes.get(m[1]) ?? ''}.${m[2] ?? ''}`] : [],
  );
  return [...whole, ...under];
};

/** Every key spelled out; the ones that only begin a picked key are in `PICKED` in full. */
const literal = [
  ...new Set(sources(HERE).flatMap((file) => spelled(readFileSync(file, 'utf8')))),
].filter((key) => !PICKED.some((picked) => picked.startsWith(`${key}.`)));

describe('the module’s words', () => {
  it('finds the keys its sources name', () => {
    expect(literal.length).toBeGreaterThan(80);
  });

  it.each(LOCALES)('all resolve — %s', (locale) => {
    const missing = [...PICKED, ...literal].filter((key) => {
      const label = translate(locale, key);
      return label === key || label.trim() === '';
    });
    expect(missing).toEqual([]);
  });

  it('are all asked for: the catalog keeps none that no screen shows', () => {
    const asked = new Set([...PICKED, ...literal]);
    const kept = [...CATALOG.matchAll(/^ {2}'(marketing\.[^']+)':/gmu)].map((m) => m[1] as string);
    expect(kept).toHaveLength(new Set(kept).size * LOCALES.length);
    expect([...new Set(kept)].filter((key) => !asked.has(key))).toEqual([]);
  });
});
