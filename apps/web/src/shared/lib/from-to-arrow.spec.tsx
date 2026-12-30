// «من ← إلى» — the arrow between where something started and where it ended follows the reading
// direction. Seven screens wrote «→» in both languages, so in Arabic, where the start stands on the
// right, the arrow pointed back at it (the owner, 2026-12-30: «صلّح السهم»).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import {
  type EffectivePermissionSourceDto,
  type ItTicketEventDto,
  type Locale,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../../platform/localization/i18n';
import { EffectiveSourceList } from '../../modules/system-admin/roles/components/EffectiveSourceList';
import { TicketStream } from '../../modules/it/components/TicketStream';
import { formatDate } from './format';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const render = (node: JSX.Element, locale: Locale): string =>
  renderToStaticMarkup(
    <Provider
      store={configureStore({
        reducer: { locale: localeSlice.reducer },
        preloadedState: {
          locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
        },
      })}
    >
      {node}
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
    'modules/hr/employee-management/employees/pages/EmployeeProfilePage.tsx',
    'modules/hr/recruitment/interviews/components/CandidateBrief.tsx',
    'modules/system-admin/roles/components/UserRolesTab.tsx',
    'modules/system-admin/roles/pages/RoleDetailPage.tsx',
  ])('is the catalogue’s on %s, never one written for both languages', (file) => {
    expect(readFileSync(join(SRC, file), 'utf8')).toContain("t('common.fromTo', {");
  });
});
