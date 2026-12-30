// «اسم الشهرة» of a leader on the maintenances and the feedings (docs/12-planning/atm-crew-board.md §27).
// Every name below is invented.
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { AtmLeaderOptionDto } from '@ecms/contracts';
import { cellValue } from '../../../shared/lib/column-filter';
import { atmLeaderOptionsKey } from '../api/atm-queries';
import {
  leaderAliases,
  leaderNicknames,
  useLeaderFilterNote,
  withNickname,
} from './leader-nicknames';

const option = (name: string, code: string, nickname: string | null): AtmLeaderOptionDto => ({
  employeeId: `e${code}`,
  name,
  code,
  nickname,
});

describe('a leader’s name → what they are called', () => {
  it('names only those who have a nickname', () => {
    const known = leaderNicknames([
      option('قائد تجريبي أول', '9900001', 'أبو علي'),
      option('قائد تجريبي ثان', '9900002', null),
    ]);
    expect([...known]).toEqual([['قائد تجريبي أول', 'أبو علي']]);
  });

  it('two people of one name: both nicknames, each once — the name alone does not say which', () => {
    const known = leaderNicknames([
      option('قائد تجريبي أول', '9900001', 'أبو علي'),
      option('قائد تجريبي أول', '9900002', 'الريس'),
      option('قائد تجريبي أول', '9900003', 'الريس'),
    ]);
    expect(known.get('قائد تجريبي أول')).toBe('أبو علي، الريس');
  });

  it('is keyed as a column filter knows the cell', () => {
    const typed = '  قائد   تجريبي  ';
    expect(leaderNicknames([option(typed, '9900001', 'أبو علي')]).get(cellValue(typed))).toBe(
      'أبو علي',
    );
  });

  it('an answer from before the field names nobody', () => {
    const old = { employeeId: 'e1', name: 'قائد تجريبي', code: '9900001' } as AtmLeaderOptionDto;
    expect(leaderNicknames([old]).size).toBe(0);
  });
});

describe('the short names a leader’s box takes for the name', () => {
  it('two people of one name: each nickname on its own, not the two joined', () => {
    const people = [
      option('قائد تجريبي أول', '9900001', 'أبو علي'),
      option('قائد تجريبي أول', '9900002', 'الريس'),
      option('قائد تجريبي ثان', '9900003', null),
    ];
    expect(leaderAliases(people, 'قائد تجريبي أول')).toEqual(['أبو علي', 'الريس']);
    expect(leaderAliases(people, 'قائد تجريبي ثان')).toEqual([]);
  });
});

describe('a name as a picker shows it', () => {
  it('«name — nickname», or the name alone', () => {
    expect(withNickname('قائد تجريبي', 'أبو علي')).toBe('قائد تجريبي — أبو علي');
    expect(withNickname('قائد تجريبي', null)).toBe('قائد تجريبي');
    expect(withNickname('قائد تجريبي', undefined)).toBe('قائد تجريبي');
  });
});

describe('the four tables’ column filters', () => {
  const noteWith = (people: readonly AtmLeaderOptionDto[] | undefined) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    if (people !== undefined) client.setQueryData(atmLeaderOptionsKey(), people);
    let note: ReturnType<typeof useLeaderFilterNote> | undefined;
    const Probe = (): null => {
      note = useLeaderFilterNote();
      return null;
    };
    renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)));
    if (note === undefined) throw new Error('the hook did not render');
    return note;
  };

  it('«القائد» says each name’s nickname; no other column says anything', () => {
    const note = noteWith([option('قائد تجريبي', '9900001', 'أبو علي')]);
    expect(note('leader', 'قائد تجريبي')).toBe('أبو علي');
    expect(note('leader', 'قائد آخر')).toBeNull();
    expect(note('code', 'قائد تجريبي')).toBeNull();
  });

  it('says nothing until the list is in hand', () => {
    expect(noteWith(undefined)('leader', 'قائد تجريبي')).toBeNull();
  });

  it('is one function until the answer changes, and the read is asked again while a page is open', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./leader-nicknames.ts', import.meta.url)),
      'utf8',
    );
    expect(source).toContain('useAtmLeaderOptions(true, NOTES_REFRESH_MS)');
    expect(source).toContain('}, [options.data]);');
  });

  it.each([
    'MaintenancePage',
    'ReplenishmentsPage',
    'MaintenanceDonePage',
    'ReplenishmentsDonePage',
  ])('%s hands it to its filters', (page) => {
    const source = readFileSync(
      fileURLToPath(new URL(`../pages/${page}.tsx`, import.meta.url)),
      'utf8',
    );
    expect(source).toContain('const leaderNote = useLeaderFilterNote();');
    expect(source).toContain('note: leaderNote,');
  });
});
