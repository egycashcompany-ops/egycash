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
  type InquiryListRowDto,
  type InquiryNoteDto,
  type InquiryPersonDto,
  type PastApplicationDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { translate } from '../../../platform/localization/i18n';
import { formatDate } from '../../../shared/lib/format';
import { ApplicationStory } from './components/ApplicationStory';
import { GroupDoors, NOTHING_PICKED, STATE_LABEL } from './components/GroupDoors';
import { journeyOf } from './components/journey';
import { chaptersOf, nameOf, newestOf } from './components/person';
import { layoutKey, readLayout } from './components/layout-pick';
import { NotesPanel } from './components/NotesPanel';
import { NoteText } from './components/NoteText';
import { placePeek } from './components/peek-place';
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

const base = {
  name: { ar: 'سامي', en: 'Sami' },
  job: null,
  branch: null,
  photo: null,
  notes: { count: 0, latest: [] },
};

describe('the people', () => {
  it('stand under one title for what they are, and say where they stand', () => {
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

  it('has a column of reasons only when there is one to read', () => {
    const header = `>${ar('inquiry.col.reason')}</span>`;
    expect(story({})).toContain(header);
    const step = {
      id: 's1',
      stage: { kind: 'screening' as const, name: null },
      result: 'passed' as const,
      at: null,
      by: null,
      reason: null,
    };
    expect(story({ steps: [step], ending: null })).not.toContain(header);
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
    notes: [],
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

describe('the notes', () => {
  const note: InquiryNoteDto = {
    id: 'n1',
    text: 'يسكن بالقرب من الفرع',
    by: { ar: 'منى', en: 'Mona' },
    at: '2026-12-18T08:00:00.000Z',
    editedAt: null,
    mine: true,
    version: 0,
  };
  const row = (notes: InquiryListRowDto['notes']): string =>
    render(
      <PeopleList
        rows={[{ ...base, id: '1', group: 'employees', code: 'E1', status: 'active', notes }]}
      />,
    );

  it('mark a person on the list only when there are some, with how many', () => {
    expect(row({ count: 0, latest: [] })).not.toContain('<button');
    const html = row({ count: 4, latest: [note] });
    expect(html).toContain(ar('inquiry.notes.of', { name: 'سامي', n: '4' }));
    // Read on hover or a press, not before: a screen reader is not read every note on the page.
    expect(html).not.toContain(note.text);
    // The mark is beside the link to the person, never inside it.
    expect(html).toMatch(/<\/a><button/);
  });

  it('are read on the person’s page with nothing to press, and counted', () => {
    const panel = (notes: InquiryNoteDto[]): string =>
      render(<NotesPanel group="applicants" id="a1" notes={notes} />);
    expect(panel([])).toContain(ar('inquiry.notes.none'));
    expect(panel([])).not.toContain('iq-count');
    const html = panel([
      note,
      { ...note, id: 'n2', text: 'لا يفضّل الورديات الليلية', mine: false },
    ]);
    expect(html).toContain(note.text);
    expect(html).toContain('لا يفضّل الورديات الليلية');
    expect(html).toContain('>2</span>');
    // Only the writer of a note may change it.
    expect(html.split(`>${ar('common.edit')}<`)).toHaveLength(2);
  });

  it('say who wrote each and when, and that it was changed', () => {
    const html = render(<NoteText note={note} />);
    expect(html).toContain('منى');
    expect(html).toContain(formatDate(note.at, 'ar'));
    expect(html).not.toContain(ar('inquiry.notes.edited'));
    const later = { ...note, by: null, editedAt: note.at };
    expect(render(<NoteText note={later} />)).toContain(ar('inquiry.notes.edited'));
  });
});

describe('where the notes open', () => {
  const view = { width: 1000, height: 800 };
  const card = { top: 100, bottom: 260, left: 600, right: 920 };

  it('is under the card and as wide', () => {
    expect(placePeek({ anchor: card, height: 200, view, rtl: true })).toEqual({
      top: 268,
      left: 600,
      width: 320,
    });
  });

  it('is over it near the foot of the screen', () => {
    const low = { ...card, top: 560, bottom: 720 };
    expect(placePeek({ anchor: low, height: 200, view, rtl: true }).top).toBe(352);
  });

  it('is at the end of a line, where the mark is, in both directions', () => {
    const line = { top: 100, bottom: 180, left: 40, right: 960 };
    expect(placePeek({ anchor: line, height: 200, view, rtl: true })).toMatchObject({
      left: 40,
      width: 420,
    });
    expect(placePeek({ anchor: line, height: 200, view, rtl: false }).left).toBe(540);
  });

  it('stays on a phone’s screen', () => {
    const phone = { width: 390, height: 800 };
    const { left, width } = placePeek({
      anchor: { top: 100, bottom: 260, left: 16, right: 374 },
      height: 200,
      view: phone,
      rtl: true,
    });
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + width).toBeLessThanOrEqual(382);
  });
});
