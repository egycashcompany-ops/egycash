// The posting of a stock document, as the dialog over its record holds it: a goods receipt's, a supplier
// return's and an opening balance's (written once since P6.W4a, and three times before it). A posting moves
// stock and no act takes it back, so a press is never repeated on the same reading:
//   • A PRESS NO ANSWER CAME TO may have landed, over a close too. The confirm waits until the record is read
//     again, and stays shut while that reading has failed. Where the record then shows it posted, the dialog
//     closes and says in whose name it stands.
//   • A VERSION THAT MOVES UNDER THE OPEN DIALOG is said, and the press is not held: what the dialog lists is
//     drawn from the live record, and the next press carries its version.
//   • THE PRESS IS HELD WHENEVER THE RECORD NOW LISTS NO POSTING that this reader may make, whether its version
//     moved or not.
// Each document brings its words, its mutation and the words of its refusals; what stands in the dialog is its
// own. An adjustment is posted by its decision, whose dialog asks more and is not written on this.
//
// It has a file of its own, and is not one more of `act-dialogs.ts`, on which it stands as the dialogs do.
import { useEffect, useState } from 'react';
import { type AdministrationPostingStatus } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored } from '../lib/refusals';
import { usePress, type AdministrationDialogFrame } from './AdministrationDialogFrame';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
  type ListedActs,
} from './act-dialogs';

/** What the page hands the dialog of a posting, beside the record. */
export interface PostingDialog {
  open: boolean;
  onClose: () => void;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** The record is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

interface PostingRecord extends ListedActs {
  id: string;
  version: number;
  status: AdministrationPostingStatus;
  postedByUserId: string | null;
}

/** What one document brings. `T` is a refused press as its dialogs hold it, with the record it was made on. */
interface PostingOf<T extends { error: unknown }> {
  /** Where its words are: `dialogs.post`, `acts.post`, `outcomes.posted`, `refusals` and `reasons` under it. */
  words: string;
  /** What names it once its dialog is gone. */
  name: string;
  /**
   * Whether one still listed and held is said by its reason though the record moved on. On the version the
   * reader was told of it always is.
   */
  saysReason: boolean;
  refused: (error: unknown) => T;
  /** The record a refused press was made on. */
  madeOn: (refused: T) => { version: number };
  /** Why a press was refused, in words. */
  say: (refused: T) => string;
  send: (act: { id: string; body: { version: number } }) => Promise<unknown>;
  /** Says the outcome, and on a 204 (`answered` undefined) that the document is out of reach now. */
  sayOutcome: (outcome: string, answered: unknown) => void;
}

/** What the posting's dialog takes of its frame, all but what stands in it. */
export const usePosting = <T extends { error: unknown }>(
  { open, onClose, unread, rereading }: PostingDialog,
  record: PostingRecord,
  { words, name, saysReason, refused, madeOn, say, send, sayOutcome }: PostingOf<T>,
): Omit<Parameters<typeof AdministrationDialogFrame>[0], 'children'> => {
  const t = useT();
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const [sending, press] = usePress();
  const title = t(`${words}.dialogs.post.title`);
  const [failure, setFailure] = useRefusedPress<T>(open, { act: title, of: name }, say);
  /**
   * A press no answer came to, until the record moves on. A close forgets a refusal; this one may have
   * moved the stock, so the next opening of the dialog waits for the same reading.
   */
  const [lost, setLost] = useState<T | null>(null);
  /** The version the reader has been told of: the one they opened the dialog on, or last pressed on. */
  const [seen, setSeen] = useState(record.version);
  useEffect(() => {
    if (open) return;
    setSeen(record.version);
    // Told on this opening, or read while the dialog was closed: the next one is on another version.
    if (lost !== null && madeOn(lost).version !== record.version) setLost(null);
  }, [open, record.version]);
  const pressed = failure ?? lost;
  /** A press the server never confirmed, on a record that stands posted: it landed, or another's did. */
  const mine = record.postedByUserId === readerId;
  const landed =
    pressed !== null &&
    record.status === 'posted' &&
    (mine || lost !== null || maybeStored(pressed.error));
  const required = useRequiredFields([], open);
  const listed = actOf(record, 'post');
  /** Why the record offers this reader no posting now: its own reason while listed, else that it moved on. */
  const heldWords =
    (saysReason || seen === record.version) && listed?.reason
      ? t(`${words}.reasons.${listed.reason}`)
      : t(`${words}.refusals.moved`);
  useClosedWhenActGone(open, landed ? null : pressed, record, 'post', heldWords, onClose);
  useClosedWhenLanded(
    open,
    landed,
    t(`${words}.outcomes.posted`),
    t(`${words}.dialogs.post.${mine ? 'landed' : 'overtaken'}`),
    onClose,
  );
  const failedOn = failure === null ? undefined : madeOn(failure);
  const waits =
    landed ||
    awaitsReread(failure?.error, failedOn, record, rereading) ||
    awaitsReread(
      lost?.error,
      lost === null ? undefined : madeOn(lost),
      record,
      rereading,
      maybeStored,
    );
  /** While a press is out the record may already show what it made. */
  const held = !sending && listed?.enabled !== true;
  const moved = !sending && seen !== record.version;
  const stale = rereadFailed(unread, failedOn, record);
  const alert = held
    ? heldWords
    : moved
      ? t(`${words}.refusals.stale`)
      : failure === null
        ? null
        : alertOf(failure.error, t(`${words}.refusals.${stale ? 'staleUnread' : 'stale'}`), () =>
            say(failure),
          );
  /** A moved version the page could not read again says so in its own words. */
  const saysUnread = isStaleRefusal(failure?.error) && stale;
  const said = [
    ...(alert === null ? [] : [alert]),
    ...(unread && !saysUnread ? [t(`${words}.dialogs.post.unread`)] : []),
  ];

  const save = (): Promise<void> =>
    press(async () => {
      setFailure(null);
      setLost(null);
      setSeen(record.version);
      try {
        const answered = await send({ id: record.id, body: { version: record.version } });
        sayOutcome(t(`${words}.outcomes.posted`), answered);
        onClose();
      } catch (error) {
        const answer = refused(error);
        // A press that never left says nothing of the one before it, which is still not known.
        setLost(maybeStored(error) ? answer : lost);
        setFailure(answer);
      }
    });

  return {
    open,
    onClose,
    size: 'lg',
    title,
    required,
    onSave: save,
    busy: sending || waits,
    error: waits || said.length === 0 ? null : said.join('\n'),
    saveLabel: t(`${words}.acts.post`),
    saveDisabled: unread || held,
  };
};
