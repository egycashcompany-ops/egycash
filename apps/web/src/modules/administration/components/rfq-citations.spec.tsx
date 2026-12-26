// The RFQs that already cite a purchase-request line, proven against what they render (P3 plan
// §7.7): each by its number and its status, a draft said once and not twice, an awarded RFQ saying
// whether it was this line, and what became of its offer (P4.W1) — a link only for a reader who may
// open an RFQ, and only where the caller lets the page be left.
import { describe, expect, it } from 'vitest';
import { type AdministrationPurchaseRequestLineRfqDto } from '@ecms/contracts';
import { ar, renderScreen, text } from '../screen-fixtures';
import { RfqCitations } from './RfqCitations';

const RFQ_VIEW = 'administrationRfq.view';

const RFQS: AdministrationPurchaseRequestLineRfqDto[] = [
  { rfqId: 'r-1', number: 'RFQ-2026-000004', status: 'issued', awarded: false, order: null },
  { rfqId: 'r-2', number: null, status: 'draft', awarded: false, order: null },
  { rfqId: 'r-3', number: 'RFQ-2026-000002', status: 'awarded', awarded: true, order: null },
  { rfqId: 'r-4', number: 'RFQ-2026-000003', status: 'awarded', awarded: false, order: null },
];

const drawn = (linked: boolean, keys: string[]): string =>
  renderScreen({
    element: <RfqCitations rfqs={RFQS} linked={linked} />,
    route: '/',
    path: '/',
    keys,
  });

/** What each RFQ's own row says. */
const rows = (html: string): string[] =>
  html
    .split(/<div [^>]*data-rfq-citation="[^"]*">/u)
    .slice(1)
    .map(text);

describe('the RFQs that cite a line', () => {
  it('names each by its number and status, in the order sent, a draft once', () => {
    const word = (key: string): string => ar(`administration.${key}`);
    expect(rows(drawn(true, [RFQ_VIEW]))).toEqual([
      `RFQ-2026-000004${word('rfqs.status.issued')}`,
      word('rfqs.unnumbered'),
      `RFQ-2026-000002${word('rfqs.status.awarded')}${word('purchaseRequests.sourcing.lineAwarded')}`,
      `RFQ-2026-000003${word('rfqs.status.awarded')}${word('purchaseRequests.sourcing.lineNotAwarded')}`,
    ]);
  });

  it('says what became of an awarded line’s offer: its order by number alone, a draft, or none yet (P4.W1)', () => {
    const word = (key: string): string => ar(`administration.purchaseRequests.sourcing.${key}`);
    const said = (order: AdministrationPurchaseRequestLineRfqDto['order']): string =>
      renderScreen({
        element: (
          <RfqCitations
            rfqs={[{ rfqId: 'r-3', number: null, status: 'awarded', awarded: true, order }]}
            linked
          />
        ),
        route: '/',
        path: '/',
        keys: [RFQ_VIEW, 'administrationPurchaseOrder.view'],
      });
    const numbered = said({ state: 'ordered', number: 'PO-2026-000009' });
    expect(rows(numbered)[0]).toContain(`${word('order.orderedBy')} PO-2026-000009`);
    expect(numbered).toContain(
      '<span dir="ltr" class="whitespace-nowrap font-mono text-xs">PO-2026-000009</span>',
    );
    // The API gives a number and no id, so the order is no link; the RFQ is the only one.
    expect(numbered.match(/<a /gu)).toHaveLength(1);
    for (const state of ['ordered', 'drafted', 'notOrdered'] as const) {
      const html = said({ state, number: null });
      expect(rows(html)[0], state).toContain(`${word('lineAwarded')} · ${word(`order.${state}`)}`);
      expect(html, state).toContain(`data-line-order="${state}"`);
    }
    // An RFQ that awarded this line to nobody, or not yet, says nothing of an order.
    expect(said(null)).not.toContain('data-line-order');
  });

  it('writes a number left to right and never breaks it', () => {
    expect(drawn(false, [])).toContain(
      '<span dir="ltr" class="whitespace-nowrap font-mono text-xs">RFQ-2026-000004</span>',
    );
  });

  it('opens an RFQ, a draft too, for a holder of the RFQ read alone, and only where it may', () => {
    const linked = drawn(true, [RFQ_VIEW]);
    for (const { rfqId } of RFQS) expect(linked).toContain(`href="/administration/rfqs/${rfqId}"`);
    // A reader of purchase requests who may not read an RFQ, and a dialog that must not be left.
    expect(drawn(true, ['administrationPurchaseRequest.view'])).not.toContain('<a ');
    expect(drawn(false, [RFQ_VIEW])).not.toContain('<a ');
  });
});
