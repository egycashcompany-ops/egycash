// The decision dialog as an approver fills it in (P2 plan §7.3, §9.5; OD-17 (ii)), proven against
// what it renders: cuts that would leave nothing on any line hold the confirm and say to reject
// instead; cuts typed above what is left say so beside each box and never tell the approver to
// reject; cuts that leave something keep the confirm enabled.
//
// The suite runs in node with no DOM, so nothing can be clicked or typed: React's `useState` is
// replaced by one that starts the first state seeded for a given starting value at that value —
// the decision at «approve» on this version, the cuts as typed — as the reference picker's own spec does for its
// search. A seed that lands on the wrong state draws no cut rows, which the cases see.
import { describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { translate } from '../../../platform/localization/i18n';
import { ar, renderScreen } from '../screen-fixtures';
import { purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import { DecidePurchaseRequestDialog } from './PurchaseRequestActionDialogs';

const seeds = vi.hoisted(() => ({
  list: [] as { when: (initial: unknown) => boolean; value: unknown }[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const at = seeds.list.findIndex((seed) => seed.when(initial));
      if (at === -1) return actual.useState(initial);
      const [seed] = seeds.list.splice(at, 1);
      return actual.useState(seed?.value);
    },
  };
});
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const P = 'administration.purchaseRequests';
const PAPER = requestLine({ lineId: '6500000000000000000000a1', qty: 10 });
const PENS = requestLine({
  lineId: '6500000000000000000000a2',
  itemId: '6500000000000000000000b2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  qty: 5,
});
const LIVE = purchaseRequestDetail({ lines: [PAPER, PENS] });

/** The dialog as it renders with «approve» chosen and the cuts typed. */
const approvingWith = (cuts: Record<string, string>): string => {
  seeds.list = [
    {
      when: (initial) => initial === null,
      value: { choice: 'approved', version: LIVE.version },
    },
    {
      when: (initial) =>
        typeof initial === 'object' &&
        initial !== null &&
        !Array.isArray(initial) &&
        Object.keys(initial).length === 0,
      value: cuts,
    },
  ];
  const html = renderScreen({
    element: (
      <DecidePurchaseRequestDialog
        open
        onClose={() => undefined}
        request={LIVE}
        unread={false}
        rereading={false}
      />
    ),
    route: '/',
    path: '/',
    keys: ['administrationPurchaseRequest.approve'],
  });
  seeds.list = [];
  return html;
};

const confirmOf = (html: string): string =>
  /<button[^>]*data-administration-save=""[^>]*>/u.exec(html)?.[0] ?? '';

describe('the decision dialog’s confirm', () => {
  it('is held, and says to reject instead, when the cuts leave nothing on any line', () => {
    const html = approvingWith({ [PAPER.lineId]: '10', [PENS.lineId]: '5' });
    expect(html.match(/data-cut-line=/gu), 'the cut rows drawn').toHaveLength(2);
    expect(confirmOf(html)).toContain('disabled=""');
    expect(html).toContain(ar(`${P}.refusals.nothingLeft`));
  });

  it('stays enabled while a line keeps something', () => {
    const html = approvingWith({ [PAPER.lineId]: '10', [PENS.lineId]: '4' });
    expect(html.match(/data-cut-line=/gu)).toHaveLength(2);
    expect(confirmOf(html)).not.toContain('disabled=""');
    expect(html).not.toContain(ar(`${P}.refusals.nothingLeft`));
    expect(html).toContain(translate('ar', `${P}.dialogs.decide.leaves`, { qty: '1' }));
  });

  it('says a cut too large beside its box, never «reject instead»', () => {
    const html = approvingWith({ [PAPER.lineId]: '12', [PENS.lineId]: '9' });
    expect(html.match(new RegExp(ar(`${P}.refusals.cutTooLarge`), 'gu'))).toHaveLength(2);
    expect(html).not.toContain(ar(`${P}.refusals.nothingLeft`));
    expect(confirmOf(html)).not.toContain('disabled=""');
  });

  it('names each cut box by its item, for a screen reader among many alike', () => {
    const html = approvingWith({});
    expect(html).toContain(`aria-label="${ar(`${P}.dialogs.decide.reduceBy`)} — ورق تصوير"`);
    expect(html).toContain(`aria-label="${ar(`${P}.dialogs.decide.reduceBy`)} — أقلام جاف"`);
  });
});
