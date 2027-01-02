// The chip of the one material request a link asked the stock issues' register about (P6.W3a), proven against
// what it renders and what it asks: the number by a row of the list, else by the request's own record, which
// is asked over an empty list alone and by whoever may open a request; else that one was asked about. What the
// register does with its button is its own spec's.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as QueriesModule from '../api/material-requests-queries';
import { materialRequestKey } from '../api/administration-keys';
import { useMaterialRequest } from '../api/material-requests-queries';
import { materialDetail } from '../material-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { RequestChip } from './RequestChip';

vi.mock('../api/material-requests-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useMaterialRequest: vi.fn(actual.useMaterialRequest) };
});

const P = 'administration.stockIssues.filters';
const VIEW = 'administrationMaterialRequest.view';
const APPROVE = 'administrationMaterialRequest.approve';

const chip = (
  over: Partial<Parameters<typeof RequestChip>[0]> = {},
  keys: string[] = [],
  number: string | null = 'MR-2027-000009',
): string =>
  renderScreen({
    element: <RequestChip id="mr-1" ofRow={undefined} noRow={false} onClear={vi.fn()} {...over} />,
    route: '/',
    path: '/',
    keys,
    seed: [[materialRequestKey('mr-1'), materialDetail({ number })]],
  });
const asked = (): unknown => vi.mocked(useMaterialRequest).mock.lastCall?.[0];

beforeEach(() => {
  vi.mocked(useMaterialRequest).mockClear();
});

describe('the chip of the request a link asked about', () => {
  it('is not there while none was asked about', () => {
    expect(chip({ id: '' })).toBe('');
  });

  it('says the number by a row, in its own direction, and asks no record for it', () => {
    const html = chip({ ofRow: 'MR-2027-000001' }, [VIEW]);
    expect(html).toContain('data-link-chip="request"');
    expect(text(html)).toBe(`${ar(`${P}.requestIs`)} MR-2027-000001`);
    expect(html).toContain('<span dir="ltr" class="whitespace-nowrap">MR-2027-000001</span>');
    expect(html).toContain(`aria-label="${ar(`${P}.clearRequest`)}"`);
    expect(asked()).toBe('');
  });

  it('asks the request’s record over an empty list, of whoever may open one', () => {
    for (const key of [VIEW, APPROVE]) {
      const html = chip({ noRow: true }, [key]);
      expect(text(html), key).toBe(`${ar(`${P}.requestIs`)} MR-2027-000009`);
      expect(asked(), key).toBe('mr-1');
    }
    // A reader of issues alone would be refused that read, so it is not asked.
    expect(text(chip({ noRow: true }))).toBe(ar(`${P}.request`));
    expect(asked()).toBe('');
  });

  it('says that a request was asked about, until a number is known or where it has none', () => {
    expect(text(chip({}, [VIEW]))).toBe(ar(`${P}.request`));
    expect(text(chip({ noRow: true }, [VIEW], null))).toBe(ar(`${P}.request`));
  });
});
