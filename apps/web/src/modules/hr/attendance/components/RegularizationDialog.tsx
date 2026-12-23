// Filing a regularization (§7). The employee proposes the day's PUNCH TRUTH — an in and an out —
// and never a derived number: on final approval the proposal becomes `regularization` punches
// (AT-D2 — its own source, not «manual») and the day is recomputed (ADR-027). Two steps follow,
// manager then HR; nothing here can skip either.
//
// SELF-SERVICE, OFFLINE TOO (offline-mode design §3.7). The dialog makes the filing's
// `clientRequestId` when it opens, online too, keeps it across a send whose answer was lost and
// replaces it after an edit or once the server answered (`regularization-form.ts`). Without a
// session that can send it now (not online, or the saved copy open with no session) the filing
// waits in the phone's send queue and `queue.saved` says so; the queue sends it once a session is
// live again. While open it saves its form as a sealed draft at a lock (`onBeforeLock`), and takes
// that draft back when it opens again for the draft's day; a dialog of another day leaves it
// stored, neither restored nor deleted. It warns, without blocking, when a request for that day is
// already under review (`queue.sameDay`). Opened for `queue.editResend` (`resend`), it holds the
// refused item's form under a new id, and the item goes once its edit is sent or queued.
//
// HR'S DIRECT EDIT (D7, `employeeId`) is a decision, approved in the same call: it is never queued,
// carries no request id, and without a network fails at once like every other mutation (ADR-044).
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type AttendanceRegularizationDto, type Locale, type Paginated } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useConnectivity } from '../../../../platform/offline/connectivity';
import { onBeforeLock } from '../../../../platform/offline/offline-lock';
import {
  addQueuedItem,
  newClientRequestId,
  removeQueuedItem,
  saveDraft,
  useQueuedItems,
} from '../../../../platform/offline/send-queue/queue';
import { useAppSelector } from '../../../../store';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { Button } from '../../../../shared/ui';
import { Dialog } from '../../../../shared/ui/Dialog';
import { Field, Input, Textarea } from '../../../../shared/ui/form';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { REGULARIZATION_QUEUE_KIND } from '../../offline';
import {
  myRegularizationsQuery,
  useCreateRegularization,
  useWorkingTimesInForce,
} from '../api/attendance-queries';
import {
  fileRegularization,
  filedForm,
  formFromQueued,
  formInvalid,
  formOf,
  pendingSameDay,
  requestIdAfterEdit,
  requestIdAfterFailure,
  serverAnswered,
  takeDraftOfDay,
  type RegularizationForm,
} from './regularization-form';

/** My Attendance's first page of my own requests: the list the offline copy holds (§3.6). */
const MY_FIRST_PAGE = { page: 1, pageSize: 25 };

/** A refused queued filing, opened for `queue.editResend`. */
export interface RegularizationResend {
  itemId: string;
  /** The item's body, as it was queued (its JSON form). */
  body: unknown;
}

/** What a failed send says: the server's own words, else what is known of a request unanswered. */
const failureText = (error: unknown, locale: Locale): string =>
  error instanceof ApiError && error.message !== '' ? error.message : errorMessage(error, locale);

