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
  MARKETING_LINK_STATES,
  MARKETING_SERVICE_LINES,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { PLURAL_FORMS } from '../../shared/lib/plural';
import { MARKETING_LISTS } from './api/marketing-keys';

const LOCALES: Locale[] = ['en', 'ar'];
const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG = readFileSync(join(HERE, '../../platform/localization/i18n.ts'), 'utf8');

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
  // `shared/ui/RecordPapers.tsx` under `words="marketing.clients.papers"`.
  ...[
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
  ].map((word) => `marketing.clients.papers.${word}`),
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/u.test(entry.name) && !entry.name.includes('.spec.') ? [full] : [];
  });

/** Every literal `'marketing.…'`; the two that only begin a key are spelled out above. */
const literal = [
  ...new Set(
    sources(HERE).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/['"](marketing\.[a-zA-Z0-9_.]+)['"]/gu)].map(
        (m) => m[1] as string,
      ),
    ),
  ),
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
