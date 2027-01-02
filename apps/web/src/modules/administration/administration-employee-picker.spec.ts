// Who the people box finds (design §7.8, OD-10 A; IT's `it-employee-picker.spec.ts` shape): the people
// who work here today, through the module's OWN endpoint under the keys of the document it is asked for —
// never HR's list under `employee.view`, never IT's — and opened by exactly the keys that endpoint admits
// for that document.
//
// The first half is proven against the request that actually leaves the browser; the second is
// source-level, because that is the shape of the rule: a box that quietly starts asking another
// module's people renders perfectly well.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMINISTRATION_PEOPLE_DOCUMENTS } from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import type * as PeopleApiModule from './api/people-api';
import { PEOPLE_KEYS, pickerLabel } from './components/EmployeePicker';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Source with comments stripped: a rule about the code must not be satisfied — or broken — by prose. */
const code = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');

describe('the people’s search — the module’s own endpoint, the employed only', () => {
  let api: typeof PeopleApiModule;
  const asked: URL[] = [];

  beforeEach(async () => {
    asked.length = 0;
    vi.resetModules();
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      asked.push(new URL(String(input)));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: { page: 1, pageSize: 8, totalItems: 0, totalPages: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    api = await import('./api/people-api');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks `/administration/people` for its document, what was typed and a page of eight — and no status', async () => {
    await api.searchPeople('stockIssue', 'سامح');

    expect(asked).toHaveLength(1);
    // Whose keys bound the answer: a storekeeper's for a recipient reach no keeper's people, nor back.
    expect(asked[0]?.searchParams.get('for')).toBe('stockIssue');
    // The module's endpoint under its own keys: HR's `/hr/employees` would demand `employee.view`,
    // the whole HR file, of a storekeeper who only needs a name.
    expect(asked[0]?.pathname).toMatch(/\/administration\/people$/u);
    expect(asked[0]?.searchParams.get('search')).toBe('سامح');
    expect(asked[0]?.searchParams.get('pageSize')).toBe('8');
    // The endpoint offers the employed only and takes no status: nobody named anew has left.
    expect([...(asked[0]?.searchParams.keys() ?? [])].sort()).toEqual([
      'for',
      'pageSize',
      'search',
    ]);
  });
});

describe('who may open the box', () => {
  it('is exactly who the endpoint admits for the document — its keys, as the server lists them', () => {
    const server = readFileSync(
      resolve(HERE, '../../../../api/src/modules/administration/people/people.service.ts'),
      'utf8',
    );
    const table = /const PEOPLE_KEYS[^=]*= \{([^}]*)\}/u.exec(server)?.[1] ?? '';
    const keys = Object.fromEntries(
      [...table.matchAll(/(\w+): \[([^\]]*)\]/gu)].map(([, of = '', list = '']) => [
        of,
        [...list.matchAll(/'([^']+)'/gu)].map((m) => m[1]),
      ]),
    );
    expect(Object.keys(keys).sort()).toEqual([...ADMINISTRATION_PEOPLE_DOCUMENTS].sort());
    expect(PEOPLE_KEYS).toEqual(keys);
  });

  it('says so to anybody else rather than searching into a 403', () => {
    // The module's reference picker draws the box (P2 re-detail §9.4): it says no access in a
    // sentence and asks nothing then. The keeper box hands it who may open it, its search and its
    // words.
    const picker = code('components/ReferencePicker.tsx');
    expect(picker).toContain('if (!allowed)');
    expect(picker).toContain('t(texts.noAccess)');
    expect(picker).toContain('useSearch(search, allowed && typed)');
    const keeper = code('components/EmployeePicker.tsx');
    expect(keeper).toContain('const allowed = PEOPLE_KEYS[of].some(');
    expect(keeper).toContain('allowed={allowed}');
    expect(keeper).toContain('useSearch={SEARCHES[of]}');
    expect(keeper).toContain("noAccess: 'administration.people.noAccess'");
    // The words of whoever a stock document names call nobody a keeper (P6.W3b).
    expect(keeper).toContain('...WORDS[of],');
    for (const locale of ['ar', 'en'] as const) {
      for (const word of ['noAccess', 'noAccessDocument', 'clearPick', 'clearName']) {
        expect(
          /أمين|keeper/iu.test(translate(locale, `administration.people.${word}`)),
          `${locale} ${word}`,
        ).toBe(['noAccess', 'clearPick'].includes(word));
      }
    }
  });

  it('labels a pick with the name and the code, as the chip and the register show it', () => {
    expect(pickerLabel({ fullNameAr: 'سامح عادل منير', code: '9910052' })).toBe(
      'سامح عادل منير (9910052)',
    );
  });
});

/** Every module source file, relative to the module. */
const sources = (dir = HERE): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/u.test(entry.name) &&
      !entry.name.includes('.spec.') &&
      !entry.name.includes('fixtures')
      ? [relative(HERE, full)]
      : [];
  });

describe('the people the module names', () => {
  it('are read through the module’s people endpoint alone — never another module’s', () => {
    for (const file of sources()) {
      const source = code(file);
      expect(source, file).not.toMatch(/\/hr\/employees|\/it\/people|modules\/(?:hr|it)\//u);
    }
    expect(code('api/people-api.ts')).toContain('/administration/people');
  });

  it('are named as a store’s keeper in its form, and in their editors as whoever takes a stock issue’s goods, or brings them back (P6.W3b, P6.W4b)', () => {
    const users = sources().flatMap((file) =>
      [...code(file).matchAll(/<EmployeePicker\b[^>]*?\bof="(\w+)"/gu)].map((m) => [file, m[1]]),
    );
    expect(users.sort()).toEqual([
      ['components/WarehouseFormDialog.tsx', 'warehouse'],
      ['pages/StockIssueEditorPage.tsx', 'stockIssue'],
      ['pages/StockReturnEditorPage.tsx', 'stockReturn'],
    ]);
    // None is drawn without the document it is for.
    for (const file of sources()) {
      const boxes = code(file).match(/<EmployeePicker\b/gu)?.length ?? 0;
      expect(
        users.filter(([user]) => user === file),
        file,
      ).toHaveLength(boxes);
    }
  });
});