/** `workDate` is `YYYY-MM-DD`; the two instants default as `formOf` says. */
export const RegularizationDialog = ({
  workDate,
  employeeId,
  resend,
  onClose,
}: {
  workDate: string;
  /** Set only for the HR direct edit (D7) — omitted, the request is filed for the caller. */
  employeeId?: string;
  /** Self-service only: a refused queued filing to edit and send again, under a new id. */
  resend?: RegularizationResend;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  const status = useAppSelector((state) => state.auth.status);
  const online = useConnectivity() === 'online';
  const direct = employeeId !== undefined;
  const workingTimes = useWorkingTimesInForce();
  const create = useCreateRegularization();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<RegularizationForm>(
    () =>
      (!direct && resend !== undefined ? formFromQueued(resend.body, newClientRequestId) : null) ??
      formOf(workDate, newClientRequestId, workingTimes),
  );
  const [queueing, setQueueing] = useState(false);
  // The form as it stands, for the save a lock awaits.
  const current = useRef(form);
  current.current = form;
  // The form that went out under the held id, while its outcome is unknown.
  const sent = useRef<RegularizationForm | null>(null);
  const resendId = resend?.itemId;

  // Self-service: the draft a lock left is taken back as the dialog opens (never for a resend,
  // whose form is the refused item's), and only a draft of the day it was opened for. One of
  // another day is neither restored nor deleted: it stays stored for the dialog of its own day …
  useEffect(() => {
    if (direct || resendId !== undefined || userId === null) return undefined;
    let live = true;
    void takeDraftOfDay(userId, workDate).then(
      (restored) => {
        if (live && restored !== null) setForm(restored);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [direct, resendId, userId, workDate]);

  // … and saved, sealed, at a lock: before the unlock screen unmounts this dialog (§3.4).
  useEffect(() => {
    if (direct) return undefined;
    return onBeforeLock(async () => {
      await saveDraft(REGULARIZATION_QUEUE_KIND, current.current);
    });
  }, [direct]);

  // The home page's punch card opens this before anything asked whether working times are in force:
  // when the answer is yes, the day's ordinary span is filled in, unless something was typed.
  useEffect(() => {
    if (!workingTimes) return;
    setForm((before) =>
      before.inAt === '' && before.outAt === ''
        ? { ...before, inAt: `${before.workDate}T09:00`, outAt: `${before.workDate}T17:00` }
        : before,
    );
  }, [workingTimes]);

  const toFile = filedForm(form, workingTimes);
  const queued = useQueuedItems(REGULARIZATION_QUEUE_KIND);
  const cached = queryClient.getQueryData<Paginated<AttendanceRegularizationDto>>(
    myRegularizationsQuery(MY_FIRST_PAGE).queryKey,
  );
  // No day is chosen yet while the boxes are empty, so there is nothing to warn of.
  const sameDay =
    !direct &&
    (workingTimes || form.inAt !== '') &&
    pendingSameDay(
      toFile.workDate,
      cached?.items ?? [],
      queued
        .filter((item) => item.id !== resendId)
        .flatMap((item) => {
          const day = (item.body as { workDate?: unknown } | null)?.workDate;
          return typeof day === 'string' ? [day] : [];
        }),
    );

  const edit = (change: Partial<RegularizationForm>): void =>
    setForm((before) =>
      requestIdAfterEdit({ ...before, ...change }, sent.current, newClientRequestId),
    );

  /**
   * A self-service filing went (sent or queued): a draft of the day it filed goes, and the item it
   * replaces. A draft of another day stays, as on opening.
   */
  const afterFiled = async (filed: RegularizationForm): Promise<void> => {
    if (direct) return;
    if (userId !== null) await takeDraftOfDay(userId, filed.workDate).catch(() => undefined);
    if (resendId !== undefined) await removeQueuedItem(resendId).catch(() => undefined);
  };

  const invalid = formInvalid(form);
  const busy = create.isPending || queueing;

  const submit = (): void => {
    if (invalid || busy) return;
    setQueueing(true);
    if (!direct) sent.current = form;
    void fileRegularization(
      { form: toFile, employeeId, online, status, userId },
      { queue: addQueuedItem, send: (body) => create.mutateAsync(body) },
    ).then(
      async (outcome) => {
        sent.current = null;
        await afterFiled(form);
        if (outcome === 'queued') toast.info(t('platform.offline.queue.saved'));
        setQueueing(false);
        onClose();
      },
      (error: unknown) => {
        setQueueing(false);
        if (direct) return;
        // Answered: nothing was filed, and the next send is a new filing. Unanswered: the same id.
        if (serverAnswered(error)) sent.current = null;
        setForm((before) => ({
          ...before,
          clientRequestId: requestIdAfterFailure(error, before.clientRequestId, newClientRequestId),
        }));
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={direct ? t('attendance.reg.directTitle') : t('attendance.reg.title')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy} disabled={invalid}>
            {t('attendance.reg.submit')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3" data-regularization={direct ? 'direct' : 'self'}>
        {direct && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('attendance.reg.directHint')}
          </p>
        )}
        {sameDay && (
          <p
            role="status"
            data-same-day="true"
            className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100"
          >
            {t('platform.offline.queue.sameDay')}
          </p>
        )}
        <Field label={t('attendance.reg.in')}>
          <Input
            type="datetime-local"
            value={form.inAt}
            onChange={(e) => edit({ inAt: e.target.value })}
            aria-label={t('attendance.reg.in')}
          />
        </Field>
        <Field label={t('attendance.reg.out')}>
          <Input
            type="datetime-local"
            value={form.outAt}
            onChange={(e) => edit({ outAt: e.target.value })}
            aria-label={t('attendance.reg.out')}
          />
        </Field>
        <Field label={t('attendance.reg.reason')}>
          <Textarea
            rows={2}
            value={form.reason}
            onChange={(e) => edit({ reason: e.target.value })}
            aria-label={t('attendance.reg.reason')}
          />
        </Field>
        {create.isError && (
          <p role="alert" className="text-sm text-red-600">
            {failureText(create.error, locale)}
          </p>
        )}
      </div>
    </Dialog>
  );
};
