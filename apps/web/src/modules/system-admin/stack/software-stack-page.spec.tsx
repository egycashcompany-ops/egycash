// «البرمجيات والإصدارات» — what the page shows for each row, rendered against a seeded answer.
//
// «عايزك تزود صفحة بالمعلومات دى فى https://ecms.egycash.com.eg/system الإدارة وتعملها Update لو
// حاجة أتغيرت بلوجو كل حاجة جنبها». The verdicts are the server's; what is pinned here is that each
// reaches the screen, grouped, coloured and said the way the page says it — and that «فحص الآن» is
// offered only to whoever may ask for it.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  SOFTWARE_CATEGORIES,
  SOFTWARE_COMPONENTS,
  type Locale,
  type LocalizedString,
  type MeDto,
  type SoftwareComponentDto,
  type SoftwareStackDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import { dayText } from './components/AdvisoriesDialog';
import { SoftwareStackPage } from './pages/SoftwareStackPage';

// The marks load lazily, in their own chunk; a static render shows each row's lettered badge in
// their place. Stubbed so this suite does not parse the 3,400-icon package for nothing — the marks
// have their own spec (`lib/stack-logos.spec.ts`).
vi.mock('./components/SoftwareBrandIcon', () => ({ default: () => null }));

const NOW = '2026-12-14T10:00:00.000Z';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date(NOW));
afterAll(() => vi.useRealTimers());

/** A row's purpose, as the API sends it: the catalog's own sentence. */
const purposeOf = (id: string): LocalizedString => {
  const found = SOFTWARE_COMPONENTS.find((def) => def.id === id);
  if (found === undefined) throw new Error(`no catalog row ${id}`);
  return found.purpose;
};

const component = (over: Partial<SoftwareComponentDto>): SoftwareComponentDto => ({
  id: 'zod',
  name: 'Zod',
  purpose: purposeOf(over.id ?? 'zod'),
  kind: 'npm',
  category: 'server',
  runsIn: ['api', 'worker', 'web'],
  logoKey: 'zod',
  homepage: 'https://zod.dev',
  packages: ['zod'],
  devOnly: false,
  optional: null,
  configured: null,
  installed: { version: '4.6.7', source: 'lockfile', declared: '^4.6.7', others: [] },
  latest: { version: '4.6.7', status: 'checked' },
  deprecated: false,
  security: { status: 'none', advisories: [], waivedUntil: null, complete: true },
  support: { status: 'notTracked', until: null, cycle: null },
  recommendation: 'upToDate',
  ...over,
});

const ROWS: SoftwareComponentDto[] = [
  component({}),
  component({
    id: 'express',
    name: 'Express',
    logoKey: 'express',
    homepage: 'https://expressjs.com',
    runsIn: ['api'],
    packages: ['express', '@types/express'],
    installed: { version: '4.22.3', source: 'lockfile', declared: '^4.22.3', others: [] },
    latest: { version: '5.3.0', status: 'checked' },
    security: {
      status: 'moderate',
      advisories: [
        {
          id: 'GHSA-6pq8-jhm2-2vcw',
          aliases: ['CVE-2026-0001'],
          ecosystem: 'npm',
          package: 'qs',
          version: '6.16.0',
          severity: 'moderate',
          title: 'qs stringify with arrayFormat comma',
          url: 'https://github.com/advisories/GHSA-6pq8-jhm2-2vcw',
          fixedIn: ['6.16.3'],
          path: 'transitive',
          waivedUntil: null,
        },
      ],
      waivedUntil: null,
      complete: true,
    },
    recommendation: 'securityUpdate',
  }),
  component({
    id: 'nodejs',
    name: 'Node.js',
    kind: 'runtime',
    category: 'runtime',
    runsIn: ['api', 'worker', 'ci', 'dev'],
    logoKey: 'nodedotjs',
    packages: [],
    installed: { version: '22.24.0', source: 'probe', declared: '>=22 <23', others: [] },
    latest: { version: '22.24.0', status: 'checked' },
    security: { status: 'notApplicable', advisories: [], waivedUntil: null, complete: true },
    support: { status: 'endingSoon', until: '2027-04-30', cycle: '22' },
    recommendation: 'planUpgrade',
  }),
  component({
    id: 'bullmq',
    name: 'BullMQ',
    category: 'data',
    runsIn: ['api', 'worker'],
    logoKey: null,
    packages: ['bullmq'],
    installed: {
      version: '5.79.3',
      source: 'lockfile',
      declared: '^5.79.3',
      others: [],
    },
    latest: { version: '5.81.6', status: 'checked' },
    recommendation: 'minor',
  }),
  component({
    id: 'ioredis',
    name: 'ioredis',
    category: 'data',
    runsIn: ['api', 'worker'],
    logoKey: null,
    packages: ['ioredis'],
    installed: {
      version: '5.11.1',
      source: 'lockfile',
      declared: '^5.11.1',
      others: [{ version: '5.10.1', via: ['bullmq'] }],
    },
  }),
  component({
    id: 'vitest',
    name: 'Vitest',
    category: 'build',
    runsIn: ['dev', 'ci'],
    logoKey: 'vitest',
    packages: ['vitest'],
    devOnly: true,
    security: { status: 'high', advisories: [], waivedUntil: null, complete: true },
    recommendation: 'securityUpdate',
  }),
  component({
    id: 'reactRouter',
    name: 'React Router',
    category: 'ui',
    runsIn: ['web'],
    logoKey: 'reactrouter',
    packages: ['react-router-dom'],
    security: { status: 'waived', advisories: [], waivedUntil: '2027-01-01', complete: true },
    recommendation: 'major',
  }),
  component({
    id: 'pillow',
    name: 'Pillow',
    kind: 'python',
    category: 'ocr',
    runsIn: ['ocr'],
    logoKey: null,
    packages: ['Pillow'],
    optional: 'ocr',
    configured: false,
    installed: { version: '11.1.0', source: 'requirements', declared: '==11.1.0', others: [] },
    latest: { version: '13.0.0', status: 'checked' },
    security: { status: 'unrated', advisories: [], waivedUntil: null, complete: true },
    recommendation: 'securityUpdate',
  }),
];

