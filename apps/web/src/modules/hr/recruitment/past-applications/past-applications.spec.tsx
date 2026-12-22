// What HR is told about somebody who applied before — and that it never claims more than is known.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import {
  PAST_APPLICATION_OUTCOMES,
  PAST_APPLICATION_PHASES,
  type ApplicationHistoryDto,
  type ApplicationHistorySummaryDto,
  type ImportedApplicationDto,
  type Locale,
  type PastApplicationsImportPreviewDto,
  type SystemApplicationDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { translate } from '../../../../platform/localization/i18n';
import { AppliedBeforeBadge } from './components/AppliedBeforeBadge';
import { ApplicationHistoryCard, SamePersonAnswer } from './components/ApplicationHistoryCard';
import { PastRecordDetails, SystemApplicationDetails } from './components/ApplicationDetails';
import { PastApplicationsPreview } from './components/PastApplicationsPreview';

let history: ApplicationHistoryDto = { items: [] };
vi.mock('./api/past-application-queries', () => ({
  useApplicationHistory: () => ({ data: history }),
  useDecidePastApplication: () => ({ mutate: () => undefined, isPending: false }),
}));

const render = (node: JSX.Element, permissions: string[] = []): string => {
  const locale: Locale = 'ar';
  const me = { permissions: Object.fromEntries(permissions.map((p) => [p, 'organization'])) };
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: () => ({ me }) },
    preloadedState: { locale: { locale, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>{node}</MemoryRouter>
    </Provider>,
  );
};

const ar = (key: string, params?: Record<string, string>): string => translate('ar', key, params);

describe('the mark on a list row', () => {
  const badge = (over: Partial<ApplicationHistorySummaryDto>): string =>
    render(
      <AppliedBeforeBadge
        summary={{ applicantId: 'a', count: 1, certain: false, rejected: null, ...over }}
      />,
    );

  it('is absent for somebody who never applied before', () => {
    expect(render(<AppliedBeforeBadge summary={undefined} />)).toBe('');
  });

  it('says «rejected before» as a fact only when it is one', () => {
    expect(badge({ certain: true, rejected: 'certain' })).toContain(
      `>${ar('pastApplications.mark.rejected')}<`,
    );
    // Certain of an earlier application, unsure of the rejection: the rejection stays «possible».
    const mixed = badge({ count: 2, certain: true, rejected: 'possible' });
    expect(mixed).toContain(`>${ar('pastApplications.mark.maybeRejected')}<`);
    expect(mixed).not.toContain(`>${ar('pastApplications.mark.rejected')}<`);
  });

  it('tells an earlier application apart from a possible one', () => {
    expect(badge({ certain: true })).toContain(`>${ar('pastApplications.mark.applied')}<`);
    expect(badge({})).toContain(`>${ar('pastApplications.mark.maybeApplied')}<`);
  });
});

const system: SystemApplicationDto = {
  source: 'system',
  applicantId: 'app-1',
  code: 'APP-1',
  fullName: 'ماجد حسام طاهر',
  matchedBy: 'nationalId',
  certain: true,
  earlier: true,
  status: 'rejected',
  stage: { kind: 'interview', name: { ar: 'المقابلة الثانية', en: 'Second interview' } },
  reason: 'سبب الرفض',
  decidedBy: { ar: 'منى مراجِعة', en: 'Mona Reviewer' },
  appliedAt: '2026-01-05T09:00:00.000Z',
  endedAt: '2026-01-20T09:00:00.000Z',
  position: null,
  branch: null,
};
const imported: ImportedApplicationDto = {
  source: 'imported',
  matchedBy: 'fullName',
  certain: false,
  record: {
    id: 'rec-1',
    fullName: 'ماجد حسام طاهر',
    jobTitle: 'سائق',
    site: 'طنطا',
    phases: [{ phase: 'medicalCheck', result: 'rejected', text: 'مرفوض' }],
    outcome: 'rejected',
    rejectedAt: 'medicalCheck',
    hiringText: null,
    armamentText: null,
    notes: null,
    examinedOn: null,
    fileName: 'past.xlsx',
    importedAt: '2026-12-20T09:00:00.000Z',
  },
};

