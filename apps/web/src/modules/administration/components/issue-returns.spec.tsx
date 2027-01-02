// The returns of a stock issue (P6.W4a), proven against what they render: each by its number, a link where its
// reader may open it and text elsewhere, and its day; whether some of it is damaged, in the same words as on
// the register's row; in the order sent, and nothing at all where there is none.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type AdministrationStockIssueReturnDto } from '@ecms/contracts';
import { formatYmd } from '../lib/purchase-request-view';
import { ar, renderScreen, text } from '../screen-fixtures';
import { issueReturn } from '../stock-return-fixtures';
import { IssueReturns } from './IssueReturns';

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'IssueReturns.tsx'),
  'utf8',
);
const DAMAGED = ar('administration.stockReturns.hasDamaged');

const drawn = (...returns: AdministrationStockIssueReturnDto[]): string =>
  renderScreen({
    element: <IssueReturns returns={returns} />,
    route: '/',
    path: '/',
    keys: [],
  });
const says = (html: string): string[] =>
  html
    .split('<li ')
    .slice(1)
    .map((row) => text(`<li ${row}`));

describe('the returns of a stock issue', () => {
  it('say each its number, its day and that some of it is damaged, in the order sent', () => {
    const html = drawn(
      issueReturn({ number: 'RTN-2027-000009', day: '2027-01-11', hasDamaged: true }),
      issueReturn(),
    );
    expect(says(html)).toEqual([
      `RTN-2027-000009${formatYmd('2027-01-11', 'ar')}${DAMAGED}`,
      `RTN-2027-000001${formatYmd('2027-01-12', 'ar')}`,
    ]);
    // Neither its number nor its day is broken in two on a phone.
    expect(html.match(/<a class="whitespace-nowrap [^>]*dir="ltr"[^>]*>RTN-/gu)).toHaveLength(2);
    expect(html).toContain(
      `<span class="whitespace-nowrap">${formatYmd('2027-01-12', 'ar')}</span>`,
    );
    expect(drawn()).toBe('');
  });

  it('are told apart by their numbers, for one out of reach has no id', () => {
    const shut = { opens: false, id: null };
    const html = drawn(issueReturn(shut), issueReturn({ ...shut, number: 'RTN-2027-000002' }));
    expect(html.match(/RTN-2027-\d+(?=<)/gu)).toEqual(['RTN-2027-000001', 'RTN-2027-000002']);
    // Two rows under one key would be drawn over each other as the list changes, which no markup shows.
    expect(SOURCE).toMatch(/<li\s+key=\{number\}/u);
  });

  it('open the return’s record by its number, only for whoever may open it', () => {
    const html = drawn(
      issueReturn({ id: 'rt-7' }),
      issueReturn({ opens: false, id: null, number: 'RTN-2027-000002' }),
      // Known by its id, and still out of reach by the server's word.
      issueReturn({ opens: false, id: 'rt-9', number: 'RTN-2027-000009' }),
    );
    expect(
      [...html.matchAll(/href="([^"]*)"[^>]*>([^<]*)</gu)].map(([, to, of]) => [to, of]),
    ).toEqual([['/administration/stock-returns/rt-7', 'RTN-2027-000001']]);
    for (const number of ['RTN-2027-000002', 'RTN-2027-000009']) {
      expect(html).toContain(
        `<span dir="ltr" class="whitespace-nowrap font-mono text-xs">${number}</span>`,
      );
    }
  });
});
