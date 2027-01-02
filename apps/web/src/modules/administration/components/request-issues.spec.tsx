// The stock issues on their material request's record (P6.W3a), proven against what the card renders: a read
// that has not come, one that failed or was refused, with a retry and nothing it held, none written, and its
// rows, which outlive a re-read that failed and have it said under them; a posted issue by its number, its
// status and its day, and a draft by whoever wrote it, never said twice to be one; each with who takes the
// goods, what it gives of the request's lines, and what came back of each; a link only where the reader may
// open it, and none left out where they may not; in the server's order.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as ErrorModule from '../../../shared/ui/states/ErrorState';
import { ErrorCodes, type AdministrationRequestStockIssueDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { ErrorState, panelMessage } from '../../../shared/ui/states/ErrorState';
import { formatYmd } from '../lib/purchase-request-view';
import { materialLine, materialUntouched } from '../material-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { requestIssue } from '../stock-issue-fixtures';
import { isolatedLabel } from './DocumentAttachments';
import { RequestIssues, type RequestIssuesRead } from './RequestIssues';

const page = vi.hoisted(() => ({
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      page.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('../../../shared/ui/states/ErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, ErrorState: vi.fn(actual.ErrorState) };
});

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'RequestIssues.tsx'),
  'utf8',
);
const P = 'administration.materialRequests.issues';
const DRAFT_BY = 'administration.goodsReceipts.receivable';
const TITLE = ar('administration.nav.stockIssues');
const POSTED = ar('administration.postingStatus.posted');
const DRAFT = ar('administration.postingStatus.draft');
const RETRY = ar('common.retry');
const NONE = ar(`${P}.none`);
const BEHIND = ar(`${P}.behind`);
const TAKER = `${ar('administration.stockIssues.fields.recipient')}: سمير عادل`;
const PAPER = `${materialLine().itemName.ar}: 3 ${materialLine().unitName?.ar ?? ''}`;
const PENS = `${materialUntouched().itemName.ar}: 2 ${materialUntouched().unitName?.ar ?? ''}`;

const refetch = vi.fn(() => Promise.resolve());
const drawn = (
  read: Partial<RequestIssuesRead> = {},
  requestLines = [materialLine(), materialUntouched()],
): string => {
  page.buttons = [];
  return renderScreen({
    element: (
      <RequestIssues
        read={{ data: undefined, error: null, isFetching: false, refetch, ...read }}
        requestLines={requestLines}
        className="lg:col-span-3"
      />
    ),
    route: '/',
    path: '/',
    keys: [],
  });
};
const listed = (...data: AdministrationRequestStockIssueDto[]): string => drawn({ data });
/** Each row's markup. */
const rows = (html: string): string[] =>
  html.split('<li class="py-3 text-sm" data-request-issue="">').slice(1);
const day = (ymd: string): string => formatYmd(ymd, 'ar');
const press = (label: string): void => {
  const button = page.buttons.find((props) => props.children === label);
  if (button === undefined) throw new Error(`no button «${label}»`);
  (button.onClick as () => void)();
};
const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the read of a request’s issues', () => {
  it('waits, and says nothing of issues it does not know of', () => {
    const html = drawn({ isFetching: true });
    expect(text(html)).toBe(`${TITLE}${ar('common.loading')}`);
    expect(html).toContain('lg:col-span-3');
  });

  it('says in words one that failed, and one refused with nothing it held, each with a retry', () => {
    const refusals = [
      new ApiError(ErrorCodes.FORBIDDEN, 'x', 403),
      new ApiError(ErrorCodes.NOT_FOUND, 'x', 404),
    ];
    for (const read of [
      { error: offline },
      ...refusals.map((error) => ({ error, data: [requestIssue()] })),
      ...refusals.map((error) => ({ error, data: [] })),
    ]) {
      const html = drawn(read);
      expect(html).toContain(panelMessage(read.error, 'ar'));
      expect(html).not.toContain('ISS-2027-000001');
      for (const word of [NONE, BEHIND]) expect(html).not.toContain(word);
      // Nor is what it held counted beside the title.
      expect(html).toMatch(new RegExp(`>${TITLE}</h3></div>`, 'u'));
      expect(html.split(RETRY)).toHaveLength(2);
      refetch.mockClear();
      vi.mocked(ErrorState).mock.lastCall?.[0].onRetry?.();
      expect(refetch).toHaveBeenCalledOnce();
    }
  });

  it('says that there is none, and counts them where there are any', () => {
    expect(text(listed())).toBe(`${TITLE}${NONE}`);
    expect(text(listed(requestIssue(), requestIssue({ id: 'si-2' })))).toContain(`${TITLE}2`);
  });

  it('keeps what it held through a re-read that failed, and says so under it with a retry', () => {
    for (const [data, held] of [
      [[requestIssue()], 'ISS-2027-000001'],
      [[], NONE],
    ] as const) {
      const html = drawn({ data, error: offline });
      expect(html).toContain(held);
      expect(html).toMatch(new RegExp(`<p role="alert"[^>]*>${BEHIND}</p>`, 'u'));
      expect(html.indexOf(BEHIND)).toBeGreaterThan(html.indexOf(held));
      expect(html).not.toContain(panelMessage(offline, 'ar'));
      refetch.mockClear();
      press(RETRY);
      expect(refetch).toHaveBeenCalledOnce();
      // While it is asked again, the button says so.
      expect(page.buttons.at(-1)?.loading).toBe(false);
      drawn({ data, error: offline, isFetching: true });
      expect(page.buttons.at(-1)?.loading).toBe(true);
    }
    const read = listed(requestIssue());
    expect(read).not.toContain('role="alert"');
    expect(read).not.toContain(RETRY);
  });
});

