// Every string senior management asks for must resolve in BOTH locales — `translate()` falls back to
// the key, so a missing translation is invisible to typecheck, lint and every render test. Two
// halves, as Compliance's guard has: the keys built from a contracts vocabulary, and every literal
// `'executive.…'` the module's sources hold.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  COMPANY_DEPARTMENTS,
  COMPANY_FIGURE_KEYS,
  EXECUTIVE_FOLLOW_UP_STATUSES,
  EXECUTIVE_FOLLOW_UP_VIEWS,
  EXECUTIVE_PERIODS,
  companyFigure,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';

const LOCALES: Locale[] = ['en', 'ar'];
const HERE = dirname(fileURLToPath(import.meta.url));

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.') ? [full] : [];
  });

const literalKeys = (): string[] => [
  ...new Set(
    sources(HERE).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/'(executive\.[a-zA-Z]+(?:\.[a-zA-Z]+)*)'/g)].map(
        (match) => match[1] as string,
      ),
    ),
  ),
];

const VOCABULARY = [
  ...COMPANY_FIGURE_KEYS.map((key) => `executive.figure.${key}`),
  ...COMPANY_FIGURE_KEYS.filter((key) => companyFigure(key).alert !== undefined).map(
    (key) => `executive.alert.${key}`,
  ),
  ...['hidden', 'unavailable'].map((state) => `executive.figure.${state}`),
  ...COMPANY_DEPARTMENTS.map((key) => `executive.department.${key}`),
  ...EXECUTIVE_PERIODS.flatMap((period) => [
    `executive.period.${period}`,
    `executive.before.${period}`,
    `executive.matrix.title.${period}`,
  ]),
  ...['critical', 'warn'].map((level) => `executive.level.${level}`),
  ...EXECUTIVE_FOLLOW_UP_VIEWS.map((view) => `executive.followUps.view.${view}`),
  ...EXECUTIVE_FOLLOW_UP_STATUSES.map((status) => `executive.followUp.status.${status}`),
  ...['approved', 'rejected'].map((decision) => `executive.decide.done.${decision}`),
  ...['all', 'requests', 'alerts'].map((tab) => `executive.decisions.tab.${tab}`),
  ...['appointment', 'followUp'].map((kind) => `executive.${kind}.deleted`),
  ...['figures', 'alerts', 'branches', 'decisions', 'appointments', 'followUps'].map(
    (section) => `executive.brief.${section}`,
  ),
];

describe('senior management speaks both languages', () => {
  it('finds the strings it checks — a guard over nothing passes forever', () => {
    expect(literalKeys().length).toBeGreaterThan(60);
  });

  for (const locale of LOCALES) {
    it(`resolves every key it asks for in ${locale}`, () => {
      const missing = [...literalKeys(), ...VOCABULARY].filter(
        (key) => translate(locale, key) === key,
      );
      expect(missing).toEqual([]);
    });

    it(`gives no two figures one name in ${locale}: they stand side by side with their numbers`, () => {
      const labels = COMPANY_FIGURE_KEYS.map((key) => translate(locale, `executive.figure.${key}`));
      expect(labels.filter((label, at) => labels.indexOf(label) !== at)).toEqual([]);
    });
  }

  it('keeps no string nobody asks for', () => {
    const catalogue = readFileSync(join(HERE, '../../platform/localization/i18n.ts'), 'utf8');
    const written = new Set(
      [...catalogue.matchAll(/^ {2}'(executive\.[^']+)':/gmu)].map((match) => match[1] as string),
    );
    const asked = new Set([...literalKeys(), ...VOCABULARY]);
    expect([...written].filter((key) => !asked.has(key))).toEqual([]);
  });
});
