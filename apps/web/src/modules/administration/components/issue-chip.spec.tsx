// The chip of the one stock issue a link asked the stock returns' register about (P6.W4a), proven against what
// it renders and what it asks: the number by a row of the list, else by the issue's own record, which is asked
// over an empty list alone and by whoever may open one; else that one was asked about. What the register does
// with its button is its own spec's.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as QueriesModule from '../api/stock-issues-queries';
import { stockIssueKey } from '../api/administration-keys';
import { useStockIssue } from '../api/stock-issues-queries';
import { ar, renderScreen, text } from '../screen-fixtures';
import { issuePosted } from '../stock-issue-fixtures';
import { IssueChip } from './IssueChip';

vi.mock('../api/stock-issues-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useStockIssue: vi.fn(actual.useStockIssue) };
});

const P = 'administration.stockReturns.filters';
const VIEW = 'administrationStockIssue.view';

const chip = (
  over: Partial<Parameters<typeof IssueChip>[0]> = {},
  keys: string[] = [],
  number: string | null = 'ISS-2027-000009',
): string =>
  renderScreen({
    element: <IssueChip id="si-1" ofRow={undefined} noRow={false} onClear={vi.fn()} {...over} />,
    route: '/',
    path: '/',
    keys,
    seed: [[stockIssueKey('si-1'), issuePosted({ number })]],
  });
const asked = (): unknown => vi.mocked(useStockIssue).mock.lastCall?.[0];

beforeEach(() => {
  vi.mocked(useStockIssue).mockClear();
});

describe('the chip of the issue a link asked about', () => {
  it('is not there while none was asked about', () => {
    expect(chip({ id: '' })).toBe('');
  });

  it('says the number by a row, in its own direction, and asks no record for it', () => {
    const html = chip({ ofRow: 'ISS-2027-000001' }, [VIEW]);
    expect(html).toContain('data-link-chip="issue"');
    expect(text(html)).toBe(`${ar(`${P}.issueIs`)} ISS-2027-000001`);
    expect(html).toContain('<span dir="ltr" class="whitespace-nowrap">ISS-2027-000001</span>');
    expect(html).toContain(`aria-label="${ar(`${P}.clearIssue`)}"`);
    expect(asked()).toBe('');
  });

  it('asks the issue’s record over an empty list, of whoever may open one', () => {
    expect(text(chip({ noRow: true }, [VIEW]))).toBe(`${ar(`${P}.issueIs`)} ISS-2027-000009`);
    expect(asked()).toBe('si-1');
    // Whoever reads the returns alone would be refused, so it is not asked.
    expect(text(chip({ noRow: true }, ['administrationStockReturn.view']))).toBe(ar(`${P}.issue`));
    expect(asked()).toBe('');
  });

  it('says that an issue was asked about, until a number is known or where it has none', () => {
    expect(text(chip({}, [VIEW]))).toBe(ar(`${P}.issue`));
    expect(text(chip({ noRow: true }, [VIEW], null))).toBe(ar(`${P}.issue`));
  });
});