describe('a stock issue of the request', () => {
  it('is said by its number, its status, its day and who took the goods once it is posted', () => {
    const [row] = rows(listed(requestIssue()));
    expect(text(row ?? '')).toBe(
      `ISS-2027-000001${POSTED}${day('2027-01-10')}${TAKER}${PAPER}${PENS}`,
    );
    expect(row).toContain(
      '<span dir="ltr" class="whitespace-nowrap font-mono text-xs">ISS-2027-000001</span>',
    );
    expect(row).toContain(`<span class="whitespace-nowrap">${day('2027-01-10')}</span>`);
    expect(row).toContain('<span dir="auto">سمير عادل</span>');
    // Who wrote it is on its own record.
    expect(row).not.toContain('نادر حسني');
  });

  it('is named by whoever wrote it while it is a draft, once, and by its day alone once they are gone', () => {
    const draft = requestIssue({ status: 'draft', number: null, day: '2027-01-11' });
    const words = translate('ar', `${DRAFT_BY}.draftBy`, {
      name: isolatedLabel('نادر حسني'),
      day: day('2027-01-11'),
    });
    const [by, gone] = rows(listed(draft, { ...draft, writtenBy: null }));
    expect(text(by ?? '')).toBe(`${words}${TAKER}${PAPER}${PENS}`);
    const nobody = translate('ar', `${DRAFT_BY}.draftOf`, { day: day('2027-01-11') });
    expect(text(gone ?? '')).toBe(`${nobody}${TAKER}${PAPER}${PENS}`);
    // «مسودة» is in the sentence, so no pill says it again.
    for (const row of [by, gone]) expect(row).not.toContain(`>${DRAFT}<`);
  });

  it('opens where the reader may open it, and is said the same where they may not', () => {
    const shut = { opens: false, id: null };
    const draft = { status: 'draft', number: null } as const;
    const all = rows(
      listed(
        requestIssue(),
        requestIssue({ ...draft, id: 'si-2' }),
        // Two out of reach, which nothing tells apart.
        requestIssue({ ...draft, ...shut }),
        requestIssue({ ...draft, ...shut }),
        requestIssue({ ...shut, number: 'ISS-2027-000004' }),
      ),
    );
    expect(all.map((row) => /href="([^"]*)"/u.exec(row)?.[1] ?? null)).toEqual([
      '/administration/stock-issues/si-1',
      '/administration/stock-issues/si-2',
      null,
      null,
      null,
    ]);
    expect(text(all[2] ?? '')).toBe(text(all[1] ?? ''));
    expect(all[4]).toContain('ISS-2027-000004');
    expect(all[4]).toContain(POSTED);
  });

  it('stands where the server put it, and is told by its place from one that has no id either', () => {
    const numbers = ['ISS-2027-000009', 'ISS-2027-000002', 'ISS-2027-000005'];
    const html = listed(...numbers.map((number) => requestIssue({ number })));
    expect(rows(html).map((row) => /ISS-2027-\d+/u.exec(row)?.[0])).toEqual(numbers);
    // Two rows under one key would be drawn over each other as the list changes, which no markup shows.
    expect(SOURCE).toContain('<IssueRow key={i} issue={issue} requestLines={requestLines} />');
  });

  it('says what came back under the very line it came back of, and nothing where nothing did', () => {
    const [back] = rows(
      listed(
        requestIssue({
          lines: [
            { mrLineId: materialLine().lineId, qty: 3, returnedQty: 1 },
            { mrLineId: materialUntouched().lineId, qty: 2, returnedQty: 0 },
          ],
        }),
      ),
    );
    const returned = translate('ar', `${P}.returned`, { qty: '1' });
    expect(text(back ?? '')).toContain(`${PAPER} — ${returned}${PENS}`);
    expect(text(back ?? '').endsWith(PENS)).toBe(true);
  });

  it('makes up no row of a line the page does not hold, and no unit of one without any', () => {
    const unitless = { ...materialLine(), unitName: null };
    const [row] = rows(drawn({ data: [requestIssue()] }, [unitless]));
    expect(text(row ?? '').endsWith(`${materialLine().itemName.ar}: 3`)).toBe(true);
  });
});
