// The regularization dialog's rules, kept apart from the dialog because they are the part with a
// rule in it and the part a node test can reach (offline-mode design §3.7, §3.10, §3.11; the IT
// vehicle check's `vehicle-check-form.ts` is the precedent).
//
// WHERE A FILING GOES. HR's direct edit (D7, an `employeeId`) is a decision: it is always sent, so
// without a network it fails at once like every other mutation (ADR-044) and is never queued. A
// self-service filing is sent while a session can send it now (signed in, online); otherwise it
// waits in the phone's send queue («بانتظار الإرسال»), which sends it once a session is live again.
//
// THE REQUEST ID. A self-service filing carries a `clientRequestId` made when the dialog opens,
// online too: a send whose answer was lost (a weak network, a double tap) is sent again with the
// SAME id, and the server answers with the request it already filed (200), never a second one. So
// the id is kept exactly when the outcome is unknown, and replaced whenever the server has
// answered: a refused send filed nothing, and the next one is a new filing. A held id is also
// replaced as soon as the form is EDITED: the edited filing is another one, and sent under the held
// id it would only bring the first one back. A queued item's id is that id: the queue sends it
// under it. HR's direct edit carries none (the contract refuses the two together).
import {
  type AttendanceRegularizationDto,
  type CreateAttendanceRegularization,
} from '@ecms/contracts';
import { sendQueue, useQueue, type Queue } from '../../../../platform/offline/send-queue/queue';
import { ApiError } from '../../../../shared/lib/api-client';
import { useAppSelector } from '../../../../store';
import { type AuthStatus } from '../../../../store/authSlice';
import { REGULARIZATION_QUEUE_KIND } from '../../offline';

/** What the dialog holds while it is filled — and what a draft keeps at a lock (§3.4). */
export interface RegularizationForm {
  /** `YYYY-MM-DD`. */
  workDate: string;
  /** `YYYY-MM-DDTHH:mm`, the phone's local time, as the inputs hold it. */
  inAt: string;
  outAt: string;
  reason: string;
  /** The self-service filing's id (see the top of this file). */
  clientRequestId: string;
}

/**
 * The form a dialog opens on: that day's ordinary span, and a new id. While working times are off
 * no span is ordinary, so both times are the person's to say (`formInvalid` waits for them).
 */
export const formOf = (
  workDate: string,
  newId: () => string,
  workingTimes: boolean,
): RegularizationForm => ({
  workDate,
  inAt: workingTimes ? `${workDate}T09:00` : '',
  outAt: workingTimes ? `${workDate}T17:00` : '',
  reason: '',
  clientRequestId: newId(),
});

/**
 * The form as it is filed. While working times are off the dialog opens on empty times, so nothing on
 * it says which day it was opened for (My Attendance opens it for the period's last): the day filed is
 * the one the person's check-in names, which is the day its scans are counted on. The form itself
 * keeps the day it was opened for, whose draft it is.
 */
export const filedForm = (form: RegularizationForm, workingTimes: boolean): RegularizationForm =>
  workingTimes || form.inAt === '' ? form : { ...form, workDate: form.inAt.slice(0, 10) };

/** Whether the form can be filed: a reason, both instants, and the out after the in. */
export const formInvalid = (form: RegularizationForm): boolean =>
  form.reason.trim().length < 3 || form.inAt === '' || form.outAt === '' || form.outAt <= form.inAt;

/** The self-service filing's body, from the form: the queue kind's body (no `employeeId`). */
export const filingBody = (
  form: RegularizationForm,
): { workDate: Date; proposedInAt: Date; proposedOutAt: Date; reason: string } => ({
  // Dates go over the wire as ISO strings; the schema coerces them (the Leave idiom).
  workDate: new Date(form.workDate),
  proposedInAt: new Date(form.inAt),
  proposedOutAt: new Date(form.outAt),
  reason: form.reason.trim(),
});

/**
 * Where a filing goes (see the top of this file): `send` for HR's direct edit always, and for a
 * self-service filing a session can send now; `queue` for a self-service filing otherwise.
 */