const CHECKED: SoftwareStackDto = {
  appVersion: '2.2.0',
  manifestHash: '0123456789abcdef',
  generatedAt: NOW,
  check: {
    lastStartedAt: '2026-12-14T01:20:00.000Z',
    lastFinishedAt: '2026-12-14T01:21:30.000Z',
    requestedAt: null,
    running: false,
    stale: false,
    sources: {
      npmRegistry: { asked: 80, answered: 80, failed: 0 },
      npmAdvisories: { asked: 6, answered: 6, failed: 0 },
      pypi: { asked: 10, answered: 10, failed: 0 },
      endoflife: { asked: 6, answered: 6, failed: 0 },
    },
  },
  components: ROWS,
};

const ADMIN = { 'softwareStack.view': 'organization', 'softwareStack.check': 'organization' };

const render = ({
  locale = 'ar' as Locale,
  answer = CHECKED,
  search = '',
  permissions = ADMIN as Record<string, string>,
}: {
  locale?: Locale;
  answer?: SoftwareStackDto;
  search?: string;
  permissions?: Record<string, string>;
} = {}): string => {
  const me = { id: 'admin', permissions } as unknown as MeDto;
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me, status: 'signedIn' as const },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(['platform', 'stack'], answer);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/system/stack${search}`]}>
          <SoftwareStackPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The markup of the table row that names `name` — one row, not the whole page. */
const rowOf = (html: string, name: string): string => {
  const row = html.split('<tr').find((part) => part.includes(`>${name}</bdi>`));
  expect(row, `${name} is listed`).toBeDefined();
  return row ?? '';
};

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

describe('every row, grouped by what it is for', () => {
  const html = render();

  it('groups the rows in the contract’s category order', () => {
    const at = SOFTWARE_CATEGORIES.map((category) =>
      html.indexOf(`aria-label="${ar(`systemAdmin.stack.category.${category}`)}"`),
    ).filter((index) => index !== -1);
    expect(at).toHaveLength(6); // runtime, data, server, ui, ocr, build
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('writes versions left to right in their own digits', () => {
    expect(html).toMatch(/<bdi dir="ltr"[^>]*>4\.22\.3<\/bdi>/);
    expect(html).toMatch(/<bdi dir="ltr"[^>]*>5\.3\.0<\/bdi>/);
    expect(html).toMatch(/<bdi dir="ltr"[^>]*>22\.24\.0<\/bdi>/);
  });

  it('says what each row is used for, in its own sentence, in the reader’s language', () => {
    for (const id of ['express', 'nodejs', 'bullmq', 'pillow']) {
      expect(html).toContain(purposeOf(id).ar);
      expect(html).not.toContain(purposeOf(id).en);
    }
    expect(render({ locale: 'en' })).toContain(purposeOf('express').en);
  });

  it('never clips a purpose: there is no tooltip to read the rest in on a phone', () => {
    expect(html).not.toContain('line-clamp');
    expect(rowOf(html, 'Node.js')).toContain(`>${purposeOf('nodejs').ar}</p>`);
  });

  it('wraps the packages line rather than widening the name column', () => {
    const express = rowOf(html, 'Express');
    expect(express).toMatch(
      /<p class="whitespace-normal break-words font-mono[^"]*"><bdi dir="ltr">express · @types\/express<\/bdi><\/p>/,
    );
    expect(express).not.toContain('truncate');
  });

  it('draws text that says something in the readable grey, the lighter one only for «—»', () => {
    expect(rowOf(html, 'Zod')).toContain(
      `<span class="text-xs text-slate-500 dark:text-slate-400">${ar('systemAdmin.stack.support.notTracked')}</span>`,
    );
  });

  it('draws a lettered badge where no logo exists, hidden from screen readers', () => {
    expect(html).toMatch(/<span aria-hidden="true" data-letter-badge="data"[^>]*>B<\/span>/);
    expect(html).toMatch(/<span aria-hidden="true" data-letter-badge="data"[^>]*>i<\/span>/);
  });

  it('names where each row runs, and the other versions installed beside it', () => {
    expect(rowOf(html, 'Node.js')).toContain(ar('systemAdmin.stack.runsIn.worker'));
    // Isolated left to right inside the Arabic sentence (`ltrIsolate`).
    expect(rowOf(html, 'ioredis')).toContain(
      ar('systemAdmin.stack.others', { versions: '\u20665.10.1\u2069' }),
    );
  });

  it('keeps a declared range in its order inside the Arabic title («المطلوب ^4.22.3»)', () => {
    expect(rowOf(html, 'Express')).toContain(
      ar('systemAdmin.stack.declared', { range: '\u2066^4.22.3\u2069' }),
    );
  });

  it('links each name to its official site, saying it opens a new tab', () => {
    const express = rowOf(html, 'Express');
    expect(express).toContain('href="https://expressjs.com"');
    expect(express).toContain('target="_blank" rel="noopener noreferrer"');
    expect(express).toContain(ar('systemAdmin.stack.advisories.newTab'));
  });

  it('opens the advisories from the security badge, which says how many there are', () => {
    const express = rowOf(html, 'Express');
    expect(express).toContain(`title="${ar('systemAdmin.stack.securityCount', { count: 1 })}"`);
    expect(express).toContain('aria-haspopup="dialog"');
    expect(express).toContain(ar('systemAdmin.stack.security.moderate'));
    expect(express).toContain(ar('systemAdmin.stack.recommendation.securityUpdate'));
  });

  it('says how long support lasts, as a date', () => {
    const node = rowOf(html, 'Node.js');
    expect(node).toContain(ar('systemAdmin.stack.support.endingSoon'));
    expect(node).toContain(dayText('2027-04-30', 'ar'));
    expect(node).toContain(ar('systemAdmin.stack.recommendation.planUpgrade'));
  });

  it('says until when an advisory is waived, in neutral', () => {
    const router = rowOf(html, 'React Router');
    expect(router).toContain(
      ar('systemAdmin.stack.security.waived', { date: dayText('2027-01-01', 'ar') }),
    );
  });

  it('never reads a development tool as danger: it is not shipped', () => {
    const vitest = rowOf(html, 'Vitest');
    expect(vitest).toContain(ar('systemAdmin.stack.devOnly'));
    expect(vitest).toContain('bg-amber-500');
    expect(vitest).not.toContain('bg-red-500');
  });

  it('shows an optional component this deployment does not use, in neutral', () => {
    const pillow = rowOf(html, 'Pillow');
    expect(pillow).toContain(ar('systemAdmin.stack.notConfigured'));
    expect(pillow).not.toContain('bg-red-500');
    expect(pillow).not.toContain('bg-amber-500');
  });

  it('says when the last check ran, and offers «فحص الآن» to whoever may ask for it', () => {
    expect(html).toContain(
      ar('systemAdmin.stack.lastChecked', {
        time: formatBusinessDateTime('2026-12-14T01:21:30.000Z', 'ar'),
      }),
    );
    expect(html).toContain(ar('systemAdmin.stack.checkNow'));
  });
});

describe('«فحص الآن» is offered only with its own key', () => {
  it('is absent for a reader who may only view', () => {
    const html = render({ permissions: { 'softwareStack.view': 'organization' } });
    // The page itself is there…
    expect(html).toContain(ar('systemAdmin.stack.title'));
    // …and nothing on it says «فحص الآن»: the last check is fresh, so no notice asks for one.
    expect(html).not.toContain(ar('systemAdmin.stack.checkNow'));
  });

  it('stays busy, and says so, while a check is waiting or running', () => {
    const html = render({
      answer: { ...CHECKED, check: { ...CHECKED.check, requestedAt: '2026-12-14T09:58:00.000Z' } },
    });
    expect(html).toContain(ar('systemAdmin.stack.checking'));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(
      ar('systemAdmin.stack.checkRequested', {
        time: formatBusinessDateTime('2026-12-14T09:58:00.000Z', 'ar'),
      }),
    );
  });

  it('answers «a check is already running» in words, in both languages', () => {
    const busy = new ApiError('SOFTWARE_STACK_CHECK_BUSY', 'busy', 409);
    expect(errorMessage(busy, 'ar')).toBe('يجري فحص الآن — ستظهر نتيجته هنا بعد لحظات.');
    expect(errorMessage(busy, 'en')).toContain('already running');
  });

  it('answers «the check is paused» in words, in both languages', () => {
    const paused = new ApiError('SOFTWARE_STACK_CHECK_PAUSED', 'paused', 409);
    expect(errorMessage(paused, 'ar')).toBe(
      'فحص البرمجيات متوقف مؤقتًا في المهام المجدولة، ولا يعمل إلا بعد استئناف المهمة.',
    );
    expect(errorMessage(paused, 'en')).toContain('paused in the scheduled tasks');
  });
});

describe('what the last check could not say', () => {
  it('before any check: says so, and every row reads «لم يُفحص»', () => {
    const neverChecked: SoftwareStackDto = {
      ...CHECKED,
      check: { ...CHECKED.check, lastStartedAt: null, lastFinishedAt: null, sources: null },
      components: ROWS.map((row) => ({
        ...row,
        latest: { version: null, status: 'notChecked' },
        security: { status: 'notChecked', advisories: [], waivedUntil: null, complete: false },
        recommendation: 'notChecked',
      })),
    };
    const html = render({ answer: neverChecked });
    expect(html).toContain(ar('systemAdmin.stack.neverChecked'));
    expect(html).toContain(ar('systemAdmin.stack.empty'));
    expect(html).toContain(ar('systemAdmin.stack.pressCheckNow'));
    expect(rowOf(html, 'Express')).toContain(ar('systemAdmin.stack.notChecked'));
    // A reader who may only view is not told to press a button that is not there.
    const viewer = render({
      answer: neverChecked,
      permissions: { 'softwareStack.view': 'organization' },
    });
    expect(viewer).toContain(ar('systemAdmin.stack.empty'));
    expect(viewer).not.toContain(ar('systemAdmin.stack.pressCheckNow'));
  });

  it('says the versions changed since the last check', () => {
    const stale: SoftwareStackDto = { ...CHECKED, check: { ...CHECKED.check, stale: true } };
    const html = render({ answer: stale });
    expect(html).toContain(ar('systemAdmin.stack.stale'));
    expect(html).toContain(ar('systemAdmin.stack.pressCheckNow'));
    expect(render()).not.toContain(ar('systemAdmin.stack.stale'));
    const viewer = render({ answer: stale, permissions: { 'softwareStack.view': 'organization' } });
    expect(viewer).toContain(ar('systemAdmin.stack.stale'));
    expect(viewer).not.toContain(ar('systemAdmin.stack.pressCheckNow'));
  });

  it('names a source that did not answer', () => {
    const sources = CHECKED.check.sources;
    if (sources === null) throw new Error('seeded with tallies');
    const html = render({
      answer: {
        ...CHECKED,
        check: {
          ...CHECKED.check,
          sources: { ...sources, pypi: { asked: 10, answered: 0, failed: 10 } },
        },
      },
    });
    expect(html).toContain(
      ar('systemAdmin.stack.sourceFailed', { sources: ar('systemAdmin.stack.source.pypi') }),
    );
  });
});

describe('the filters live in the address', () => {
  it('«only problems» hides the healthy rows and the dormant ones', () => {
    const html = render({ search: '?problems=any' });
    for (const name of ['Express', 'Node.js', 'Vitest', 'React Router']) {
      expect(html, name).toContain(`>${name}</bdi>`);
    }
    for (const name of ['Zod', 'BullMQ', 'ioredis', 'Pillow']) {
      expect(html, name).not.toContain(`>${name}</bdi>`);
    }
  });

  it('finds a row by a package it is made of', () => {
    const html = render({ search: '?q=%40types%2Fexpress' });
    expect(html).toContain('>Express</bdi>');
    expect(html).not.toContain('>Zod</bdi>');
  });

  it('says nothing matches the filters, rather than drawing empty groups', () => {
    const html = render({ search: '?q=zzz' });
    expect(html).toContain(ar('systemAdmin.stack.noMatches'));
    expect(html).not.toContain('<table');
  });

  it('counts the problems above the list, over every row whatever the filters keep', () => {
    const html = render({ locale: 'en', search: '?q=zzz' });
    const figure = (key: string): string | undefined =>
      new RegExp(
        `>([0-9]+)</span><span[^>]*>${translate('en', `systemAdmin.stack.totals.${key}`)}</span>`,
      ).exec(html)?.[1];
    expect(figure('components')).toBe('8');
    // Express and Vitest — not Pillow, which this deployment does not run, nor the waived router.
    expect(figure('securityUpdate')).toBe('2');
    expect(figure('support')).toBe('1');
    expect(figure('major')).toBe('1');
    expect(figure('notChecked')).toBe('0');
  });
});
