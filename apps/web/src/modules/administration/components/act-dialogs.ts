// What the dialogs of a document's acts share (P2.W1; one home since P3.W1): a purchase request's, an
// RFQ's, a purchase order's, a stock adjustment's, an opening balance's, a goods receipt's, a supplier
// return's, a material request's, a stock issue's and a stock return's, each on `AdministrationDialogFrame`.
// A refused press is said in the dialog, a moved version in the document's own words; and once the record
// re-read behind the dialog no longer lists the act enabled — a race lost to another act on it — there is
// nothing left to press, so the dialog closes and says so. Until that re-read answers, a press refused for a
// moved version waits for it. A press no answer came to may have landed: where the re-read shows it did, the
// dialogs of an order and of every stock document, and the cancel of a part of a request or an order, close
// too, saying in whose name it stands; those of a request's files and of a signed copy name no one, since the
// record does not. Each document hands in its words and its listed acts.
//
// THE READER MAY CLOSE A DIALOG WHILE ITS PRESS IS OUT. An answer that lands then is told as any other, so
// a refusal is too, by a toast that names the act and the document: silence would read as done, and the
// reader may be on another document's page by then (`useRefusedPress`). Closed and opened again, a dialog is
// at another opening, whose reader has pressed nothing yet: the refusal is told them the same way.
//
// A CHOICE IS OF THE RECORD IT WAS MADE ON. A dialog is handed the live record, and its press carries the
// version on the page: so a decision chosen on one version is asked for again on the next
// (`useChoiceOn`), or an approver would approve what they never read.
import { useEffect, useRef, useState } from 'react';
import { type AdministrationAvailableActionDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { toast } from '../../../shared/ui/toast/toast-store';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored } from '../lib/refusals';

const REFUSALS = 'administration.purchaseRequests.refusals';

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

/** A refused press, as its dialog holds it. */
export interface Refused {
  error: unknown;
  /** One pressed before it in the same opening may have landed: no answer to that one came. */
  unanswered?: boolean;
}

/**
 * Whether what a dialog last pressed, or pressed before that in the same opening, may have landed. The next
 * press after a lost answer is refused for what that one changed, the version or the status, and that refusal
 * does not say who changed it.
 */
export const mayHaveLanded = ({ error, unanswered }: Refused): boolean =>
  unanswered === true || maybeStored(error);

/**
 * Whether the words of a refusal ask for the same press again: a moved version's do, and what was entered then
 * waits for the next opening. Not where it may have landed already: a file would be filed twice.
 */
export const asksAgain = (refused: Refused | null): boolean =>
  refused !== null && isStaleRefusal(refused.error) && !mayHaveLanded(refused);

/**
 * The refused press a dialog holds while it is open. It is forgotten as the dialog closes, not as it opens
 * again: held until then, the next opening would be drawn over it first, and a press that had landed would
 * close the dialog at once and be told a second time. Nor is one held that is answered once the reader has
 * closed the dialog, or left the page: it is told there and then, by the dialog's title (`act`), the
 * document's number (`of`, null where nothing names it yet) and the words it would have had in the dialog
 * (`say`). Not a moved version's, which speak of the page: it may be another's now, or not read again yet.
 * That one asks them to try again, so what they had entered, gone as the dialog closed, is put back for the
 * next opening (`putBack`, of the drawing they pressed in) — never under one that is open by then. One no
 * answer came to may have landed, and is not called refused.
 *
 * A dialog that asks of one thing after another hands in which one it is open on, in place of `true`: the
 * press of one is not held against the next, though it never closed between the two. The last answer says
 * whether the dialog is still at the opening the press was made in: an act that can be done again leaves the
 * next opening alone.
 */
