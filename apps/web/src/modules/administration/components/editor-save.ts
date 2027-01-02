// What the module's editors share of a save: a purchase request's, an RFQ's, a quotation's, a purchase
// order's, a stock adjustment's, an opening balance's, a goods receipt's, a supplier return's, a material
// request's, a stock issue's and a stock return's, each on a page of its own.
//
// ONE PRESS, ONE SAVE. A second press may come before the first has drawn the button as busy, and of a new
// document it would write two. So one save is out at a time, and none goes once one was taken: the page is
// on its way out by then.
//
// THE READER MAY LEAVE WHILE THEIR SAVE IS OUT. It goes on, and its answer takes them nowhere, for they are
// on a page of their own choosing by then. What became of it is said all the same, as a dialog's late
// refusal is (`act-dialogs.ts`): silence would read as done, and no form is left to say why it was not. It
// names the act and the document, for they may be on another document's page.
import { useEffect, useRef } from 'react';
import { type useT } from '../../../platform/localization/useT';
import { toast } from '../../../shared/ui/toast/toast-store';
import { isStaleRefusal, maybeStored } from '../lib/refusals';

const REFUSALS = 'administration.purchaseRequests.refusals';

export const useEditorSave = (): {
  /** Lets a save out, unless one is out or was taken: `send` answers whether it was taken. */
  once: (send: () => Promise<boolean>) => Promise<void>;
  /** Whether the reader is on the page still. Asked once the answer has come, not as Save is pressed. */
  stillHere: () => boolean;
} => {
  const out = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return {
    once: async (send) => {
      if (out.current) return;
      out.current = true;
      let taken = false;
      try {
        taken = await send();
      } finally {
        out.current = taken;
      }
    },
    stillHere: () => here.current,
  };
};

/**
 * Says why a save was refused to a reader who has left its editor, by the editor's title (`act`) and what
 * names the document (`of`, null where nothing does yet). `words` are the refusal's own. A moved version has
 * others, which speak of no page; so has a save no answer came to, which is not called refused: a new
 * document's say where it may be found (`unknown`). Nor is one called so that a moved version refused after
 * one no answer came to (`unanswered`): that one may be what moved it. `lost` is false where nothing can
 * have been saved, whatever came of the answer.
 */
export const sayLateRefusal = (
  t: ReturnType<typeof useT>,
  error: unknown,
  {
    act,
    of,
    words,
    unknown = t(`${REFUSALS}.unconfirmed`),
    unanswered = false,
    lost = maybeStored(error) || (unanswered && isStaleRefusal(error)),
  }: {
    act: string;
    of: string | null;
    words: string;
    unknown?: string | undefined;
    unanswered?: boolean;
    lost?: boolean;
  },
): void => {
  const why = isStaleRefusal(error) ? t(`${REFUSALS}.movedBefore`) : words;
  const said = lost ? unknown : why;
  // The document is named in the sentence: the toast cuts its title to one line.
  toast.error(
    t(`${REFUSALS}.${lost ? 'unconfirmedTitle' : 'notDoneTitle'}`, { act }),
    of === null ? said : `${of}: ${said}`,
  );
};
