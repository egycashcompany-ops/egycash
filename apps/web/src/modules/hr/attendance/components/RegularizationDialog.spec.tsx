// The regularization dialog (offline-mode design §3.7, §3.10, §3.11, §6): a markup spec of the
// dialog, and its rules (`regularization-form.ts`).
//   · it queues only without `employeeId`: a self-service filing waits in the phone's send queue
//     when no session can send it now, under the id the dialog made as it opened; HR's direct edit
//     is never queued, carries no id, and in airplane mode fails at once and is never sent later;
//   · the request id: kept across a send whose answer was lost, replaced once the server answered
//     or the form was edited; a restored draft keeps its own; `queue.editResend` gets a new one;
//   · `queue.sameDay` warns, without blocking, of a request under review for that day;
//   · the draft: registered with the lock only in self-service mode, and taken back on opening.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type AttendanceRegularizationDto, type Locale, type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { queryClient as appQueryClient } from '../../../../shared/lib/query-client';
import { authSlice, signedIn } from '../../../../store/authSlice';
import { localeSlice } from '../../../../store/localeSlice';
import { createRegularization } from '../api/attendance-api';
import { myRegularizationsQuery } from '../api/attendance-queries';
import { RegularizationDialog } from './RegularizationDialog';
import {
  fileRegularization,
  filingRoute,
  formFromDraft,
  formFromQueued,
  formInvalid,
  formOf,
  pendingSameDay,
  requestIdAfterEdit,
  requestIdAfterFailure,
  type RegularizationForm,
} from './regularization-form';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const ID = '6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6';
const NEW_ID = '1c7a0f3b-4d5e-4f60-9b0c-1d2e3f4a5b6c';
const DAY = '2026-12-14';
const ME: MeDto = {
  id: 'user-1',
  email: null,
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'emp-1',
  permissions: { 'attendance.requestRegularization': 'own' },
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

const FORM: RegularizationForm = {
  workDate: DAY,
  inAt: `${DAY}T09:00`,
  outAt: `${DAY}T17:00`,
  reason: 'forgot the reader',
  clientRequestId: ID,
};

const pending = (status: AttendanceRegularizationDto['status']): AttendanceRegularizationDto =>
  ({
    id: 'reg-1',
    employeeId: 'emp-1',
    workDate: DAY,
    proposedInAt: `${DAY}T07:00:00.000Z`,
    proposedOutAt: `${DAY}T15:00:00.000Z`,
    reason: 'earlier',
    status,
    postFreeze: false,
    direct: false,
  }) as AttendanceRegularizationDto;

const render = (
  node: JSX.Element,
  { locale = 'ar', filed = [] }: { locale?: Locale; filed?: AttendanceRegularizationDto[] } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  store.dispatch(signedIn(ME));
  const client = new QueryClient();
  client.setQueryData(myRegularizationsQuery({ page: 1, pageSize: 25 }).queryKey, {
    items: filed,
    meta: { page: 1, pageSize: 25, totalItems: filed.length, totalPages: 1 },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </Provider>,
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('the dialog', () => {
  it('files for the caller without employeeId, and as HR’s direct edit with one', () => {
    const own = render(<RegularizationDialog workDate={DAY} onClose={() => undefined} />);
    expect(own).toContain('data-regularization="self"');
    expect(own).toContain(translate('ar', 'attendance.reg.title'));
    const direct = render(
      <RegularizationDialog workDate={DAY} employeeId="emp-2" onClose={() => undefined} />,
    );
    expect(direct).toContain('data-regularization="direct"');
    expect(direct).toContain(translate('ar', 'attendance.reg.directHint'));
  });

  it('warns, without blocking, of a request under review for that day (`queue.sameDay`)', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = render(<RegularizationDialog workDate={DAY} onClose={() => undefined} />, {
        locale,
        filed: [pending('pendingManager')],
      });
      expect(html).toContain('data-same-day="true"');
      expect(html).toContain(translate(locale, 'platform.offline.queue.sameDay'));
    }
    const decided = render(<RegularizationDialog workDate={DAY} onClose={() => undefined} />, {
      filed: [pending('approved')],
    });
    expect(decided).not.toContain('data-same-day');
    // HR's direct edit is a decision about another person's day: it says nothing of the caller's.
    const direct = render(
      <RegularizationDialog workDate={DAY} employeeId="emp-2" onClose={() => undefined} />,
      { filed: [pending('pendingHr')] },
    );
    expect(direct).not.toContain('data-same-day');
  });

  it('opens on a refused queued filing’s form for `queue.editResend`', () => {
    const html = render(
      <RegularizationDialog
        workDate={DAY}
        resend={{
          itemId: ID,
          body: {
            workDate: `${DAY}T00:00:00.000Z`,
            proposedInAt: new Date(`${DAY}T08:30`).toISOString(),
            proposedOutAt: new Date(`${DAY}T16:45`).toISOString(),
            reason: 'the refused one',
          },
        }}
        onClose={() => undefined}
      />,
    );
    expect(html).toContain(`value="${DAY}T08:30"`);
    expect(html).toContain(`value="${DAY}T16:45"`);
    expect(html).toContain('the refused one');
  });

  it('saves its draft at a lock and takes it back on opening, in self-service mode only', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./RegularizationDialog.tsx', import.meta.url)),
      'utf8',
    );
    expect(source).toMatch(
      /if \(direct\) return undefined;\s*return onBeforeLock\(async \(\) => \{\s*await saveDraft\(REGULARIZATION_QUEUE_KIND, current\.current\);/,
    );
    expect(source).toMatch(
      /if \(direct \|\| resendId !== undefined \|\| userId === null\) return undefined;[\s\S]*?takeDraft\(REGULARIZATION_QUEUE_KIND, userId\)/,
    );
  });
});

describe('where a filing goes', () => {
  it.each([
    [false, true, 'signedIn', 'send'],
    [false, false, 'signedIn', 'queue'],
    [false, true, 'offline', 'queue'],
    [false, false, 'offline', 'queue'],
    [true, true, 'signedIn', 'send'],
    [true, false, 'signedIn', 'send'],
    [true, false, 'offline', 'send'],
  ] as const)('direct %s, online %s, %s: %s', (direct, online, status, route) => {
    expect(filingRoute({ direct, online, status })).toBe(route);
  });

  const deps = () => ({
    queue: vi.fn(
      async (_input: { kind: string; userId: string; body: unknown; id: string }) => ({}),
    ),
    send: vi.fn(async (_body: unknown) => ({})),
  });

  it('a self-service filing not online waits in the queue, under the dialog’s own id', async () => {
    const put = deps();
    expect(
      await fileRegularization(
        { form: FORM, online: false, status: 'signedIn', userId: ME.id },
        put,
      ),
    ).toBe('queued');
    expect(put.send).not.toHaveBeenCalled();
    expect(put.queue).toHaveBeenCalledTimes(1);
    const queued = put.queue.mock.calls[0]?.[0];
    expect(queued).toMatchObject({ kind: 'attendanceRegularization', userId: ME.id, id: ID });
    expect(queued?.body).not.toHaveProperty('employeeId');
    expect(queued?.body).toMatchObject({ reason: 'forgot the reader' });
  });

  it('so does one filed from the open copy, with no session, the network back or not', async () => {
    const put = deps();
    await fileRegularization({ form: FORM, online: true, status: 'offline', userId: ME.id }, put);
    expect(put.queue).toHaveBeenCalledTimes(1);
    expect(put.send).not.toHaveBeenCalled();
  });

  it('online with a session it is sent, carrying its clientRequestId', async () => {
    const put = deps();
    expect(
      await fileRegularization(
        { form: FORM, online: true, status: 'signedIn', userId: ME.id },
        put,
      ),
    ).toBe('sent');
    expect(put.queue).not.toHaveBeenCalled();
    expect(put.send.mock.calls[0]?.[0]).toMatchObject({ clientRequestId: ID });
  });

  it('where it cannot wait (no copy of this account), it is sent, and fails at once', async () => {
    const put = deps();
    put.queue.mockRejectedValueOnce(new Error('no copy'));
    put.send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(
      fileRegularization({ form: FORM, online: false, status: 'signedIn', userId: ME.id }, put),
    ).rejects.toBeInstanceOf(TypeError);
    expect(put.send).toHaveBeenCalledTimes(1);
  });

  it('HR’s direct edit in airplane mode fails at once and is never queued, nor sent later', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetch = vi.fn((_url: unknown, _init?: RequestInit) =>
      Promise.reject(new TypeError('Failed to fetch')),
    );
    vi.stubGlobal('fetch', fetch);
    onlineManager.setOnline(false);
    const queue = vi.fn(async () => ({}));
    // The dialog's mutation, as the app runs every mutation (`networkMode: 'always'`, ADR-044).
    const mutation = appQueryClient.getMutationCache().build(appQueryClient, {
      mutationFn: createRegularization,
    });

    const filing = fileRegularization(
      { form: FORM, employeeId: 'emp-2', online: false, status: 'signedIn', userId: ME.id },
      { queue, send: (body) => mutation.execute(body) },
    );
    await expect(filing).rejects.toBeInstanceOf(TypeError);

    expect(queue).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(sent).toMatchObject({ employeeId: 'emp-2' });
    expect(sent).not.toHaveProperty('clientRequestId');
    expect(mutation.state.isPaused).toBe(false);
    // It never left: worded as the action that needs a connection (`OFFLINE`).
    expect(errorMessage(mutation.state.error, 'en')).toBe(
      'This action needs an internet connection.',
    );

    // The network back: nothing is sent behind the person's back.
    onlineManager.setOnline(true);
    await appQueryClient.resumePausedMutations();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('the request id', () => {
  const newId = () => NEW_ID;

  it('is made when the dialog opens', () => {
    expect(formOf(DAY, newId)).toEqual({
      workDate: DAY,
      inAt: `${DAY}T09:00`,
      outAt: `${DAY}T17:00`,
      reason: '',
      clientRequestId: NEW_ID,
    });
  });

  it('is kept across a send whose answer was lost, and replaced once the server answered', () => {
    expect(requestIdAfterFailure(new TypeError('Failed to fetch'), ID, newId)).toBe(ID);
    expect(requestIdAfterFailure(new ApiError('INTERNAL', 'down', 503), ID, newId)).toBe(ID);
    expect(requestIdAfterFailure(new ApiError('TIMEOUT', 'slow', 408), ID, newId)).toBe(ID);
    expect(requestIdAfterFailure(new ApiError('BUSINESS_RULE', 'pending', 422), ID, newId)).toBe(
      NEW_ID,
    );
    expect(requestIdAfterFailure(new ApiError('VALIDATION_ERROR', 'no', 400), ID, newId)).toBe(
      NEW_ID,
    );
  });

  it('is replaced after an edit of a filing whose outcome is unknown, and only then', () => {
    expect(requestIdAfterEdit({ ...FORM, reason: 'changed' }, FORM, newId).clientRequestId).toBe(
      NEW_ID,
    );
    // The same filing again (spaces around the reason are not sent): the same id.
    expect(requestIdAfterEdit({ ...FORM, reason: ' forgot the reader ' }, FORM, newId)).toEqual({
      ...FORM,
      reason: ' forgot the reader ',
    });
    // Nothing held: an edit before any send keeps the id the dialog made.
    expect(requestIdAfterEdit({ ...FORM, reason: 'changed' }, null, newId).clientRequestId).toBe(
      ID,
    );
  });

  it('is the draft’s own when a draft is restored, and a new one for `queue.editResend`', () => {
    expect(formFromDraft(FORM)).toEqual(FORM);
    expect(formFromDraft({ ...FORM, workDate: 'not a day' })).toBeNull();
    expect(formFromDraft(null)).toBeNull();
    const resent = formFromQueued(
      {
        workDate: `${DAY}T00:00:00.000Z`,
        proposedInAt: new Date(`${DAY}T09:15`).toISOString(),
        proposedOutAt: new Date(`${DAY}T17:30`).toISOString(),
        reason: 'refused',
      },
      newId,
    );
    expect(resent).toEqual({
      workDate: DAY,
      inAt: `${DAY}T09:15`,
      outAt: `${DAY}T17:30`,
      reason: 'refused',
      clientRequestId: NEW_ID,
    });
    expect(formFromQueued({ reason: 'no dates' }, newId)).toBeNull();
  });

  it('is filed only with a reason and the out after the in', () => {
    expect(formInvalid(FORM)).toBe(false);
    expect(formInvalid({ ...FORM, reason: 'ab' })).toBe(true);
    expect(formInvalid({ ...FORM, outAt: FORM.inAt })).toBe(true);
  });
});

describe('`queue.sameDay`', () => {
  it('a request under review that day, filed or queued; never a decided one', () => {
    expect(pendingSameDay(DAY, [pending('pendingManager')], [])).toBe(true);
    expect(pendingSameDay(DAY, [pending('pendingHr')], [])).toBe(true);
    expect(pendingSameDay(DAY, [pending('approved'), pending('rejected')], [])).toBe(false);
    expect(pendingSameDay(DAY, [], [`${DAY}T00:00:00.000Z`])).toBe(true);
    expect(pendingSameDay('2026-12-15', [pending('pendingManager')], [DAY])).toBe(false);
  });
});
