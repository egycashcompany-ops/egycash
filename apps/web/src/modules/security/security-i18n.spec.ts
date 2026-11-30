// Every string the Security screens ask for must resolve in BOTH locales — `translate()` falls
// back to the key, so a missing translation is invisible to typecheck, lint and every render
// test. The same guard Compliance and Administrative Affairs have.
//
// Two halves. The SOURCE half is every literal `'security.…'` the module's own files hold. The
// VOCABULARY half is the keys built at runtime from a contracts enum — a status badge, a
// qualification, a military status — which no regex over the sources can see, because the source
// only ever holds the template.
//
// The education and military values deliberately resolve against the `applicants.*` keys: the
// enum is the same one, from the same contracts, and a second spelling of it in this module would
// be a second place for the two to drift apart.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EDUCATION_LEVELS,
  EMPLOYEE_STATUSES,
  MILITARY_STATUSES,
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
      [...readFileSync(file, 'utf8').matchAll(/'(security\.[a-zA-Z]+(?:\.[a-zA-Z]+)+)'/g)].map(
        (match) => match[1] as string,
      ),
    ),
  ),
];

/** Keys built from an enum at render time — invisible to the regex above. */
const VOCABULARY = [
  ...EMPLOYEE_STATUSES.map((status) => `security.employees.status.${status}`),
  ...EDUCATION_LEVELS.map((level) => `applicants.education.${level}`),
  ...MILITARY_STATUSES.map((status) => `applicants.military.${status}`),
];

describe('the Security screens speak both languages', () => {
  it('finds the strings it checks — a guard over nothing passes forever', () => {
    expect(literalKeys().length).toBeGreaterThan(15);
  });

  for (const locale of LOCALES) {
    it(`resolves every key it asks for in ${locale}`, () => {
      const missing = [...literalKeys(), ...VOCABULARY].filter(
        (key) => translate(locale, key) === key,
      );
      expect(missing).toEqual([]);
    });
  }
});
