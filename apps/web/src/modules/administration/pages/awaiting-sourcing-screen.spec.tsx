// What is still to be bought «بانتظار الشراء», proven against what it renders (P3 plan §7.7, §9.4): the
// module's board frame; one row per line under a line that names its request, in the server's order,
// with no filter, sort or search; what is left to buy and the RFQs that cite it; ticks for whoever
// may create an RFQ, and why a create is held back — another branch chosen in the top bar, said
// before anything is ticked, or too many lines; and what a create says once it lands, is refused,
// meets no answer, or answers a reader who may not read it.
//
// The suite runs in node with no DOM, so nothing can be ticked: for the ticked states React's
// `useState` is replaced by one that starts the selection's empty set as `state.ticked`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError, setActiveBranch, unansweredAs } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { awaitingSourcingKey } from '../api/administration-keys';
import { createRfq } from '../api/rfqs-api';
import { addQueueLines } from '../lib/rfq-form';
import { queueLine, queueRequest, rfqDraft } from '../rfq-fixtures';
import { ar, headings, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { AwaitingSourcingPage, sayCreateRefused, sayCreated } from './AwaitingSourcingPage';

const state = vi.hoisted(() => ({ ticked: [] as string[] }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      actual.useState(
        typeof initial === 'function' && String(initial).includes('new Set()')
          ? new Set(state.ticked)
          : initial,
      ),
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'AwaitingSourcingPage.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationRfq.create';
const RFQ_VIEW = 'administrationRfq.view';
const P = 'administration.purchaseRequests';
const Q = 'administration.rfqs';

const FIRST_PAGE = { page: 1, pageSize: 50 };
const PAPER = '6500000000000000000000a1';
const PENS = '6500000000000000000000a2';
const INK = '6500000000000000000000a3';

const OLDEST = queueRequest({
  id: '6500000000000000000000c9',
  number: 'PR-2026-000031',
  requesterName: 'منى حسن',
  departmentName: null,
  neededBy: null,
  lines: [
    queueLine({
      lineId: INK,
      itemCode: 'ITM-00050',
      itemName: { ar: 'حبر طابعة', en: 'Printer ink' },
      unitName: null,
      notes: 'أسود',
      sourceableQty: 1250,
    }),
  ],
});
const NEWER = queueRequest({
  lines: [
    queueLine({
      rfqs: [{ rfqId: 'r-1', number: 'RFQ-2026-000004', status: 'issued', awarded: false }],
    }),
    queueLine({ lineId: PENS, itemId: 'b2', itemCode: 'ITM-00002' }),
  ],
});

const render = (
  keys: string[] = [VIEW],
  {
    path = '/administration/purchase-requests/awaiting-sourcing',
    requests = [OLDEST, NEWER],
    seed = [[awaitingSourcingKey(FIRST_PAGE), pageOf(requests)]],
    failing = [],
    branchId = 'b-1',
  }: {
    path?: string;
    requests?: AdministrationPurchaseRequestAwaitingSourcingDto[];
    seed?: readonly (readonly [readonly unknown[], unknown])[];
    failing?: readonly (readonly unknown[])[];
    /** The reader's own branch. */
    branchId?: string | null;
  } = {},
): string =>
  renderScreen({
    element: <AwaitingSourcingPage />,
    route: '/administration/purchase-requests/awaiting-sourcing',
    path,
    keys,
    seed,
    failing,
    me: { branchId },
  });

/** The create button's opening tag, when the bar is drawn. */
const createButton = (html: string): string =>
  /<button[^>]*data-rfq-create[^>]*>/u.exec(html)?.[0] ?? '';

beforeEach(() => {
  state.ticked = [];
});
afterEach(() => setActiveBranch(null));

describe('what is still to be bought', () => {
  it('wears the module’s board frame, under the requests’ register', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.sourcing.title`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/purchase-requests"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('stickyHead');
    expect(SOURCE).not.toContain('actions=');
  });

  it('shows the six columns, each line under them as its request wrote it', () => {
    const html = render([VIEW, RFQ_VIEW]);
    expect(headings(html)).toEqual([
      ar(`${P}.lines.itemCode`),
      ar(`${P}.lines.item`),
      ar(`${P}.lines.unit`),
      ar(`${P}.sourcing.stillToBuy`),
      ar(`${P}.lines.notes`),
      ar(`${Q}.columns.citations`),
    ]);
    const ink = rowOf(html, 'ITM-00050');
    expect(ink.map(text)).toEqual(['ITM-00050', 'حبر طابعة', '—', '1,250', 'أسود', '—']);
    // The RFQ that cites a line stands beside it, and opens for its reader.
    const paper = rowOf(html, 'ITM-00001');
    expect(paper[5]).toContain('href="/administration/rfqs/r-1"');
    expect(rowOf(render(), 'ITM-00001')[5]).not.toContain('<a ');
  });

  it('heads each request’s lines with its number, linked, who asked, where, and by when', () => {
    const html = render();
    const groups = [...html.matchAll(/<tr[^>]*data-row-group="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/gu)];
    expect(groups.map((group) => group[1])).toEqual([OLDEST.id, NEWER.id]);
    const [oldest, newer] = groups.map((group) => group[2] ?? '');
    // No department and no day: neither is there, and no dash stands for them.
    expect(text(oldest ?? '')).toBe('PR-2026-000031منى حسنفرع القاهرة1');
    expect(oldest).toContain(`href="/administration/purchase-requests/${OLDEST.id}"`);
    expect(oldest).toContain('<span dir="auto">منى حسن</span>');
    expect(text(newer ?? '')).toContain(`${ar(`${P}.columns.neededBy`)}:`);
    expect(text(newer ?? '')).toMatch(/2$/u);
    // Kept within a phone's screen: the table pins it to the start edge.
    expect(oldest).toContain('max-w-[calc(100vw-8rem)]');
  });

  it('keeps the server’s order and sends a page and its size alone, fifty requests a page', () => {
    // An order no column gives: the oldest approval first.
    const html = render();
    expect(html.indexOf('ITM-00050')).toBeLessThan(html.indexOf('ITM-00001'));
    for (const control of ['FilterBar', 'SearchInput', 'MultiSelect', 'sortable', 'onSortChange']) {
      expect(SOURCE, control).not.toContain(control);
    }
    expect(SOURCE).not.toMatch(/\.(sort|toSorted)\(/u);
    expect(SOURCE).toContain(
      'const params = useMemo(() => ({ page, pageSize }), [page, pageSize]);',
    );
    const second = render([VIEW], {
      path: '/administration/purchase-requests/awaiting-sourcing?page=2&size=100',
      seed: [[awaitingSourcingKey({ page: 2, pageSize: 100 }), pageOf([NEWER], 130)]],
    });
    expect(second).toContain('PR-2026-000014');
  });

  it('opens nothing from a row, which is a line and not a record', () => {
    expect(SOURCE).not.toContain('onRowClick');
  });

  it('says nothing is left to buy in a plain sentence, and a failed read with a retry', () => {
    expect(text(render([VIEW], { requests: [] }))).toContain(ar(`${P}.sourcing.empty`));
    const failed = render([VIEW], { seed: [], failing: [awaitingSourcingKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
  });
});

describe('making a draft of the ticked lines', () => {
  it('gives ticks to whoever may create an RFQ, and to nobody else', () => {
    expect(render([VIEW])).not.toContain('type="checkbox"');
    // One a line, and the head's «select all».
    expect(render([VIEW, CREATE]).match(/type="checkbox"/gu)).toHaveLength(4);
    expect(createButton(render([VIEW, CREATE]))).toBe('');
  });

  it('offers the create once lines are ticked, across the requests shown', () => {
    state.ticked = [INK, PAPER];
    const html = render([VIEW, CREATE]);
    expect(html).toContain(ar('bulk.selected', { n: 2 }));
    expect(html).toContain(ar(`${Q}.create`));
    expect(createButton(html)).not.toContain('disabled=""');
    expect(html).not.toContain('role="note"');
    // The ticked rows in the order shown, through the function the editor uses too.
    expect(SOURCE).toContain('rows.filter((row) => selection.selectedIds.has(row.line.lineId)),');
    expect(SOURCE).toContain('await create.mutateAsync(rfqCreateBody(lines));');
  });

  it('holds it back at more than a hundred lines, and says so', () => {
    const lines = Array.from({ length: 101 }, (_, i) => queueLine({ lineId: `l-${String(i)}` }));
    const requests = [queueRequest({ lines })];
    state.ticked = lines.slice(0, 100).map((line) => line.lineId);
    expect(createButton(render([VIEW, CREATE], { requests }))).not.toContain('disabled=""');
    state.ticked = lines.map((line) => line.lineId);
    const over = render([VIEW, CREATE], { requests });
    expect(createButton(over)).toContain('disabled=""');
    expect(over).toContain(ar(`${Q}.sourcesFull`));
  });
});

describe('another branch chosen in the top bar', () => {
  const why = ar(`${Q}.refusals.branchOutOfReach`);
  const said = (html: string): number => html.split(why).length - 1;

  it('holds the create back, said before anything is ticked and never twice', () => {
    setActiveBranch('b-2');
    expect(said(render([VIEW, CREATE]))).toBe(1);
    state.ticked = [INK];
    const ticked = render([VIEW, CREATE]);
    expect(said(ticked)).toBe(1);
    expect(createButton(ticked)).toContain('disabled=""');
    // Beside the button it holds back, not above the table any more.
    expect(ticked.indexOf(why)).toBeGreaterThan(ticked.indexOf('data-rfq-create'));
    // Nobody who could not create anyway is told so.
    state.ticked = [];
    expect(said(render([VIEW]))).toBe(0);
  });

  it('holds nothing back on the reader’s own, on every branch, or with no home branch', () => {
    state.ticked = [INK];
    for (const [active, branchId] of [
      ['b-1', 'b-1'],
      [null, 'b-1'],
      ['b-2', null],
    ] as const) {
      setActiveBranch(active);
      const html = render([VIEW, CREATE], { branchId });
      expect(said(html), `${String(active)} · ${String(branchId)}`).toBe(0);
      expect(createButton(html)).not.toContain('disabled=""');
    }
  });
});

describe('what a create says', () => {
  const t =
    (locale: Locale) =>
    (key: string, params?: Record<string, string | number>): string =>
      translate(locale, key, params);
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  const error = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const warning = vi.spyOn(toast, 'warning').mockImplementation(() => 'toast');
  beforeEach(() => {
    success.mockClear();
    error.mockClear();
    warning.mockClear();
  });

  it('opens the draft in its editor for whoever may edit it, else its record', () => {
    expect(sayCreated(rfqDraft(), true, t('ar'))).toBe('/administration/rfqs/rfq-1/edit');
    expect(sayCreated(rfqDraft(), false, t('ar'))).toBe('/administration/rfqs/rfq-1');
    expect(success).toHaveBeenLastCalledWith(ar(`${Q}.created`));
    expect(SOURCE).toContain("sayCreated(made, can('administrationRfq.edit'), t)");
  });

  it('says it was saved and why nothing opens, to a reader who may not read it', () => {
    expect(sayCreated(undefined, true, t('ar'))).toBeNull();
    expect(success).toHaveBeenCalledWith(ar(`${Q}.created`), ar(`${Q}.createdUnread`));
    expect(SOURCE).toContain('if (path !== null) navigate(path);');
  });

  it('never calls a create whose answer was lost «not created»: it may have been', async () => {
    const met = async (onLine: boolean): Promise<unknown> => {
      vi.stubGlobal('navigator', { onLine });
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
      try {
        return await createRfq({ lines: [] }).catch((failure: unknown) => failure);
      } finally {
        vi.unstubAllGlobals();
      }
    };
    const lost = await met(true);
    expect(unansweredAs(lost)).toBe('outcomeUnknown');
    for (const locale of ['ar', 'en'] as const) {
      sayCreateRefused(lost, [], locale, t(locale));
      expect(warning).toHaveBeenLastCalledWith(
        translate(locale, `${Q}.createUnanswered`),
        errorMessage(lost, locale),
      );
    }
    expect(error).not.toHaveBeenCalled();
    // One that never left made nothing, and says so.
    const kept = await met(false);
    sayCreateRefused(kept, [], 'ar', t('ar'));
    expect(error).toHaveBeenLastCalledWith(ar(`${Q}.createFailed`), errorMessage(kept, 'ar'));
    expect(warning).toHaveBeenCalledTimes(2);
  });

  it('names a refused line by its item, whose number the reader never saw, and keeps the ticks', () => {
    const sent = addQueueLines(
      [],
      [
        { request: OLDEST, line: OLDEST.lines[0] ?? queueLine() },
        { request: NEWER, line: NEWER.lines[0] ?? queueLine() },
      ],
      () => 'k',
    );
    const refused = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'lines.1.sources.0', code: 'notSourceable', message: 'x' },
    ]);
    for (const [locale, item] of [
      ['ar', 'ورق تصوير'],
      ['en', 'Copy paper'],
    ] as const) {
      sayCreateRefused(refused, sent, locale, t(locale));
      expect(error).toHaveBeenLastCalledWith(
        translate(locale, `${Q}.createFailed`),
        translate(locale, `${Q}.refusals.onItem`, {
          item: isolatedLabel(item),
          words: translate(locale, `${Q}.refusals.notSourceable`),
        }),
      );
    }
    // Cleared once the create lands, and never on a refusal.
    expect(SOURCE.match(/selection\.clear\(\);/gu)).toHaveLength(1);
    expect(SOURCE.indexOf('selection.clear();')).toBeLessThan(SOURCE.indexOf('} catch (failure)'));
  });
});
