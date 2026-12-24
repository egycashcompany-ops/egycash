// What the dialogs of a document's acts share (P2.W1; one home for both documents since P3.W1): a
// purchase request's and an RFQ's, each on `AdministrationDialogFrame`. A refused press is said in
// the dialog, a moved version in the document's own words; and once the record re-read behind the
// dialog no longer lists the act enabled — a race lost to another act on it — there is nothing left
// to press, so the dialog closes and says so. Until that re-read answers, a press refused for a moved
// version waits for it. A press no answer came to may have landed: where the re-read shows it did, an
// order's dialogs, and the cancel of a part of either document, close too, saying in whose name it
// stands. Each document hands in its words and its listed acts.
import { useEffect } from 'react';
import { type AdministrationAvailableActionDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { toast } from '../../../shared/ui/toast/toast-store';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal } from '../lib/refusals';

/** A document as its dialogs read it: the acts the server lists on it. */
export interface ListedActs {
  availableActions: AdministrationAvailableActionDto[];
}

/** The alert for a refused press, or null: `stale` for a moved version, else what `say` answers. */
export const alertOf = <T>(failure: unknown, stale: T, say: (failure: unknown) => T): T | null => {
  if (failure === null) return null;
  return isStaleRefusal(failure) ? stale : say(failure);
};

/**
 * Whether the page still shows the version a press was refused on: `pressedOn` is the record it was
 * made on, `record` the one on the page.
 */
const stillShown = (
  pressedOn: { version: number } | undefined,
  record: { version: number },
): boolean => pressedOn?.version === record.version;

/**
 * Whether a press refused for a moved version still waits for the record to be read again. Until that
 * answers nothing true can be said of the page, and the confirm would send the refused version once
 * more: the dialog says nothing, and its confirm waits. `moved` says which refusals speak of the
 * page: a moved version's alone, unless the dialog words others so too.
 */
export const awaitsReread = (
  refused: unknown,
  pressedOn: { version: number } | undefined,
  record: { version: number },
  rereading: boolean,
  moved: (refused: unknown) => boolean = isStaleRefusal,
): boolean => rereading && moved(refused) && stillShown(pressedOn, record);

/**
 * Whether the re-read a refused press asked for came to nothing, so the page still shows what was
 * refused. The record's last read failing (`unread`) does not say so alone: once a newer version is
 * on the page, a later read that fails — a scan's, a signal's — takes nothing back, and the next
 * press carries that version.
 */
export const rereadFailed = (
  unread: boolean,
  pressedOn: { version: number } | undefined,
  record: { version: number },
): boolean => unread && stillShown(pressedOn, record);

/**
 * Whether an act's dialog, refused while open, has nothing left to send: the record as its re-read
 * now shows it no longer lists the act enabled, so its confirm would only be refused again. The
 * server's list decides, as for every button (P2 plan §4.4).
 */
export const actGoneAfterRefusal = (
  open: boolean,
  failure: unknown,
  record: ListedActs,
  key: string,
): boolean => open && failure !== null && actOf(record, key)?.enabled !== true;

/**
 * A refused press re-read the record, which no longer lists this act enabled: the dialog closes,
 * saying why as its outcome. Watched on the record handed in, which the re-read replaces. The toast
 * cuts its title to one line, so the title is short and the sentence — `moved`, which names the
 * document — is its description, which wraps.
 */
export const useClosedWhenActGone = (
  open: boolean,
  failure: unknown,
  record: ListedActs,
  key: string,
  moved: string,
  onClose: () => void,
): void => {
  const t = useT();
  useEffect(() => {
    if (!actGoneAfterRefusal(open, failure, record, key)) return;
    toast.error(t('administration.purchaseRequests.refusals.movedTitle'), moved);
    onClose();
  }, [open, failure, record, key]);
};

/**
 * A press the server never confirmed, which the record read again shows done: the dialog closes, and
 * says what was done (`outcome`) and in whose name it stands (`whose`).
 */
export const useClosedWhenLanded = (
  open: boolean,
  landed: boolean,
  outcome: string,
  whose: string,
  onClose: () => void,
): void => {
  useEffect(() => {
    if (!open || !landed) return;
    toast.info(outcome, whose);
    onClose();
  }, [open, landed]);
};
