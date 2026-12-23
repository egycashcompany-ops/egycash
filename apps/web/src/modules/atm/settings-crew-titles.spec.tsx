// «طاقم الصراف الآلي — الوظائف» on /atm/settings (docs/12-planning/atm-crew-board.md §21, RT-1–RT-3).
// The owner (2026-12-08): «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع
// يظهر فى شاشة», the titles «أعلّم عليها في الإعدادات». Rendered from a pre-filled query cache, as the
// leader card is pinned (settings-leaders.spec.tsx). It pins:
//   · the options are HR's active job titles (`useJobTitleReferenceOptions`), each named by its name
//     in the locale and sorted by the Arabic name, as HR's own job-title filter lists them; a stored
//     title retired since follows, tagged «موقوفة» or «غير موجودة», a nameless one «وظيفة غير معروفة»;
//   · the states: loading while either read is on its way, the first failed read's error;
//   · the empty line while nothing is ticked; the count and «استخدام موظفي قائمة القائد» only while
//     titles are stored; «حفظ» held while nothing changed;
//   · a save sends the ticked ids and stales the ATM board and the roles screen; the reset sends `[]`.
//
// Every id and name below is synthetic.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AtmCrewJobTitlesDto,
  type Locale,
  type MeDto,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { CrewJobTitlesCard, crewJobTitleOptions } from './components/settings/CrewJobTitlesCard';
import { atmCrewJobTitlesKey, useSaveAtmCrewJobTitles } from './api/settings-queries';
import type * as SettingsApiModule from './api/settings-api';

const t = (key: string, params?: Record<string, string | number>, locale: Locale = 'ar'): string =>
  translate(locale, key, params);

const JOB_TITLES_KEY = ['organization', 'job-titles', 'reference-options'];

const T_DRIVER = '650000000000000000000401';
const T_LEADER = '650000000000000000000402';
const T_OTHER = '650000000000000000000403';
const T_OFF = '650000000000000000000404';
const T_GONE = '650000000000000000000405';
const T_NONE = '650000000000000000000406';

const title = (id: string, ar: string, en: string): OrgUnitOptionDto => ({
  id,
  code: id.slice(-3),
  name: { ar, en },
  parentId: null,
  catalogId: null,
});

// HR's order is by code; the card sorts by the Arabic name.
const ACTIVE: OrgUnitOptionDto[] = [
  title(T_OTHER, 'وظيفة تجريبية جيم', 'SYN title C'),
  title(T_DRIVER, 'وظيفة تجريبية ألف', 'SYN title A'),
  title(T_LEADER, 'وظيفة تجريبية باء', 'SYN title B'),
];

const NOTHING: AtmCrewJobTitlesDto = { jobTitleIds: [], retired: [], employees: 0 };
const TICKED: AtmCrewJobTitlesDto = {
  jobTitleIds: [T_DRIVER, T_OFF, T_GONE, T_NONE],
  retired: [
    { id: T_OFF, name: { ar: 'وظيفة موقوفة تجريبية', en: 'SYN inactive' }, status: 'inactive' },
    { id: T_GONE, name: { ar: 'وظيفة محذوفة تجريبية', en: 'SYN deleted' }, status: 'missing' },
    { id: T_NONE, name: null, status: 'missing' },
  ],
  employees: 7,
};

const saved = vi.hoisted(() => ({ bodies: [] as unknown[] }));
vi.mock('./api/settings-api', async () => {
  const actual = await vi.importActual<typeof SettingsApiModule>('./api/settings-api');
  return {
    ...actual,
    saveCrewJobTitles: (body: unknown): Promise<AtmCrewJobTitlesDto> => {
      saved.bodies.push(body);
      return Promise.resolve(TICKED);
    },
  };
});

afterEach(() => {
  vi.resetAllMocks().restoreAllMocks();
  saved.bodies = [];
});

const store = (locale: Locale = 'ar') =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: {
        me: { id: 'u1', permissions: { 'atmSettings.manage': 'organization' } } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

const render = (node: ReactNode, qc: QueryClient, locale: Locale = 'ar'): string =>
  renderToStaticMarkup(
    <Provider store={store(locale)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/atm/settings']}>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );

type Seed<T> = T | Error | undefined;

const cardWith = (dto: Seed<AtmCrewJobTitlesDto>, titles: Seed<OrgUnitOptionDto[]>) => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, retryOnMount: false } },
  });
  const seed = (queryKey: readonly unknown[], value: Seed<unknown>): void => {
    if (value === undefined) return;
    if (value instanceof Error) {
      // A first read that failed: the query holds the error and no data.
      qc.getQueryCache()
        .build(qc, { queryKey })
        .setState({ status: 'error', error: value, fetchStatus: 'idle', errorUpdateCount: 1 });
    } else qc.setQueryData(queryKey, value);
  };
  seed(atmCrewJobTitlesKey(), dto);
  seed(JOB_TITLES_KEY, titles);
  return render(<CrewJobTitlesCard />, qc);
};

/** One button's opening tag, by the action it carries. */
const buttonOf = (html: string, action: string): string =>
  new RegExp(`<button[^>]*data-crew-titles-action="${action}"[^>]*>`).exec(html)?.[0] ?? '';

