// «من ← إلى» — the arrow between where something started and where it ended follows the reading
// direction. Several screens wrote «→» in both languages, so in Arabic, where the start stands on the
// right, the arrow pointed back at it (the owner, 2026-12-30: «صلّح السهم»). A line that is Latin in
// both languages keeps «→» and is isolated left to right instead.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureStore } from '@reduxjs/toolkit';
import {
  type ApplicantDto,
  type EffectivePermissionSourceDto,
  type ItTicketEventDto,
  type Locale,
  type TimelineEntryDto,
} from '@ecms/contracts';
import { authSlice } from '../../store/authSlice';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../../platform/localization/i18n';
import { EffectiveSourceList } from '../../modules/system-admin/roles/components/EffectiveSourceList';
import { TicketStream } from '../../modules/it/components/TicketStream';
import { RecommendationCard } from '../../modules/hr/recruitment/shared/RecommendationCard';
import { describeChanges } from '../../modules/system-admin/users/components/UserActivityTab';
import { formatDate } from './format';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const render = (node: JSX.Element, locale: Locale): string =>
  renderToStaticMarkup(
    <Provider
      store={configureStore({
        reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
        preloadedState: {
          locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
        },
      })}
    >
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );

const FROM = '2026-01-07T10:00:00.000Z';
const TO = '2026-03-09T10:00:00.000Z';

const source = (validTo: string | null): EffectivePermissionSourceDto =>
  ({
    assignmentId: 'a1',
    roleId: 'r1',
    roleName: { ar: 'دور', en: 'Role' },
    managed: false,
    scope: 'organization',
    state: 'active',
    decisive: false,
    validFrom: FROM,
    validTo,
  }) as unknown as EffectivePermissionSourceDto;

const moved = {
  id: 't1',
  type: 'statusChanged',
  fromStatus: 'open',
  toStatus: 'inProgress',
  at: FROM,
  body: null,
  visibility: 'public',
  attachments: [],
} as unknown as ItTicketEventDto;

const moves = {
  id: 'p1',
  placementHistory: [
    {
      correlationId: 'c1',
      fromLabel: { position: 'IT Support', branch: null },
      toLabel: { position: 'IT Manager', branch: null },
      source: 'manual',
      at: FROM,
      by: null,
      reason: 'سبب',
      note: null,
    },
  ],
} as unknown as ApplicantDto;

describe('the arrow from a start to an end', () => {
  it.each([
    ['ar', '←'],
    ['en', '→'],
  ] as const)('points the way %s reads, on the period of a role', (locale, arrow) => {
    const html = render(<EffectiveSourceList id="x" sources={[source(TO)]} />, locale);
    expect(html).toContain(`${formatDate(FROM, locale)} ${arrow} ${formatDate(TO, locale)}`);
    expect(render(<EffectiveSourceList id="x" sources={[source(null)]} />, locale)).toContain(
      `${formatDate(FROM, locale)} ${arrow} —`,
    );
  });

  it.each([
    ['ar', '←'],
    ['en', '→'],
  ] as const)('points the way %s reads, on a ticket that changed status', (locale, arrow) => {
    const html = render(
      <TicketStream entries={[moved]} isPending={false} isError={false} />,
      locale,
    );
    const status = (key: string): string => translate(locale, `it.tickets.status.${key}`);
    expect(html).toContain(`${status('open')} ${arrow} ${status('inProgress')}`);
  });

  it.each([
    ['ar', '←'],
    ['en', '→'],
  ] as const)('points the way %s reads, between two isolated job titles', (locale, arrow) => {
    const html = render(
      <RecommendationCard
        applicant={moves}
        currentLabel={{ position: null, branch: null } as never}
        source="manual"
      />,
      locale,
    );
    expect(html).toContain(`<bdi>IT Support</bdi> ${arrow} <bdi>IT Manager</bdi>`);
  });

  it('is chosen the same way on the interview page, whose list of moves opens on a click', () => {
    const text = readFileSync(
      join(SRC, 'modules/hr/recruitment/interviews/components/ProposedRole.tsx'),
      'utf8',
    );
    expect(text).toContain("{locale === 'ar' ? ' ← ' : ' → '}");
  });

  it('isolates each value around the arrow where a name or an amount may be Latin', () => {
    expect(
      translate('ar', 'atm.layouts.editor.historyDiff', { slot: 1, before: '50 USD', after: '—' }),
    ).toContain('\u206850 USD\u2069 ← \u2068—\u2069');
    expect(
      translate('ar', 'it.fp.activity.transfer', { name: 'م', from: 'ATM 1', to: 'Door' }),
    ).toContain('\u2068ATM 1\u2069 ← \u2068Door\u2069');
  });

  it('stays «→» on a change of a user’s field, in a line isolated left to right', () => {
    const entry = {
      changes: [{ field: 'phone', old: '0100', new: null }],
    } as unknown as TimelineEntryDto;
    expect(describeChanges(entry)).toBe('\u2066phone: \u20680100\u2069 → \u2068—\u2069\u2069');
  });

  it('stays «→» on a leave of the employee’s timeline, isolated left to right', () => {
    const text = readFileSync(
      join(SRC, 'modules/hr/employee-management/employees/pages/EmployeeProfilePage.tsx'),
      'utf8',
    );
    expect(text).toContain("item.source === 'leave' ? `\\u2066${item.detail}\\u2069`");
  });

  it.each([
    'modules/hr/employee-management/employees/pages/EmployeeProfilePage.tsx',
    'modules/hr/recruitment/interviews/components/CandidateBrief.tsx',
    'modules/system-admin/roles/components/UserRolesTab.tsx',
    'modules/system-admin/roles/pages/RoleDetailPage.tsx',
  ])('is the catalogue’s on %s, never one written for both languages', (file) => {
    expect(readFileSync(join(SRC, file), 'utf8')).toContain("t('common.fromTo', {");
  });
});
