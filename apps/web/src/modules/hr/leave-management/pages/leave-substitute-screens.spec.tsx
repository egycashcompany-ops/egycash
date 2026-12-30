// «البديل» on the request's page and on «الاعتمادات» (leave design §17): what each reader is offered
// follows `viewer` alone, the colleague named sees no file and no decision, and the manager's list
// says so when nobody is free. Nothing can be pressed (no DOM). Every name here is invented.
import {
  type LeaveRequestDto,
  type LeaveRequestViewerDto,
  type LeaveSubstituteCandidateDto,
  type LeaveSubstituteDto,
  type LeaveTypeDto,
} from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { localeSlice } from '../../../../store/localeSlice';
import { SubstitutePicker } from '../components/SubstitutePicker';
import { ApprovalsInboxPage } from './ApprovalsInboxPage';
import { LeaveRequestDetailPage } from './LeaveRequestDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

/** The action whose dialog is open: the page's first `useState(null)`. */
const seed = vi.hoisted(() => ({ act: null as string | null }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === null && seed.act !== null) {
        const act = seed.act;
        seed.act = null;
        return actual.useState(act);
      }
      return actual.useState(initial);
    },
  };
});

const answers = vi.hoisted(() => ({
  request: undefined as LeaveRequestDto | undefined,
  /** The leave types, which take a key of their own to read. */
  types: undefined as Partial<LeaveTypeDto>[] | undefined,
  asks: { data: [] as LeaveRequestDto[] | undefined, isError: false },
  /** Why the substitute's last action was refused. */
  refusal: null as unknown,
  /** Why the last decision was refused. */
  notDecided: null as unknown,
  /** Why the last hand-over to the manager was refused. */
  notHanded: null as unknown,
}));
const mutation = vi.hoisted(() => ({
  mutate: () => undefined,
  reset: () => undefined,
  isPending: false,
  isError: false,
  error: null,
}));
vi.mock('../api/leave-queries', () => {
  const query = (over: object) => ({
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => undefined,
    ...over,
  });
  return {
    useLeaveRequest: () => query({ data: answers.request }),
    useLeaveTypes: () => query({ data: answers.types }),
    useLeaveSubstituteCandidates: () => query({ data: undefined }),
    useLeaveSubstituteAsks: () => query({ ...answers.asks, error: new Error('x') }),
    usePendingApprovals: () => query({ data: [] }),
    useLeaveAttachments: () => query({ data: [] }),
    useLeaveInvalidation: () => () => undefined,
    useAnswerLeaveSubstitute: () => ({ ...mutation, error: answers.refusal }),
    useAssignLeaveSubstitute: () => mutation,
    useAttachToLeaveRequest: () => mutation,
    useCancelLeaveRequest: () => mutation,
    useDecideLeaveRequest: () => ({ ...mutation, error: answers.notDecided }),
    useHandLeaveToManager: () => ({ ...mutation, error: answers.notHanded }),
    useReturnLeaveRequest: () => mutation,
  };
});

const ar = (key: string): string => translate('ar', key);

const render = (node: JSX.Element): string => {
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale('ar'));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const samir: LeaveSubstituteDto = {
  state: 'pending',
  employeeId: 'e-2',
  employeeCode: '0010003',
  employeeName: 'سمير علي',
  comment: null,
  answeredAt: null,
};
const request = (
  substitute: LeaveSubstituteDto | null,
  viewer: Partial<LeaveRequestViewerDto>,
): LeaveRequestDto =>
  ({
    id: 'r-1',
    employeeId: 'e-1',
    employeeName: 'منى حسن',
    employeeCode: '0010002',
    typeId: 't-regular',
    typeCode: 'REGULAR',
    startDate: '2026-12-20',
    endDate: '2026-12-20',
    days: 1,
    status: 'pendingManager',
    reason: null,
    attachments: [],
    approvals: [],
    pendingStep: 'manager',
    approvalTrail: null,
    actualReturnDate: null,
    statusDriveOutcome: null,
    cancelReason: null,
    recordedBy: null,
    substitute,
    viewer: {
      as: 'reader',
      mayDecide: false,
      mayAnswerSubstitute: false,
      mayAssignSubstitute: false,
      handsTo: null,
      ...viewer,
    },
    createdAt: '2026-12-10T08:00:00.000Z',
    version: 0,
  }) as unknown as LeaveRequestDto;

