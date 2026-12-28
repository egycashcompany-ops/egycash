// What becomes of a print asked for on a page, for every paper of the module: the tab's own words, one print
// at a time, and why none came, in a toast. A paper that printed says nothing: its tab does.
//
// TWO KINDS (P5 plan §8.1). A FORM is not counted: an RFQ's two papers, a supplier return's, a stock
// adjustment's, and the stock's two cards (§8.2), which are of no record. A PAPER OF RECORD is: a purchase
// order's and a goods receipt's, whose print may have been counted though its reader has no paper, and then
// the toast says that in place of the failure.
import { useState } from 'react';
import { type useT } from '../../../platform/localization/useT';
import { toast } from '../../../shared/ui/toast/toast-store';
import { type PaperWindowLabels } from '../lib/administration-letterhead';
import { maybeStored } from '../lib/refusals';

type Translate = ReturnType<typeof useT>;

/** The words of a print that came to nothing: an RFQ's, which speak of a paper and name no document. */
const PAPER = 'administration.rfqs.paper';

/**
 * Prints a form, and says why when nothing was printed: the browser blocked the tab, or no paper came, and
 * then `refusal` says why. Answers whether it was refused, so the record is read again. The toast's title is
 * cut to one line, so the reason is its description.
 */
export const printFormAndSay = async (
  print: (labels: PaperWindowLabels) => Promise<unknown>,
  refusal: (error: unknown) => string,
  t: Translate,
): Promise<{ refused: boolean }> => {
  try {
    const paper = await print({
      waiting: t('common.loading'),
      print: t('common.print'),
      close: t('common.close'),
    });
    if (paper === null) toast.error(t(`${PAPER}.failed`), t(`${PAPER}.popupBlocked`));
    return { refused: false };
  } catch (error) {
    toast.error(t(`${PAPER}.failed`), refusal(error));
    return { refused: true };
  }
};

/**
 * Prints a paper of record, or its preview. One that may have been counted says so in place of its failure:
 * the server had answered its number, or never answered for a document whose prints it `counts`.
 */
export const printRecordAndSay = async <
  TPaper extends { number: string | null; printNumber: number | null },
>(
  print: (load: () => Promise<TPaper>, labels: PaperWindowLabels) => Promise<TPaper | null>,
  load: () => Promise<TPaper>,
  {
    counts,
    number,
    maybeCounted,
    refusal,
  }: {
    counts: boolean;
    /** The document's, as its page holds it: a draft has none, and may have one by the time it prints. */
    number: string | null;
    /** It names the document, whose page the reader may have left meanwhile. */
    maybeCounted: (number: string) => string;
    refusal: (error: unknown) => string;
  },
  t: Translate,
): Promise<void> => {
  /** What the server answered, kept for a tab that could not be written after it. */
  const server: { paper?: TPaper } = {};
  await printFormAndSay(
    (labels) => print(async () => (server.paper = await load()), labels),
    (error) => {
      const counted =
        server.paper === undefined
          ? counts && maybeStored(error)
          : server.paper.printNumber !== null;
      return counted ? maybeCounted(server.paper?.number ?? number ?? '') : refusal(error);
    },
    t,
  );
};

/**
 * Forms printed one at a time: their buttons wait while `printing`. `onRefused` is what a refusal says of the
 * page: its record is behind.
 */
export const usePaperPrint = (
  onRefused: () => void,
): { printing: boolean; print: (one: () => Promise<{ refused: boolean }>) => Promise<void> } => {
  const [printing, setPrinting] = useState(false);
  return {
    printing,
    print: async (one) => {
      setPrinting(true);
      try {
        const { refused } = await one();
        if (refused) onRefused();
      } finally {
        setPrinting(false);
      }
    },
  };
};
