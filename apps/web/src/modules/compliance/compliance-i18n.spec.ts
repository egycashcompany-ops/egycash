// Every string the Compliance pages ask for must resolve in BOTH locales — `translate()`
// falls back to the key, so a missing translation is invisible to typecheck, lint and every render
// test. Two halves, as Administrative Affairs' guard has: the vocabulary half, for the keys built
// from a contracts enum (a file's kind, an access action); and the source half, every literal
// `'compliance.…'` the module's sources hold.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  COMPLIANCE_ACCESS_ACTIONS,
  COMPLIANCE_CHOICE_FIELDS,
  COMPLIANCE_DOCUMENT_KINDS,
  COMPLIANCE_IMPORT_PROBLEMS,
  COMPLIANCE_LISTS,
  COMPLIANCE_LIST_FIELDS,
  ErrorCodes,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { errorMessage } from '../../shared/lib/errors';
import { ApiError } from '../../shared/lib/api-client';
import { fieldLabelKey } from './lib/negative-lists';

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
      [...readFileSync(file, 'utf8').matchAll(/'(compliance\.[a-zA-Z]+(?:\.[a-zA-Z]+)+)'/g)].map(
        (match) => match[1] as string,
      ),
    ),
  ),
];

const VOCABULARY = [
  ...COMPLIANCE_DOCUMENT_KINDS.map((kind) => `compliance.kind.${kind}`),
  ...COMPLIANCE_ACCESS_ACTIONS.map((action) => `compliance.seen.action.${action}`),
  ...COMPLIANCE_LISTS.flatMap((list) => [
    `compliance.lists.tab.${list}`,
    `compliance.lists.search.${list}`,
    ...COMPLIANCE_LIST_FIELDS[list].map((field) => fieldLabelKey(list, field)),
  ]),
  ...COMPLIANCE_CHOICE_FIELDS.map((field) => `compliance.lists.every.${field}`),
  ...['nationalId', 'publishedOn'].map((field) => `compliance.lists.hint.${field}`),
  ...COMPLIANCE_IMPORT_PROBLEMS.map((problem) => `compliance.import.problem.${problem}`),
  ...['rows', 'added', 'updated', 'unchanged', 'leftOut', 'missing', 'removed'].map(
    (count) => `compliance.import.count.${count}`,
  ),
];

describe('the Compliance pages speak both languages', () => {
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

    it(`words each of the module's refusals in ${locale}`, () => {
      for (const code of [
        ErrorCodes.COMPLIANCE_FOLDER_NAME_TAKEN,
        ErrorCodes.COMPLIANCE_VIEWER_INVALID,
        ErrorCodes.COMPLIANCE_FILE_CONTENT_MISMATCH,
        ErrorCodes.COMPLIANCE_ENTRY_DUPLICATE,
        ErrorCodes.COMPLIANCE_IMPORT_UNREADABLE,
      ]) {
        const said = errorMessage(new ApiError(code, 'raw server text', 422), locale);
        expect(said, code).not.toContain('raw server text');
        expect(said, code).not.toBe(code);
      }
    });
  }
});