export const filingRoute = ({
  direct,
  online,
  status,
}: {
  direct: boolean;
  online: boolean;
  status: AuthStatus;
}): 'send' | 'queue' => (!direct && (!online || status !== 'signedIn') ? 'queue' : 'send');

/**
 * Whether a self-service filing made now could wait on this phone: it holds a copy of the account
 * shown (the queue's snapshot, read from the copy's plain header, no unlock needed). Without one, a
 * filing made with no network fails at once, so the punch card offers none (`punchRegularize`).
 */
export const useFilingCanWait = (queue: Queue = sendQueue): boolean => {
  const { userId: copyOf } = useQueue(queue);
  const shown = useAppSelector((state) => state.auth.me?.id ?? null);
  return shown !== null && copyOf === shown;
};

/** Whether the server answered a send that failed: then nothing was filed under its id. */
export const serverAnswered = (error: unknown): boolean =>
  error instanceof ApiError && error.status < 500 && error.status !== 408 && error.status !== 429;

/** The id after a failed send: a new one once the server answered, the same one otherwise. */
export const requestIdAfterFailure = (error: unknown, held: string, newId: () => string): string =>
  serverAnswered(error) ? newId() : held;

const sameFiling = (a: RegularizationForm, b: RegularizationForm): boolean =>
  a.workDate === b.workDate &&
  a.inAt === b.inAt &&
  a.outAt === b.outAt &&
  a.reason.trim() === b.reason.trim();

/**
 * The form after an edit. After a send whose outcome is unknown the id is HELD, so sending the
 * same filing again is that filing; once the edited form differs from what went out under the held
 * id, it is another filing, and gets a new id. `sent` is the form that went out under the held id,
 * or null when no id is held.
 */
export const requestIdAfterEdit = (
  edited: RegularizationForm,
  sent: RegularizationForm | null,
  newId: () => string,
): RegularizationForm => {
  if (sent === null || sent.clientRequestId !== edited.clientRequestId) return edited;
  return sameFiling(edited, sent) ? edited : { ...edited, clientRequestId: newId() };
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** A form restored from a draft (§3.4), if the draft is one; its id kept, since nothing was sent. */
export const formFromDraft = (value: unknown): RegularizationForm | null => {
  if (typeof value !== 'object' || value === null) return null;
  const draft = value as Record<string, unknown>;
  const { workDate, inAt, outAt, reason, clientRequestId } = draft;
  if (
    typeof workDate !== 'string' ||
    !DAY.test(workDate) ||
    typeof inAt !== 'string' ||
    (inAt !== '' && !LOCAL.test(inAt)) ||
    typeof outAt !== 'string' ||
    (outAt !== '' && !LOCAL.test(outAt)) ||
    typeof reason !== 'string' ||
    typeof clientRequestId !== 'string'
  ) {
    return null;
  }
  return { workDate, inAt, outAt, reason, clientRequestId };
};

/**
 * The draft a dialog opened for `workDate` takes back: only a draft of that same day. One of
 * another day is not restored, so the dialog files the day it was opened for, never the draft's.
 */
export const draftForDay = (value: unknown, workDate: string): RegularizationForm | null => {
  const restored = formFromDraft(value);
  return restored !== null && restored.workDate === workDate ? restored : null;
};

/**
 * Take back the draft of the day `workDate` from the queue (§3.4): the dialog opened for that day
 * restores it, and a filing of that day deletes it. A draft of another day is neither restored nor
 * deleted: it stays stored for the dialog of its own day, so opening the punch card's
 * `punchRegularize` for today never costs what was typed for another day. Without the copy key
 * nothing is taken, and the draft stays for the unlock (`Queue['takeDraft']`).
 */
export const takeDraftOfDay = async (
  userId: string,
  workDate: string,
  queue: Queue = sendQueue,
): Promise<RegularizationForm | null> =>
  draftForDay(
    await queue.takeDraft(
      REGULARIZATION_QUEUE_KIND,
      userId,
      (value) => draftForDay(value, workDate) !== null,
    ),
    workDate,
  );

const pad = (value: number): string => String(value).padStart(2, '0');

/** An instant as a `datetime-local` input holds it: the phone's own time, to the minute. */
const localInput = (iso: string): string | null => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
};