describe('the history card', () => {
  const card = (items: ApplicationHistoryDto['items'], permissions: string[] = []): string => {
    history = { items };
    return render(<ApplicationHistoryCard applicantId="me" />, permissions);
  };

  it('is not drawn when there is nothing to tell', () => {
    expect(card([])).toBe('');
  });

  it('gives each application one line — how it ended and where — and a button for the rest', () => {
    const html = card([system, imported]);
    expect(html).toContain(ar('pastApplications.rejectedAt', { phase: 'المقابلة الثانية' }));
    expect(html).toContain(
      ar('pastApplications.rejectedAt', { phase: ar('pastApplications.phase.medicalCheck') }),
    );
    expect(html.split(ar('pastApplications.history.details')).length - 1).toBe(2);
    // The reason waits behind the button.
    expect(html).not.toContain('سبب الرفض');
  });

  it('says a same-name row waits for HR, to whoever may answer', () => {
    expect(card([imported])).not.toContain(ar('pastApplications.history.waiting'));
    expect(card([imported], ['applicant.edit'])).toContain(ar('pastApplications.history.waiting'));
    const confirmed = { ...imported, matchedBy: 'confirmed' as const, certain: true };
    expect(card([confirmed], ['applicant.edit'])).not.toContain(
      ar('pastApplications.history.waiting'),
    );
  });
});

describe('the details behind the button', () => {
  it('name the stage that rejected them, the reason, who decided and when, and link the file', () => {
    const html = render(<SystemApplicationDetails item={system} />);
    expect(html).toContain(ar('pastApplications.history.rejectedStage'));
    expect(html).toContain('المقابلة الثانية');
    expect(html).toContain('سبب الرفض');
    expect(html).toContain('منى مراجِعة');
    expect(html).toContain(ar('pastApplications.history.when'));
    expect(html).toContain('href="/applicants/app-1"');
    expect(
      render(<SystemApplicationDetails item={{ ...system, applicantId: null }} />),
    ).not.toContain('href=');
  });

  it('read the old file: its note as the reason, the day typed at upload, and what it never had', () => {
    const html = render(
      <PastRecordDetails
        record={{ ...imported.record, notes: 'ملاحظة الرفض', examinedOn: '2026-01-01' }}
      />,
    );
    expect(html).toContain(ar('pastApplications.phase.medicalCheck'));
    expect(html).toContain('ملاحظة الرفض');
    expect(html).toContain(ar('pastApplications.history.examinedOn'));
    expect(html).toContain('2026');
    expect(html).toContain(ar('pastApplications.history.notInSheet'));
    const bare = render(<PastRecordDetails record={imported.record} />);
    expect(bare).toContain(ar('pastApplications.history.noReason'));
  });

  it('ask whether a same-name row is the same person, and offer to take a confirmation back', () => {
    expect(render(<SamePersonAnswer item={imported} applicantId="me" />)).toContain(
      ar('pastApplications.decide.question'),
    );
    expect(
      render(<SamePersonAnswer item={{ ...imported, certain: true }} applicantId="me" />),
    ).toContain(ar('pastApplications.decide.undo'));
  });
});

describe('the sheet before it is saved', () => {
  const preview: PastApplicationsImportPreviewDto = {
    fileName: 'past.xlsx',
    sheetName: 'Sheet1',
    people: 3,
    repeatedLines: 0,
    namelessLines: 0,
    added: 3,
    updated: 0,
    unchanged: 0,
    outcomes: { rejected: 1, hired: 0, readyToHire: 0, notHired: 2 },
    rejectedAt: {
      firstInterview: 0,
      faceInterview: 0,
      securityCheck: 1,
      drivingTest: 0,
      medicalCheck: 0,
    },
    unknownResults: [{ phase: 'drivingTest', text: 'يعاد', count: 2 }],
    unknownSites: [],
    matchesTotal: 1,
    matches: [
      {
        row: 2,
        fullName: 'ماجد حسام طاهر فتحي',
        outcome: 'rejected',
        rejectedAt: 'securityCheck',
        matchedBy: 'fullName',
        applicant: {
          id: null,
          code: 'APP-1',
          fullName: 'ماجد حسام طاهر فتحي',
          status: 'new',
          stage: { kind: 'screening', name: null },
          appliedAt: '2026-12-01T09:00:00.000Z',
        },
      },
    ],
  };

  it('shows who is already an applicant and at which stage, and says the name may be another’s', () => {
    const html = render(<PastApplicationsPreview preview={preview} />);
    expect(html).toContain('ماجد حسام طاهر فتحي');
    expect(html).toContain(ar('recruitment.step.screening'));
    expect(html).toContain(ar('pastApplications.upload.matchesHint'));
    expect(html).toContain('يعاد');
  });
});

describe('the words', () => {
  it('are there in both languages for every phase and every outcome', () => {
    const keys = [
      ...PAST_APPLICATION_PHASES.map((p) => `pastApplications.phase.${p}`),
      ...PAST_APPLICATION_OUTCOMES.map((o) => `pastApplications.outcome.${o}`),
    ];
    for (const key of keys) {
      expect(translate('ar', key), key).toMatch(/[؀-ۿ]/);
      expect(translate('en', key), key).not.toBe(key);
    }
  });
});
