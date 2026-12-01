// «حذف بصمة» on a machine's page: one fingerprint of a person, or all of them, off the machine — the
// person and their attendance stay, and the branch server keeps a backup (branch server 1.1.3+,
// `delete_finger`). What the dialog sends and what it says once the branch server has answered.
// React-free, so the rules are tested on their own.
import { type CreateItFpCommand, type ItFpCommandDto, type Locale } from '@ecms/contracts';
import { formatNumber } from '../../../shared/lib/format';

type T = (key: string, params?: Record<string, string | number>) => string;

/** One finger (0–9, as the machine numbers them) or all of the person's fingerprints. */
export type FingerChoice = number | 'all';

/** The request: `params.finger` for one finger, none for all of them. */
export const deleteFingerBody = (
  machineKey: string,
  userId: string,
  choice: FingerChoice,
): CreateItFpCommand => ({
  kind: 'delete_finger',
  machineKey,
  userId,
  ...(choice === 'all' ? {} : { params: { finger: choice } }),
});

/** «Right hand · Index», as the finger picker names it. */
export const fingerLabel = (finger: number, t: T): string =>
  `${t(finger < 5 ? 'it.fp.m.enrol.left' : 'it.fp.m.enrol.right')} · ${t(`it.fp.finger.${finger}`)}`;

/** The confirmation: which fingerprint goes, from whom and from which machine — and what stays. */
export const deleteFingerConfirm = (
  choice: FingerChoice,
  person: { id: string; name: string | null },
  machine: string,
  t: T,
): string => {
  const params = {
    name: person.name ?? t('it.fp.idOf', { id: person.id }),
    id: person.id,
    machine,
  };
  return choice === 'all'
    ? t('it.fp.m.delFinger.confirmAll', params)
    : t('it.fp.m.delFinger.confirmOne', { ...params, finger: fingerLabel(choice, t) });
};

/** How many fingerprints went and how many are left, from the branch server's answer; null if it gave none. */
export const deleteFingerOutcome = (
  c: Pick<ItFpCommandDto, 'kind' | 'status' | 'result'>,
): { deleted: number; left: number } | null => {
  if (c.kind !== 'delete_finger' || c.status !== 'succeeded') return null;
  const r = c.result as { fingers?: unknown; left?: unknown } | null;
  return Array.isArray(r?.fingers) && Array.isArray(r?.left)
    ? { deleted: r.fingers.length, left: r.left.length }
    : null;
};

/** «Deleted 1, 2 left» — on the dialog when it is done, and on the activity lists. */
export const deleteFingerDone = (
  outcome: { deleted: number; left: number },
  t: T,
  locale: Locale,
): string =>
  t('it.fp.m.delFinger.done', {
    deleted: formatNumber(outcome.deleted, locale),
    left: formatNumber(outcome.left, locale),
  });

/** What an activity list says under a command: its outcome where it has one to say, else the branch server's words. */
export const commandNote = (
  c: Pick<ItFpCommandDto, 'kind' | 'status' | 'result' | 'message'>,
  t: T,
  locale: Locale,
): string | null => {
  const outcome = deleteFingerOutcome(c);
  return outcome === null ? c.message : deleteFingerDone(outcome, t, locale);
};
