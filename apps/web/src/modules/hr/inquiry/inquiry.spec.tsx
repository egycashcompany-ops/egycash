// «استعلام عن أشخاص»: the counts a reader may see, and a person's story told without guessing.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  INQUIRY_GROUPS,
  INQUIRY_STATES,
  INQUIRY_STEP_RESULTS,
  type ApplicantDto,
  type EmployeeDto,
  type InquiryApplicationDto,
  type InquiryPersonDto,
  type PastApplicationDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { translate } from '../../../platform/localization/i18n';
import { ApplicationStory } from './components/ApplicationStory';
import { GroupDoors, NOTHING_PICKED, STATE_LABEL } from './components/GroupDoors';
import { journeyOf } from './components/journey';
import { chaptersOf, nameOf, newestOf } from './components/person';
import { layoutKey, readLayout } from './components/layout-pick';
import { PeopleList } from './components/PeopleList';
import { ShownNow } from './components/ShownNow';

const render = (node: JSX.Element): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};
const ar = (key: string, params?: Record<string, string>): string => translate('ar', key, params);

describe('the doors', () => {
  it('leave out a group the reader has no key for', () => {
    const html = render(
      <GroupDoors
        summary={{
          all: 3,
          applicants: { total: 3, states: { new: 3 } },
          employees: null,
          past: null,
        }}
        pick={NOTHING_PICKED}
        onPick={() => undefined}
      />,
    );
    expect(html).toContain(ar('inquiry.group.applicants'));
    expect(html).not.toContain(ar('inquiry.group.employees'));
    expect(html).not.toContain(ar('inquiry.group.past'));
  });

  it('open on everybody, with no state to pick until a group is pressed', () => {
    const html = render(
      <GroupDoors summary={undefined} pick={NOTHING_PICKED} onPick={() => undefined} />,
    );
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain(ar('inquiry.group.all'));
    expect(html).not.toContain(ar('applicants.status.rejected'));
  });

  it('have words for every state and result, in both languages', () => {
    const keys = [
      ...INQUIRY_GROUPS.flatMap((g) => INQUIRY_STATES[g].map((s) => STATE_LABEL[g](s))),
      ...INQUIRY_STEP_RESULTS.map((r) => `inquiry.step.${r}`),
      ...INQUIRY_GROUPS.flatMap((g) => [`inquiry.group.${g}`, `inquiry.is.${g}`]),
    ];
    for (const key of keys) {
      expect(translate('ar', key)).not.toBe(key);
      expect(translate('en', key)).not.toBe(key);
    }
  });
});

describe('the people', () => {
  it('stand under one title for what they are, and say where they stand', () => {
    const base = { name: { ar: 'سامي', en: 'Sami' }, job: null, branch: null, photo: null };
    const html = render(
      <PeopleList
        rows={[
          { ...base, id: '1', group: 'employees', code: 'E1', status: 'active' },
          { ...base, id: '2', group: 'past', outcome: 'rejected', rejectedAt: 'drivingTest' },
        ]}
      />,
    );
    expect(html.split(ar('inquiry.group.employees'))).toHaveLength(2);
    expect(html).toContain(ar('inquiry.group.past'));
    expect(html).not.toContain(ar('inquiry.group.applicants') + '<');
    expect(html).toContain(ar('pastApplications.phase.drivingTest'));
  });

  it('are laid out line by line unless the reader chose cards', () => {
    expect([null, 'cards', 'nonsense'].map(readLayout)).toEqual(['lines', 'cards', 'lines']);
  });

  it('keep that choice apart from the one on a person’s page', () => {
    expect(layoutKey('cards')).not.toBe(layoutKey('path'));
  });
});

describe('what is narrowing the list', () => {
  const shown = (search: string, pick: Parameters<typeof ShownNow>[0]['pick']): string =>
    render(<ShownNow count={2} search={search} pick={pick} onChange={() => undefined} />);

  it('offers nothing to clear when everybody is shown', () => {
    expect(shown('', NOTHING_PICKED)).not.toContain('<button');
  });

  it('can be taken off one at a time or all at once', () => {
    const html = shown('سامي', { group: 'past', state: 'rejected' });
    expect(html.match(/<button/g)).toHaveLength(4);
    expect(html).toContain(ar('common.filters.clearAll'));
  });
});

const applicant = {
  id: 'a1',
  status: 'rejected',
  createdAt: '2026-01-01T08:00:00.000Z',
  fullNameAr: 'سامي فؤاد',
  fullNameEn: null,
  placementLabel: { position: null, branch: null },
} as ApplicantDto;
const story = (over: Partial<InquiryApplicationDto>): string =>
  render(
    <ApplicationStory
      application={{
        applicant,
        steps: [
          {
            id: 's1',
            stage: { kind: 'screening', name: null },
            result: 'rejected',
            at: '2026-01-02T08:00:00.000Z',
            by: { ar: 'منى', en: 'Mona' },
            reason: 'سبب الرفض',
          },
        ],
        stage: { kind: 'screening', name: null },
        ending: {
          reason: 'سبب الرفض',
          by: { ar: 'منى', en: 'Mona' },
          at: '2026-01-02T08:00:00.000Z',
        },
        ...over,
      }}
    />,
  );

describe('an application', () => {
  it('says the stage and the reason it was rejected, once', () => {
    const html = story({});
    expect(html).toContain(ar('recruitment.step.screening'));
    expect(html).toContain(ar('inquiry.step.rejected'));
    expect(html.split('سبب الرفض')).toHaveLength(2);
    expect(html).toContain('/applicants/a1');
  });

  it('says that no reason was written rather than leaving it blank', () => {
    const html = story({ steps: [], stage: null, ending: { reason: null, by: null, at: null } });
    expect(html).toContain(ar('pastApplications.history.noReason'));
  });
});

describe('a person', () => {
  const person: InquiryPersonDto = {
    photo: { from: 'employee', employeeId: 'e1', fileId: 'f1' },
    employees: [
      {
        id: 'e1',
        hiredAt: '2026-03-01T00:00:00.000Z',
        personal: { fullNameAr: 'سامي', fullNameEn: 'Sami' },
      } as EmployeeDto,
    ],
    applications: [{ applicant, steps: [], stage: null, ending: null }],
    past: [{ id: 'p1', fullName: 'سامي فؤاد', examinedOn: null } as PastApplicationDto],
    unconfirmedPast: 0,
  };

  it('is told oldest first, an undated old record leading', () => {
    expect(chaptersOf(person).map((c) => c.key)).toEqual(['p1', 'a1', 'e1']);
  });

  it('stands where the newest record says, on the ring as in words', () => {
    const row = newestOf({
      ...person,
      employees: [],
      applications: [
        {
          applicant,
          steps: [],
          stage: { kind: 'interview', name: null },
          ending: {
            reason: null,
            by: null,
            at: null,
          },
        },
      ],
    });
    expect(row?.group).toBe('applicants');
    expect(row === null ? null : journeyOf(row)).toEqual({ of: 6, at: 2, tone: 'bad' });
  });

  it('is named by the newest record, with the Arabic name when there is no English one', () => {
    expect(nameOf(person)).toEqual({ ar: 'سامي', en: 'Sami' });
    expect(nameOf({ ...person, employees: [] })).toEqual({ ar: 'سامي فؤاد', en: 'سامي فؤاد' });
  });
});