beforeEach(() => {
  answers.request = undefined;
  answers.types = [];
  answers.asks = { data: [], isError: false };
  answers.refusal = null;
  answers.notDecided = null;
  answers.notHanded = null;
  seed.act = null;
});

describe('the request’s page', () => {
  const page = (
    substitute: LeaveSubstituteDto | null,
    viewer: Partial<LeaveRequestViewerDto>,
  ): string => {
    answers.request = request(substitute, viewer);
    return render(<LeaveRequestDetailPage />);
  };

  it('offers the colleague named their two answers, and nothing else', () => {
    const html = page(samir, { as: 'substitute', mayAnswerSubstitute: true });
    expect(html).toContain(ar('leave.actions.acceptSubstitute'));
    expect(html).toContain(ar('leave.actions.declineSubstitute'));
    for (const key of ['approve', 'cancel', 'changeSubstitute', 'attach']) {
      expect(html, key).not.toContain(ar(`leave.actions.${key}`));
    }
    expect(html).not.toContain(ar('leave.detail.attachments'));
  });

  it('offers whoever may name one to change them, or to name one where there is none', () => {
    const change = page(samir, { mayAssignSubstitute: true });
    expect(change).toContain(ar('leave.actions.changeSubstitute'));
    expect(change).not.toContain(ar('leave.actions.acceptSubstitute'));
    const none: LeaveSubstituteDto = {
      ...samir,
      state: 'missing',
      employeeId: null,
      employeeCode: null,
      employeeName: null,
    };
    const name = page(none, { mayAssignSubstitute: true });
    expect(name).toContain(ar('leave.actions.assignSubstitute'));
    expect(name).toContain(ar('leave.substitute.managerNames'));
  });

  it('says a refused answer in the dialog, in the reader’s language', () => {
    const said = (refusal: ApiError): string => {
      seed.act = 'acceptSubstitute';
      answers.refusal = refusal;
      return page(samir, { as: 'substitute', mayAnswerSubstitute: true });
    };
    const closed = new ApiError('BUSINESS_RULE_VIOLATION', 'leave request violates', 422, [
      { code: 'substituteClosed', message: 'x' },
    ]);
    expect(said(closed)).toContain(ar('leave.rule.substituteClosed'));
    const stale = said(new ApiError('STALE_DOCUMENT', 'modified by someone else', 409));
    expect(stale).toContain('role="alert"');
    expect(stale).not.toContain('modified by someone else');
  });

  it('offers the decision by the server’s answer, and to no other reader of a pending request', () => {
    const [approve, reject] = [ar('leave.actions.approve'), ar('leave.actions.reject')];
    const decider = page(null, { mayDecide: true });
    expect(decider).toContain(`>${approve}<`);
    expect(decider).toContain(`>${reject}<`);
    const reader = page(null, {});
    expect(reader).not.toContain(`>${approve}<`);
    expect(reader).not.toContain(`>${reject}<`);
  });

  it('offers HR to hand it to the manager there is now, naming them before it goes', () => {
    const hand = `>${ar('leave.actions.handToManager')}<`;
    const handsTo = [{ ar: 'نادية رمزي', en: 'Nadia Ramzy' }];
    expect(page(null, { mayDecide: true, handsTo })).toContain(hand);
    const asked = (
      types: typeof answers.types,
      over: Partial<LeaveRequestViewerDto> = {},
    ): string => {
      seed.act = 'handToManager';
      answers.types = types;
      return page(null, { mayDecide: true, handsTo, ...over });
    };
    const [final, thenHr] = [ar('leave.handOver.final'), ar('leave.handOver.thenHr')];
    const dialog = asked([{ id: 't-regular', approvalShape: 'managerOnly' }]);
    expect(dialog).toContain(ar('leave.confirm.handToManager'));
    expect(dialog).toContain('نادية رمزي');
    expect(dialog).toContain(final);
    // Nothing is written on a hand-over, so nothing is asked for.
    expect(dialog).not.toContain('<textarea');
    expect(asked([{ id: 't-regular', approvalShape: 'managerThenHr' }])).toContain(thenHr);
    // Who may not read the types is told neither, rather than the wrong one.
    const unknown = asked(undefined);
    expect(unknown).not.toContain(final);
    expect(unknown).not.toContain(thenHr);
    expect(unknown).toContain(ar('leave.handOver.meanwhile'));
    // The request moved while the question was open: it says so, and there is nothing to confirm.
    const closed = ar('leave.rule.handOverClosed');
    const confirmIsOff = new RegExp(`<button[^>]*disabled=""[^>]*>[^<]*${ar('common.confirm')}`);
    const moved = asked([], { handsTo: null });
    expect(moved).toContain(closed);
    expect(moved).toMatch(confirmIsOff);
    // The manager left while it was open.
    const left = asked([], { handsTo: [] });
    expect(left).toContain(ar('leave.rule.noManager'));
    expect(left).not.toContain(closed);
    expect(left).toMatch(confirmIsOff);
    // The server's own refusal says it already, and it is said once.
    answers.notHanded = new ApiError('BUSINESS_RULE_VIOLATION', 'x', 422, [
      { code: 'handOverClosed', message: 'x' },
    ]);
    expect(asked([], { handsTo: null }).split(closed)).toHaveLength(2);
  });

  it('says that there is no manager in place of the button, and nothing to another reader', () => {
    const [hand, none] = [ar('leave.actions.handToManager'), ar('leave.detail.noManager')];
    const alone = page(null, { mayDecide: true, handsTo: [] });
    expect(alone).not.toContain(hand);
    expect(alone).toContain(none);
    const reader = page(null, {});
    expect(reader).not.toContain(hand);
    expect(reader).not.toContain(none);
  });

  it('says a refused decision once, in the dialog', () => {
    seed.act = 'approve';
    answers.notDecided = new ApiError('FORBIDDEN', 'this step requires leave.approve', 403);
    const html = page(null, { mayDecide: true });
    expect(html.split(errorMessage(answers.notDecided, 'ar')).length - 1).toBe(1);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('this step requires leave.approve');
  });

  it('says nothing about a substitute where HR asks for none', () => {
    const html = page(null, {});
    expect(html).not.toContain(ar('leave.request.substitute'));
    expect(html).not.toContain(ar('leave.actions.assignSubstitute'));
  });
});