/**
 * The form `queue.editResend` opens (§3.7): a refused queued filing's body, as it was queued (its
 * JSON form), with a NEW id: the server answered the old one, which filed nothing.
 */
export const formFromQueued = (body: unknown, newId: () => string): RegularizationForm | null => {
  if (typeof body !== 'object' || body === null) return null;
  const { workDate, proposedInAt, proposedOutAt, reason } = body as Record<string, unknown>;
  if (
    typeof workDate !== 'string' ||
    typeof proposedInAt !== 'string' ||
    typeof proposedOutAt !== 'string' ||
    typeof reason !== 'string'
  ) {
    return null;
  }
  const day = workDate.slice(0, 10);
  const inAt = localInput(proposedInAt);
  const outAt = localInput(proposedOutAt);
  if (!DAY.test(day) || inAt === null || outAt === null) return null;
  return { workDate: day, inAt, outAt, reason, clientRequestId: newId() };
};

const PENDING: ReadonlySet<AttendanceRegularizationDto['status']> = new Set([
  'pendingManager',
  'pendingHr',
]);

/**
 * `queue.sameDay`: the cached list already holds a request under review for that day, or the
 * queue one waiting to be sent. It warns, never blocks: the server's own rule decides (422).
 */
export const pendingSameDay = (
  workDate: string,
  filed: readonly AttendanceRegularizationDto[],
  queuedDays: readonly string[],
): boolean =>
  filed.some((row) => PENDING.has(row.status) && row.workDate.slice(0, 10) === workDate) ||
  queuedDays.some((day) => day.slice(0, 10) === workDate);

/** What a filing is made from: the form, and the page it is filed on. */
export interface FilingInput {
  form: RegularizationForm;
  /** HR's direct edit (D7): the other employee. Omitted, the caller files for themselves. */
  employeeId?: string | undefined;
  /** Connectivity is `online`. */
  online: boolean;
  status: AuthStatus;
  /** The account shown: whose copy a queued filing goes into. */
  userId: string | null;
}

/** Where a filing is put. */
export interface FilingDeps {
  /** The send queue's add (`platform/offline/send-queue/queue.ts` `addQueuedItem`). */
  queue: (input: { kind: string; userId: string; body: unknown; id: string }) => Promise<unknown>;
  /** The filing, sent now: the dialog's mutation. */
  send: (body: CreateAttendanceRegularization) => Promise<unknown>;
}

/**
 * File one regularization (see the top of this file): `queued` when it waits on the phone, `sent`
 * once the server took it. HR's direct edit is always sent, never queued. A self-service filing
 * that should wait but cannot (the phone holds no copy of this account) is sent all the same, and
 * without a network that fails at once, as every mutation does (ADR-044). Rejects as the send does.
 */
export const fileRegularization = async (
  input: FilingInput,
  deps: FilingDeps,
): Promise<'queued' | 'sent'> => {
  const body = filingBody(input.form);
  const { employeeId } = input;
  const direct = employeeId !== undefined;
  // `filingRoute` is the one rule: a direct edit is always `send`, never queued.
  const route = filingRoute({ direct, online: input.online, status: input.status });
  if (route === 'queue' && input.userId !== null) {
    try {
      await deps.queue({
        kind: REGULARIZATION_QUEUE_KIND,
        userId: input.userId,
        body,
        id: input.form.clientRequestId,
      });
      return 'queued';
    } catch {
      // No copy of this account here: it cannot wait on this phone.
    }
  }
  // The direct edit names its employee and carries no request id (the contract refuses the two).
  await deps.send(
    direct ? { ...body, employeeId } : { ...body, clientRequestId: input.form.clientRequestId },
  );
  return 'sent';
};