describe('the options — HR’s active job titles, then the stored retired ones', () => {
  it('each named in the locale, sorted by the Arabic name, as HR’s own filter lists them', () => {
    const options = crewJobTitleOptions(ACTIVE, [], 'ar', (key) => t(key));
    expect(options.map((option) => option.value)).toEqual([T_DRIVER, T_LEADER, T_OTHER]);
    expect(options.map((option) => option.label)).toEqual([
      'وظيفة تجريبية ألف',
      'وظيفة تجريبية باء',
      'وظيفة تجريبية جيم',
    ]);
    // English names, the same Arabic order.
    expect(
      crewJobTitleOptions(ACTIVE, [], 'en', (key) => t(key, undefined, 'en')).map((o) => o.label),
    ).toEqual(['SYN title A', 'SYN title B', 'SYN title C']);
  });

  it('a stored retired title follows, tagged; a nameless one is «وظيفة غير معروفة»', () => {
    const options = crewJobTitleOptions(ACTIVE, TICKED.retired, 'ar', (key) => t(key));
    expect(options.map((option) => option.value)).toEqual([
      T_DRIVER,
      T_LEADER,
      T_OTHER,
      T_OFF,
      T_GONE,
      T_NONE,
    ]);
    const byId = new Map(options.map((option) => [option.value, option]));
    expect(byId.get(T_OFF)?.label).toBe('وظيفة موقوفة تجريبية');
    expect(renderToStaticMarkup(<>{byId.get(T_OFF)?.tag}</>)).toContain(
      t('atm.settings.crewTitles.inactive'),
    );
    expect(byId.get(T_GONE)?.label).toBe('وظيفة محذوفة تجريبية');
    expect(renderToStaticMarkup(<>{byId.get(T_GONE)?.tag}</>)).toContain(
      t('atm.settings.crewTitles.missing'),
    );
    expect(byId.get(T_NONE)?.label).toBe(t('atm.settings.crewTitles.unknown'));
    expect(byId.get(T_DRIVER)?.tag).toBeUndefined();
  });

  it('compares the ids as the server answers them, lower case — the card changes no case', () => {
    const upper = [title(T_DRIVER.toUpperCase(), 'وظيفة تجريبية ألف', 'SYN title A')];
    expect(crewJobTitleOptions(upper, [], 'ar', (key) => t(key))[0]?.value).toBe(T_DRIVER);
  });
});

describe('«طاقم الصراف الآلي — الوظائف» on /atm/settings', () => {
  it('waits for both reads', () => {
    expect(cardWith(undefined, ACTIVE)).toContain(t('common.loading'));
    expect(cardWith(NOTHING, undefined)).toContain(t('common.loading'));
  });

  it('either read failed: its error, with a retry, and no list', () => {
    for (const [dto, titles] of [
      [new Error('SYN settings down'), ACTIVE],
      [NOTHING, new Error('SYN titles down')],
    ] as const) {
      const html = cardWith(dto, titles);
      expect(html).toContain(t('common.retry'));
      expect(html).not.toContain('data-crew-titles-action="save"');
    }
  });

  it('nothing ticked: the empty line; no count, no reset; «حفظ» held', () => {
    const html = cardWith(NOTHING, ACTIVE);
    expect(html).toContain(t('atm.settings.crewTitles.title'));
    expect(html).toContain(t('atm.settings.crewTitles.hint'));
    expect(html).toContain('data-crew-titles-empty="true"');
    expect(html).toContain(t('atm.settings.crewTitles.empty'));
    expect(html).not.toContain('data-crew-titles-count');
    expect(buttonOf(html, 'reset')).toBe('');
    expect(buttonOf(html, 'save')).toContain('disabled=""');
  });

  it('titles ticked: the count and the reset; no empty line', () => {
    const html = cardWith(TICKED, ACTIVE);
    expect(html).not.toContain('data-crew-titles-empty');
    expect(html).toContain(t('atm.settings.crewTitles.count', { count: 7 }));
    expect(buttonOf(html, 'reset')).not.toBe('');
    expect(html).toContain(t('atm.settings.crewTitles.reset'));
    // The trigger names the ticked titles, the retired among them.
    expect(html).toContain('وظيفة تجريبية ألف');
  });
});

describe('the save', () => {
  const probe = async (body: { jobTitleIds: string[] }) => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    let save: ReturnType<typeof useSaveAtmCrewJobTitles> | undefined;
    const Probe = (): null => {
      save = useSaveAtmCrewJobTitles();
      return null;
    };
    renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(Probe)));
    await save?.mutateAsync(body);
    return { qc, invalidate };
  };

  it('sends the ticked ids, keeps the answer, and stales the ATM board and the roles screen', async () => {
    const { qc, invalidate } = await probe({ jobTitleIds: [T_DRIVER, T_LEADER] });
    expect(saved.bodies).toEqual([{ jobTitleIds: [T_DRIVER, T_LEADER] }]);
    expect(qc.getQueryData(atmCrewJobTitlesKey())).toEqual(TICKED);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      ['atm', 'crewBoard'],
      ['atm', 'crewRoles'],
      // §22.9.4 — the standing page's people are the titles' holders too.
      ['atm', 'standingCrew'],
    ]);
  });

  it('the reset sends none', async () => {
    await probe({ jobTitleIds: [] });
    expect(saved.bodies).toEqual([{ jobTitleIds: [] }]);
  });
});