describe('«الاعتمادات»', () => {
  const inbox = (): string => render(<ApprovalsInboxPage />);
  const headings = (html: string): string[] =>
    [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/gu)].map((match) => match[1] ?? '');

  it('names two lists only when the reader is asked to cover for somebody', () => {
    expect(headings(inbox())).toEqual([]);
    answers.asks = { data: [request(samir, {})], isError: false };
    const html = inbox();
    expect(headings(html)).toEqual([
      ar('leave.approvals.substituteTitle'),
      ar('leave.approvals.subtitle'),
    ]);
    expect(html).toContain('منى حسن');
  });

  it('shows that the asks could not be read rather than none', () => {
    answers.asks = { data: undefined, isError: true };
    const html = inbox();
    expect(html).toContain(ar('leave.approvals.substituteTitle'));
    expect(html).toContain(ar('common.retry'));
  });
});

describe('the manager’s list of colleagues', () => {
  const candidate = (over: Partial<LeaveSubstituteCandidateDto>): LeaveSubstituteCandidateDto => ({
    employeeId: 'e-2',
    code: '0010003',
    name: 'سمير علي',
    jobTitle: null,
    department: { ar: 'الحسابات', en: 'Accounts' },
    ...over,
  });
  const picker = (data: LeaveSubstituteCandidateDto[] | undefined, isError = false): string =>
    render(
      <SubstitutePicker
        candidates={{ data, isError, error: new Error('x'), refetch: () => undefined }}
        value=""
        onChange={() => undefined}
      />,
    );

  it('lists them under their departments', () => {
    const html = picker([
      candidate({}),
      candidate({ employeeId: 'e-9', name: 'هاني', department: { ar: 'التشغيل', en: 'Ops' } }),
    ]);
    expect(html).toContain('<optgroup label="الحسابات">');
    expect(html).toContain('<optgroup label="التشغيل">');
  });

  it('says that nobody is free, and offers a retry when it could not be read', () => {
    expect(picker([])).toContain(ar('leave.substitute.nobodyFree'));
    expect(picker(undefined, true)).toContain(ar('common.retry'));
    expect(picker(undefined)).not.toContain(ar('leave.substitute.nobodyFree'));
  });
});