export const useRefusedPress = <T extends { error: unknown }>(
  open: boolean | string,
  { act, of }: { act: string; of: string | null },
  say: (refused: T) => string | null,
  putBack?: () => void,
): [(T & Refused) | null, (refused: T | null) => void, () => boolean] => {
  const t = useT();
  /** The number is in the sentence: the toast cuts its title to one line. */
  const named = (words: string): string => (of === null ? words : `${of}: ${words}`);
  const [refused, setRefused] = useState<(T & Refused) | null>(null);
  /** This opening. The next one is another, on the same thing too. */
  const [last, setLast] = useState({ on: open });
  const opening = last.on === open ? last : { on: open };
  if (opening !== last) {
    setLast(opening);
    if (open !== false && refused !== null) setRefused(null);
  }
  const shown = useRef<typeof opening | null>(opening);
  useEffect(() => {
    shown.current = open === false ? null : opening;
    if (open === false) setRefused(null);
    return () => {
      shown.current = null;
    };
  }, [open]);
  const stillThere = (): boolean => shown.current === opening;
  return [
    refused,
    (answer) => {
      // `refused` is of the drawing they pressed in: what that opening held before this press.
      const press: (T & Refused) | null =
        answer !== null && refused !== null && mayHaveLanded(refused)
          ? { ...answer, unanswered: true }
          : answer;
      if (press === null || stillThere()) {
        setRefused(press);
        return;
      }
      if (asksAgain(press) && shown.current === null) putBack?.();
      const lost = mayHaveLanded(press);
      const words = lost
        ? t(`${REFUSALS}.unconfirmed`)
        : isStaleRefusal(press.error)
          ? t(`${REFUSALS}.movedBefore`)
          : say(press);
      toast.error(
        t(`${REFUSALS}.${lost ? 'unconfirmedTitle' : 'notDoneTitle'}`, { act }),
        words === null ? undefined : named(words),
      );
    },
    stillThere,
  ];
};

/**
 * What the reader chose, for as long as the page shows the version they chose it on, and while it is being
 * sent (`usePress`): the act itself moves the version, and the page may show that before the answer comes.
 * `overtaken` says that a choice was there and the record has moved since: it is made anew.
 */
export const useChoiceOn = <T>(
  version: number,
  sending: boolean,
): { choice: T | null; overtaken: boolean; choose: (choice: T | null) => void } => {
  const [made, setMade] = useState<{ choice: T; version: number } | null>(null);
  const stands = made !== null && (sending || made.version === version);
  return {
    choice: stands ? made.choice : null,
    overtaken: made !== null && !stands,
    choose: (choice) => setMade(choice === null ? null : { choice, version }),
  };
};

/**
 * Takes the reader to the box that keeps a press from being sent: its `row` in the open dialog says why, and
 * may stand far above the confirm.
 */
export const goToBox = (row: string): void =>
  document.querySelector<HTMLElement>(`[role="dialog"] ${row} input`)?.focus();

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

/** Says why a dialog closed on a write its record offers no more: `moved` names the document. */
type SayGone = (t: ReturnType<typeof useT>, refused: Refused, moved: string) => void;

const sayMoved: SayGone = (t, _refused, moved) => toast.error(t(`${REFUSALS}.movedTitle`), moved);

/**
 * The same, where the record does not tell its dialog that a press no answer came to had landed, which may
 * be why the write is gone: that press is not called refused.
 */
export const sayGoneOrDone: SayGone = (t, refused, moved) => {
  if (mayHaveLanded(refused)) toast.info(t(`${REFUSALS}.movedTitle`), t(`${REFUSALS}.unconfirmed`));
  else sayMoved(t, refused, moved);
};

/**
 * A refused press re-read the record, which no longer lists this act enabled: the dialog closes,
 * saying why as its outcome. Watched on the record handed in, which the re-read replaces. The toast
 * cuts its title to one line, so the title is short and the sentence — `moved`, which names the
 * document — is its description, which wraps.
 */
export const useClosedWhenActGone = (
  open: boolean,
  failure: Refused | null,
  record: ListedActs,
  key: string,
  moved: string,
  onClose: () => void,
  say: SayGone = sayMoved,
): void => {
  const t = useT();
  useEffect(() => {
    if (failure === null || !actGoneAfterRefusal(open, failure, record, key)) return;
    say(t, failure, moved);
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
