// The request dialog offers the supporting document only for a type that needs one (sick leave's
// medical certificate): the file picker with the leave files' types and size, and a hint that the
// request is not approved without it. «البديل» is offered only where the preflight lists colleagues to
// choose from. Nothing can be pressed (no DOM), so the chosen type is seeded through `useState`.
// Every type and every name here is invented.
import { type LeaveEligibilityDto, type LeaveTypeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { localeSlice } from '../../../../store/localeSlice';
import { RequestLeaveDialog, leaveFileAllowed } from './RequestLeaveDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

/** The type the dialog starts on: its first `useState('')` is the chosen type. */
const seed = vi.hoisted(() => ({ typeId: null as string | null }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === '' && seed.typeId !== null) {
        const value = seed.typeId;
        seed.typeId = null;
        return actual.useState(value);
      }
      return actual.useState(initial);
    },
  };
});

const type = (over: Partial<LeaveTypeDto>): LeaveTypeDto =>
  ({
    id: 't-regular',
    code: 'REGULAR',
    name: { ar: 'إجازة اعتيادي', en: 'Regular leave' },
    active: true,
    allowHalfDay: false,
    requiresAttachment: false,
    attachmentStage: 'beforeApproval',
    ...over,
  }) as LeaveTypeDto;
const TYPES = [
  type({ id: 't-annual', code: 'ANNUAL', name: { ar: 'إجازة سنوية', en: 'Annual leave' } }),
  type({}),
  type({
    id: 't-sick',
    code: 'SICK',
    name: { ar: 'إجازة مرضية', en: 'Sick leave' },
    requiresAttachment: true,
  }),
];

/** What the preflight answers: nothing until a case says so. */
const preflight = vi.hoisted(() => ({
  data: undefined as LeaveEligibilityDto | undefined,
  isLoading: false,
  errorUpdateCount: 0,
  isFetching: false,
  error: null as unknown,
  refetch: () => undefined,
}));
const mutation = { mutate: () => undefined, isPending: false, isError: false, error: null };
vi.mock('../api/leave-queries', () => ({
  useLeaveTypes: () => ({ data: TYPES }),
  useLeaveEligibility: () => preflight,
  useSubmitLeaveRequest: () => mutation,
  useAttachToLeaveRequest: () => mutation,
}));

const render = (typeId: string, onBehalf = false): string => {
  seed.typeId = typeId;
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <RequestLeaveDialog open onClose={() => undefined} employeeId="e-1" onBehalf={onBehalf} />
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);

beforeEach(() => {
  seed.typeId = null;
  preflight.data = undefined;
  preflight.errorUpdateCount = 0;
});

describe('RequestLeaveDialog — «البديل»', () => {
  const answered = (substitute: LeaveEligibilityDto['substitute']): LeaveEligibilityDto => ({
    days: 1,
    available: 10,
    balanceAfter: 9,
    violations: [],
    substitute,
  });
  const samir = {
    employeeId: 'e-2',
    code: '0010003',
    name: 'سمير علي',
    jobTitle: { ar: 'محاسب', en: 'Accountant' },
    department: { ar: 'الحسابات', en: 'Accounts' },
  };

  it('offers the colleagues the preflight lists, by name, job and code', () => {
    preflight.data = answered({ candidates: [samir] });
    const html = render('t-regular');
    expect(html).toContain(ar('leave.request.substitute'));
    expect(html).toContain('سمير علي — محاسب (0010003)');
    expect(html).toContain(ar('leave.request.substituteHint'));
    expect(render('t-regular', true)).toContain(ar('leave.request.substituteOnBehalfHint'));
  });

  it('says that the manager names one when no colleague is available', () => {
    preflight.data = answered({ candidates: [] });
    const html = render('t-regular');
    expect(html).toContain(ar('leave.request.noSubstitute'));
    expect(html).not.toContain(ar('leave.request.selectSubstitute'));
  });

  it('offers the check again when it fails, on a leave that may ask for one alone', () => {
    preflight.errorUpdateCount = 1;
    preflight.error = new Error('x');
    expect(render('t-regular')).toContain(ar('common.retry'));
    expect(render('t-sick')).not.toContain(ar('common.retry'));
  });

  it('shows nothing to somebody who is asked for none', () => {
    preflight.data = answered(null);
    expect(render('t-regular')).not.toContain(ar('leave.request.substitute'));
  });
});

describe('RequestLeaveDialog — the types', () => {
  it('offers the types somebody can ask for, and «سنوية» is not one', () => {
    const html = render('');
    expect(html).toContain('إجازة اعتيادي');
    expect(html).toContain('إجازة مرضية');
    expect(html).not.toContain('إجازة سنوية');
  });
});

describe('RequestLeaveDialog — the supporting document', () => {
  it("offers the medical certificate for a type that needs one, in the leave files' types", () => {
    const html = render('t-sick');
    expect(html).toContain(ar('leave.request.attachment'));
    expect(html).toContain(ar('leave.request.attachmentHint'));
    expect(html).toContain('accept="application/pdf,image/jpeg,image/png,image/webp"');
  });

  it('takes a dropped file only in the types the server takes', () => {
    for (const type of ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']) {
      expect(leaveFileAllowed({ type })).toBe(true);
    }
    for (const type of ['application/msword', 'image/gif', 'text/plain', '']) {
      expect(leaveFileAllowed({ type })).toBe(false);
    }
    expect(render('t-sick')).not.toContain(ar('leave.request.wrongType'));
  });

  it('offers no file for a type that needs none', () => {
    const html = render('t-regular');
    expect(html).not.toContain(ar('leave.request.attachment'));
    expect(html).not.toContain('type="file"');
  });
});
