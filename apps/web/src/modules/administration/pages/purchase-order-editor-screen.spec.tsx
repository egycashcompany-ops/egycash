// A purchase order's editor, proven against what it renders (P4 plan §7.3, §9.4; P4.W2): what an address
// without its award says, and the suppliers to choose from; one form for a new order and a stored draft,
// and none where the server offers no edit; a row for each line the award gave, what it orders the sum of
// its boxes; a limit passed red and stopping the save, or amber on a draft whose lines are as stored; one
// warehouse for them all, a line split for another and one left out; the tax and the adjustment this
// order's own; a refusal beside what it names until the reader has answered it; a save that no answer
// came to, or that met a newer draft, never losing what was typed; and one press sending one save, said in
// a toast when it is answered after the reader left, whom it takes nowhere.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the page's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the form, its boxes, buttons and warehouse boxes are
// watched. So a case runs what a press would run, and draws the page again over what it left. Only what
// needs a real element is pinned on the source: where the focus goes, and what is scrolled to.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import {
  ErrorCodes,
  MONEY_MAX_AMOUNT,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney, formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { purchaseOrderAwardKey, purchaseOrderKey } from '../api/administration-keys';
import * as ordersApi from '../api/purchase-orders-api';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { warehousePickerLabel } from '../components/WarehousePicker';
import { type OrderStore } from '../lib/purchase-order-form';
import { formatYmd } from '../lib/purchase-request-view';
import {
  awardLine,
  awardSource,
  orderDraft,
  orderLine,
  orderReturned,
  orderSource,
  orderableAward,
} from '../purchase-order-fixtures';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text, withBranchChosen } from '../screen-fixtures';
import { PurchaseOrderEditorPage } from './PurchaseOrderEditorPage';

/** What a box, a button or a warehouse box of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  stores: [] as Drawn[],
  added: { current: 0 },
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['NewOrder', 'StoredOrder', 'EditorForm', 'useRequiredFields'];
  return {
    ...actual,
    // Two of the page's refs are kept from drawing to drawing here: the count of the parts added, and
    // whether the reader is on the page still.
    useRef: (initial: unknown) =>
      initial === 0 ? page.added : initial === true ? page.here : actual.useRef(initial),
    useState: (initial: unknown) => {
      const caller =
        /\n\s+at (\w+)/u.exec((new Error().stack ?? '').replace(/^[^]*?useState.*/u, ''))?.[1] ??
        '';
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const held = (page.held[caller] ??= []);
      const at = page.asked[caller] ?? 0;
      page.asked[caller] = at + 1;
      if (at === held.length) {
        held.push(typeof initial === 'function' ? (initial as () => unknown)() : initial);
      }
      return [
        held[at],
        (next: unknown) =>
          (held[at] =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(held[at]) : next),
      ];
    },
  };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement, forwardRef } = await vi.importActual<typeof ReactModule>('react');
  const watched = (Which: unknown) =>
    forwardRef<unknown, Drawn>((props, ref) => {
      page.boxes.push(props);
      return createElement(Which as 'input', { ...props, ref } as never);
    });
  return {
    ...actual,
    Input: watched(actual.Input),
    Select: watched(actual.Select),
    Textarea: watched(actual.Textarea),
    Form: (props: Parameters<typeof actual.Form>[0]) => {
      page.submit = props.onSubmit;
      return actual.Form(props);
    },
  };
});
// An amount's box hands over what was typed, and not the event: its caret needs a real element.
vi.mock('../../../shared/ui/MoneyInput', async () => {
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    MoneyInput: ({
      value,
      onChange,
      ...props
    }: {
      value: string;
      onChange: (v: string) => void;
    }) => {
      page.boxes.push({
        ...props,
        onChange: (event: { target: { value: string } }) => onChange(event.target.value),
      });
      return createElement('input', { ...props, value, readOnly: true });
    },
  };
});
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
vi.mock('../components/WarehousePicker', async (importOriginal) => {
  const actual = await importOriginal<{ WarehousePicker: (props: never) => unknown }>();
  return {
    ...actual,
    WarehousePicker: (props: Drawn) => {
      page.stores.push(props);
      return actual.WarehousePicker(props as never);
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  getPurchaseOrder: vi.fn(),
  getPurchaseOrderAward: vi.fn(),
  createPurchaseOrder: vi.fn(),
  updatePurchaseOrder: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseOrderEditorPage.tsx'), 'utf8');

const P = 'administration.purchaseOrders';
const E = `${P}.editor`;
const R = 'administration.rfqs';
const Q = `${R}.quotations`;
const REQUEST = 'administration.purchaseRequests';
const VIEW = 'administrationPurchaseOrder.view';
const EDIT = 'administrationPurchaseOrder.edit';
const CANCEL = 'administrationPurchaseOrder.cancel';
const RFQS = 'administrationRfq.view';
const STORES = 'administrationWarehouse.view';
const HOLDS = [VIEW, 'administrationPurchaseOrder.create', EDIT, RFQS, STORES];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(ordersApi.getPurchaseOrder);
const create = vi.mocked(ordersApi.createPurchaseOrder);
const update = vi.mocked(ordersApi.updatePurchaseOrder);

beforeEach(() => {
  page.held = {};
  page.added.current = 0;
  page.here.current = true;
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
  failed.mockImplementation(() => 'toast');
});

const store = (n: number, name: string): OrderStore => ({
  warehouseId: `w-${String(n)}`,
  code: `CAI-0${String(n)}`,
  name: { ar: name, en: name },
  branchName: { ar: 'القاهرة', en: 'Cairo' },
});
const [MAIN, SPARE] = [store(1, 'المخزن الرئيسي'), store(2, 'المخزن الاحتياطي')] as const;

/** Paper of two requests, six and four of the ten offered; and three boxes of pens of one. */
const PAPER = awardLine({
  sources: [
    awardSource({ openQty: 6, defaultQty: 6 }),
    awardSource({
      purchaseRequestId: 'pr-2',
      purchaseRequestNumber: 'PR-2026-000021',
      prLineId: 'a-2',
      requesterName: 'كريم فؤاد',
      openQty: 5,
      defaultQty: 4,
    }),
  ],
});
const PENS = awardLine({
  quotationLineId: 'ql-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام', en: 'Pens' },
  offeredQty: 3,
  orderableQty: 3,
  unitPrice: 20,
  sources: [awardSource({ prLineId: 'a-3', openQty: 3, defaultQty: 3 })],
});
const AWARD = orderableAward([PAPER, PENS]);
const [OFFER] = AWARD.offers;
if (OFFER === undefined) throw new Error('no offer');
/** The award with something else said of its first supplier. */
const awardWith = (over: Partial<typeof OFFER>): AdministrationPurchaseOrderAwardDto => ({
  ...AWARD,
  offers: [{ ...OFFER, ...over }],
});

const OFFERED = [act('edit', EDIT), act('cancel', CANCEL)];
/** A stored draft: six of the paper for the main store, and no pens. */
const DRAFT = orderDraft({
  availableActions: OFFERED,
  expectedDeliveryAt: '2099-01-10',
  deliveryTerms: null,
  paymentTerms: null,
  notes: null,
  adjustment: 0,
  adjustmentNote: null,
  tax: 100,
  expiredOfferNote: null,
  lines: [
    orderLine({
      qty: 6,
      lineTotal: 750,
      deliveryWarehouse: MAIN,
      sources: [orderSource({ qty: 6 })],
    }),
  ],
});

interface Read {
  award?: AdministrationPurchaseOrderAwardDto | null;
  order?: AdministrationPurchaseOrderDetailDto | null;
  /** Whether the award is being read again. */
  fetching?: boolean;
  /** Which reads failed last: the award's, the order's. */
  failing?: readonly ('award' | 'order')[];
  failure?: Error;
  keys?: readonly string[];
}
const start = (): void => {
  page.asked = {};
  page.boxes = [];
  page.buttons = [];
  page.stores = [];
};
const NEW = '/administration/purchase-orders/new';
/** The page of a new order, at the address an RFQ's record links to, or at another. */
const creating = (
  {
    award = AWARD,
    fetching = false,
    failing = [],
    failure = new Error('boom'),
    keys = HOLDS,
  }: Read = {},
  query = '?rfqId=rfq-1&quotationId=q-1',
): string => {
  start();
  const key = purchaseOrderAwardKey('rfq-1', null);
  return renderScreen({
    element: <PurchaseOrderEditorPage />,
    route: NEW,
    path: `${NEW}${query}`,
    keys,
    seed: award === null ? [] : [[key, award]],
    fetching: fetching ? [key] : [],
    failing: failing.length === 0 ? [] : [key],
    failure,
  });
};
/** The page of the stored draft. */
const editing = ({
  award = AWARD,
  order = DRAFT,
  failing = [],
  failure = new Error('boom'),
  keys = HOLDS,
}: Read = {}): string => {
  start();
  const at = { award: purchaseOrderAwardKey('rfq-1', 'po-1'), order: purchaseOrderKey('po-1') };
  return renderScreen({
    element: <PurchaseOrderEditorPage />,
    route: '/administration/purchase-orders/:id/edit',
    path: '/administration/purchase-orders/po-1/edit',
    keys,
    seed: [
      ...(award === null ? [] : [[at.award, award] as const]),
      ...(order === null ? [] : [[at.order, order] as const]),
    ],
    failing: failing.map((which) => at[which]),
    failure,
  });
};

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
/** Types `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void => {
  const box = page.boxes.find((props) => named(props, name));
  if (box === undefined) throw new Error(`no box «${name}»`);
  (box.onChange as (event: unknown) => void)({ target: { value } });
};
const button = (name: string): Drawn | undefined =>
  page.buttons.find((props) => named(props, name));
const press = (name: string): void => {
  const found = button(name);
  if (found === undefined) throw new Error(`no button «${name}»`);
  (found.onClick as () => void)();
};
const save = (): Drawn | undefined => page.buttons.find((props) => props.type === 'submit');
/** Picks a warehouse in the box of this name. */
const pick = (name: string, picked: OrderStore | null): void => {
  const box = page.stores.find((props) => props.searchLabel === name);
  if (box === undefined) throw new Error(`no warehouse box «${name}»`);
  (box.onChange as (store: OrderStore | null) => void)(picked);
};
const valueOf = (html: string, attribute: string): string | undefined => {
  const tag = [...html.matchAll(/<(?:input|select)\b[^>]*>/gu)]
    .map((m) => m[0])
    .find((one) => one.includes(attribute));
  return / value="([^"]*)"/u.exec(tag ?? '')?.[1];
};
const digits = (n: number): string => formatNumber(n, 'ar');
/** The name of one of a row's own boxes. */
const boxOf = (n: number, label: string): string =>
  ar(`${Q}.lines.box`, { n: digits(n), label: ar(label) });
const [ONE, TWO] = ['PR-2026-000014', 'PR-2026-000021'] as const;
/** The name of the box that says how much a row takes of one request. */
const qtyOf = (n: number, number: string = ONE): string =>
  ar(`${R}.editor.sourceQty`, { n: digits(n), number: isolatedLabel(number) });
/** One row's markup, by its key. */
const rowOf = (html: string, key: string): string =>
  html
    .split('data-order-line="')
    .find((row) => row.startsWith(`${key}"`))
    ?.split('</ol>')[0] ?? '';
const keysOf = (html: string): string[] =>
  [...html.matchAll(/data-order-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null =>
  /data-order-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-order-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const figure = (html: string, label: string): string => {
  const at = html.indexOf(`<span>${ar(`${P}.totals.${label}`)}</span>`);
  return at === -1 ? 'none' : text(html.slice(at).split('</p>')[0] ?? '');
};
const money = (amount: number): string => formatMoney(amount, 'EGP', 'ar');
/** The list of what stopped the save. */
const missing = (html: string): string =>
  text(/data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '');
/** What the box over every line shows. */
const forAll = (): unknown =>
  page.stores.find((props) => props.searchLabel === ar(`${E}.oneWarehouse`))?.value;
/** How many of a row's boxes, or of a page's, are marked as asked for. */
const red = (html: string): number => html.split('data-field-missing="true"').length - 1;

const refusedBy = (
  details: { field: string; code: string; message?: string }[],
  code: string = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
): ApiError =>
  new ApiError(
    code,
    'server english',
    422,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );
const INACTIVE = ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE;
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);
const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
/** The award's second supplier, of the pens alone. */
const SECOND: typeof OFFER = {
  ...OFFER,
  quotationId: 'q-2',
  supplier: {
    supplierId: 's-2',
    code: 'SUP-00002',
    name: { ar: 'المورد الثاني', en: 'Second supplier' },
  },
  tax: 7,
  lines: [PENS],
};
/** Lets every answer already given reach the page. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const pressSave = async (): Promise<void> => {
  page.submit?.();
  await settled();
};

describe('an address without its award', () => {
  it('says that an order starts from one, with the way to the awarded RFQs for who may read them', () => {
    const html = creating({}, '');
    expect(html).toContain(ar(`${E}.startsFromAward`));
    expect(html).toContain('href="/administration/rfqs?status=awarded"');
    expect(html).not.toContain('<form');
    const without = creating({ keys: HOLDS.filter((key) => key !== RFQS) }, '');
    expect(without).toContain(ar(`${E}.startsFromAward`));
    expect(without).not.toContain('href="/administration/rfqs');
  });

  it('says of an RFQ that was not awarded that it was not, and any other failure as itself', () => {
    const none = { award: null, failing: ['award'] } as const;
    const html = creating({
      ...none,
      failure: refusedBy([{ field: 'rfqId', code: 'notAwarded' }]),
    });
    expect(html).toContain(ar(`${E}.notAwarded`));
    expect(html).toContain('href="/administration/rfqs/rfq-1"');
    expect(html).not.toContain(ar('common.retry'));
    expect(creating({ ...none, failure: crashed })).toContain(ar('common.retry'));
    expect(creating({ award: null })).not.toContain(ar('common.retry'));
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => creating({ ...none, failure: missing }))).toContain(
      ar('administration.refusals.otherBranch'),
    );
  });

  it('asks which supplier, by name, code and paper, and offers the order of whom something is left', () => {
    const second = {
      ...SECOND,
      supplierQuoteRef: null,
      expired: true,
      lines: [{ ...PENS, orderedQty: 3, orderableQty: 0 }],
    };
    const award = { ...AWARD, offers: [OFFER, second] };
    // With no quotation, one that won nothing, and one with nothing left.
    for (const query of ['', '&quotationId=q-9', '&quotationId=q-2']) {
      page.held = {};
      const html = creating({ award }, `?rfqId=rfq-1${query}`);
      expect(html, query).not.toContain('<form');
      const [, first, last] = html.split('data-order-winner="');
      expect(first, query).toContain('المورد الأول');
      expect(first, query).toContain('SUP-00001');
      expect(first, query).toContain('Q-88/2026');
      expect(first, query).not.toContain(ar(`${E}.quotationExpired`));
      // As the RFQ's own record marks it.
      expect(last, query).toMatch(
        new RegExp(`<span class="[^"]*bg-amber-100[^"]*">${ar(`${E}.quotationExpired`)}<`, 'u'),
      );
      expect(last, query).toContain(ar(`${E}.nothingLeft`));
      expect(last, query).not.toContain('<button');
      expect(last, query).not.toContain(ar(`${Q}.fields.reference`));
    }
    press(`${ar(`${P}.acts.write`)} — المورد الأول`);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${NEW}?rfqId=rfq-1&quotationId=q-1`);
  });
});

describe('the page around the form', () => {
  it('is titled for what it does, under the module and the register', () => {
    const fresh = creating();
    expect(fresh).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.newTitle`)}</h1>`, 'u'));
    page.held = {};
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.editTitle`)}</h1>`, 'u'));
    for (const html of [fresh, stored]) {
      expect(html).toContain('href="/administration/purchase-orders"');
      const headings = [...html.matchAll(/<h[23][^>]*>([^<]*)<\/h[23]>/gu)].map((m) => m[1]);
      expect(headings).toEqual([
        ar(`${P}.sections.order`),
        ar(`${P}.sections.lines`),
        ar(`${Q}.sections.totals`),
      ]);
    }
    const last = (html: string): string | undefined =>
      /<span[^>]*>([^<]*)<\/span>\s*<\/li>\s*<\/ol>/u.exec(html)?.[1];
    expect(last(fresh)).toBe(ar(`${REQUEST}.editor.newCrumb`));
    expect(last(stored)).toBe(ar(`${P}.unnumbered`));
    page.held = {};
    // One returned to its buyer has taken its number.
    expect(last(editing({ order: orderReturned({ availableActions: OFFERED }) }))).toBe(
      'PO-2026-000007',
    );
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    for (const [order, words] of [
      [orderDraft(), null],
      [orderDraft({ availableActions: [act('edit', EDIT, 'outOfReach')] }), 'outOfReach'],
      [orderDraft({ status: 'pendingApproval', availableActions: OFFERED }), null],
    ] as const) {
      page.held = {};
      const html = editing({ order });
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      expect(html).toContain('href="/administration/purchase-orders/po-1"');
      const reason = ar(`${P}.reasons.outOfReach`);
      if (words === null) expect(html).not.toContain(reason);
      else expect(html).toContain(reason);
    }
  });

  it('waits for both reads, and says one that failed, with a retry, only while nothing is held', () => {
    expect(editing({ order: null })).not.toContain(ar('common.retry'));
    expect(editing({ award: null })).not.toContain(ar('common.retry'));
    for (const which of ['order', 'award'] as const) {
      const html = editing({ [which]: null, failing: [which], failure: crashed });
      expect(html, which).not.toContain('<form');
      expect(html, which).toContain(ar('common.retry'));
    }
  });

  it('fills a new order from the award as it now is, and not as it was held while it is read again', () => {
    expect(creating({ fetching: true })).not.toContain('<form');
    expect(page.held.EditorForm).toBeUndefined();
    expect(creating()).toContain('<form');
    type('order-notes', 'عاجل');
    // Filled, it stays through every later reading.
    expect(creating({ fetching: true })).toContain('عاجل</textarea>');
  });

  it('says once what could not be read again, over the form it keeps, and asks for that alone', async () => {
    expect(unreadOf(editing())).toBeNull();
    expect(unreadOf(editing({ failing: ['order'] }))).toBe(ar(`${E}.unread`));
    expect(unreadOf(editing({ failing: ['award'] }))).toBe(ar(`${E}.leftUnread`));
    expect(unreadOf(editing({ failing: ['award', 'order'] }))).toBe(ar(`${E}.unread`));
    // Refused, the draft moved on: the order says so, and not this box.
    expect(
      unreadOf(
        editing({ failing: ['award'], failure: new ApiError(ErrorCodes.NOT_FOUND, 'x', 404) }),
      ),
    ).toBeNull();
    expect(SOURCE).toMatch(
      /if \(orderUnread\) void read\.refetch\(\);\s+if \(leftUnread\) void left\.refetch\(\);/u,
    );
    expect(SOURCE).toMatch(
      /if \(asks && draftMoved\(left\.error\)\) void read\.refetch\(\);\s+\}, \[left\.error\]\);/u,
    );
    page.held = {};
    expect(unreadOf(creating())).toBeNull();
    const html = creating({ failing: ['award'] });
    expect(html).toContain('<form');
    expect(unreadOf(html)).toBe(ar(`${E}.leftUnread`));
    const left = vi.mocked(ordersApi.getPurchaseOrderAward).mockResolvedValue(AWARD);
    press(ar('common.retry'));
    await vi.waitFor(() => expect(left).toHaveBeenCalledWith({ rfqId: 'rfq-1' }));
  });

  it('is mounted afresh for each order, and for each award of a new one', () => {
    expect(SOURCE).toContain('return <StoredOrder key={id} id={id} />;');
    expect(SOURCE).toContain('return <NewOrder key={`${rfqId}.${quotationId}`} rfqId={rfqId}');
  });

  it('stays, with what was typed, once the edit is gone: Save says why it cannot be pressed', async () => {
    editing();
    type('order-notes', 'عاجل');
    const moved = editing({ order: orderDraft({ status: 'pendingApproval', version: 4 }) });
    expect(moved).toContain('عاجل</textarea>');
    expect(alertOf(moved)).toBe(ar(`${E}.notEditable`));
    // The alert is a long form away from Save, whose tooltip a phone never shows.
    expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
    expect(moved.indexOf('data-order-held')).toBeGreaterThan(moved.indexOf('id="order-tax"'));
    expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    const away = editing({
      order: { ...DRAFT, version: 4, availableActions: [act('edit', EDIT, 'outOfReach')] },
    });
    expect(alertOf(away)).toBe(ar(`${P}.reasons.outOfReach`));
    // Offered again, as a branch in reach again: it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });

  it('stays, marked and unchanged, when others order all that was left meanwhile', () => {
    creating();
    type('order-notes', 'عاجل');
    const none = [PAPER, PENS].map((line) => ({
      ...line,
      orderedQty: line.offeredQty,
      orderableQty: 0,
    }));
    const html = creating({ award: orderableAward(none) });
    expect(html).toContain('عاجل</textarea>');
    expect(valueOf(html, `aria-label="${qtyOf(1)}"`)).toBe('6');
    expect(rowOf(html, 'ql-1')).toContain(ar(`${P}.lines.takenOfferNone`));
  });

  it('is left for the RFQ or for the record by «إلغاء», and waits while its write is out', () => {
    creating();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith('/administration/rfqs/rfq-1');
    page.held = {};
    editing();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith('/administration/purchase-orders/po-1');
    expect(SOURCE).toContain('const saving = create.isPending || update.isPending || rereading;');
    expect(SOURCE).toContain('loading={saving}');
  });

  it('tells who may not cancel a stored draft whom to ask, and nobody else', () => {
    const words = ar(`${E}.draftKept`);
    expect(editing()).not.toContain(words);
    page.held = {};
    const mayNot = orderDraft({ availableActions: [act('edit', EDIT)] });
    expect(editing({ order: mayNot })).toContain(words);
    page.held = {};
    // Nothing is stored yet to be cancelled.
    expect(creating()).not.toContain(words);
  });
});

describe('the order’s own words', () => {
  it('name its supplier and its RFQ as text, and offer a day, the terms and a note', () => {
    const html = creating();
    const settledPart = html.split('id="order-delivery"')[0] ?? '';
    expect(settledPart).toContain('<span dir="auto">المورد الأول</span>');
    expect(settledPart).toMatch(/<span dir="ltr"[^>]*>SUP-00001<\/span>/u);
    expect(settledPart).toMatch(/<span dir="ltr"[^>]*>RFQ-2026-000007<\/span>/u);
    const drawn = Object.fromEntries(page.boxes.map((props) => [props.id, props]));
    expect(drawn['order-delivery']).toMatchObject({ type: 'date', dir: 'ltr' });
    expect(drawn['order-delivery-terms']).toMatchObject({ dir: 'auto', maxLength: 500 });
    expect(drawn['order-payment-terms']).toMatchObject({ dir: 'auto', maxLength: 500 });
    expect(drawn['order-notes']).toMatchObject({ dir: 'auto', maxLength: 2000 });
    expect(drawn['order-adjustment-note']).toMatchObject({ dir: 'auto', maxLength: 1000 });
    // A draft is saved without its day and its warehouses; the submission asks for them: for the
    // day, and at each line that has no warehouse yet.
    expect(html.split(ar(`${E}.neededToSubmit`))).toHaveLength(1 + 1 + 2);
    // A line left out needs none.
    press(boxOf(1, `${E}.leaveOut`));
    expect(creating().split(ar(`${E}.neededToSubmit`))).toHaveLength(1 + 1 + 1);
    page.held = {};
    creating();
    pick(ar(`${E}.oneWarehouse`), MAIN);
    expect(creating().split(ar(`${E}.neededToSubmit`))).toHaveLength(1 + 1);
    for (const id of ['order-delivery', 'order-delivery-terms', 'order-tax']) {
      expect(html, id).toContain(`<label for="${id}"`);
    }
  });

  it('say of a delivery day that has passed that it has, which stops nothing', async () => {
    fillIn();
    type('order-delivery', '2020-01-01');
    expect(creating()).toContain(ar(`${P}.refusals.deliveryPast`));
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
    page.held = {};
    creating();
    type('order-delivery', '2099-01-01');
    expect(creating()).not.toContain(ar(`${P}.refusals.deliveryPast`));
  });

  it('do not send a day that is none on the server’s calendar, and name it', async () => {
    fillIn();
    type('order-delivery', '0027-02-01');
    creating();
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    const html = creating();
    expect(missing(html)).toContain(ar(`${P}.fields.delivery`));
    // Its box is marked, and told of a wrong day: it is filled, and a draft needs none.
    const box = html.slice(html.lastIndexOf('<div', html.indexOf('for="order-delivery"')));
    const field = box.slice(0, box.indexOf('for="order-delivery-terms"'));
    expect(field).toContain('data-field-missing="true"');
    expect(field).toContain(ar(`${E}.dayInvalid`));
    expect(field).not.toContain('data-field-missing-note');
  });

  it('ask for the supplier’s word once its offer has expired, and keep one already written', async () => {
    expect(creating()).not.toContain('data-order-expired');
    expect(creating()).not.toContain('id="order-expired-note"');
    page.held = {};
    const award = awardWith({ expired: true });
    const html = creating({ award });
    expect(html).toContain(ar(`${E}.expired`, { date: formatYmd('2027-01-15', 'ar') }));
    expect(html).toContain(ar(`${E}.expiredHint`));
    // Said right over the box that answers it.
    expect(html.split('data-order-expired=""')[1]).toMatch(
      /^[^>]*>[^<]*<\/p><div[^>]*><label for="order-expired-note"/u,
    );
    // Asked for at the submission alone.
    fillIn(award);
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
    page.held = {};
    const kept = editing({ order: { ...DRAFT, expiredOfferNote: 'أكد المورد' } });
    expect(kept).toContain('أكد المورد</textarea>');
    expect(kept).not.toContain('data-order-expired');
    expect(editing({ award })).toContain('data-order-expired');
  });
});

describe('its lines', () => {
  it('are the award’s, each with its item, its price and what is left as text, in its order', () => {
    const html = creating();
    expect(keysOf(html)).toEqual(['ql-1', 'ql-2']);
    const plain = (words: string): string => words.replace(/\s+/gu, ' ');
    const row = plain(text(rowOf(html, 'ql-1').replace(/<\/span>/gu, '</span> ')));
    expect(row).toContain(ar(`${REQUEST}.editor.line`, { n: digits(1) }));
    expect(row).toContain('ورق تصوير ITM-00001');
    for (const [label, value] of [
      [`${Q}.lines.offeredQty`, digits(10)],
      [`${REQUEST}.lines.ordered`, digits(0)],
      [`${E}.orderable`, digits(10)],
      [`${P}.lines.unit`, 'رزمة'],
      [`${P}.lines.unitPrice`, money(125)],
    ] as const) {
      expect(row, label).toContain(plain(`${ar(label)}: ${value}`));
    }
    // Neither the item nor the price has a box: the award said them.
    expect(
      page.boxes.filter((props) =>
        String(props['aria-label']).includes(ar(`${P}.lines.unitPrice`)),
      ),
    ).toEqual([]);
    const service = creating({
      award: orderableAward([{ ...PAPER, stockTracked: false, unitName: null }]),
    });
    expect(service).toContain(ar('administration.items.picker.nonStock'));
    expect(service).toContain(`${ar(`${P}.lines.unit`)}: —`);
    // A quantity stays whole; the unit's name, which may be long, wraps.
    expect(html).toContain(`<span>${ar(`${P}.lines.unit`)}: رزمة</span>`);
    // Part of it ordered already, each figure is its own.
    const part = creating({
      award: orderableAward([{ ...PAPER, orderedQty: 3, orderableQty: 5 }]),
    });
    for (const [label, value] of [
      [`${Q}.lines.offeredQty`, 10],
      [`${REQUEST}.lines.ordered`, 3],
      [`${E}.orderable`, 5],
    ] as const) {
      expect(part, label).toContain(`tabular-nums">${ar(label)}: ${digits(value)}</span>`);
    }
  });

  it('name a request whose number cannot be read by a dash, and its box so', () => {
    const [source] = PAPER.sources;
    if (source === undefined) throw new Error('no source');
    const html = creating({
      award: orderableAward([{ ...PAPER, sources: [{ ...source, purchaseRequestNumber: null }] }]),
    });
    expect(html).toContain('<span dir="ltr">—</span>');
    expect(html).toContain(`aria-label="${qtyOf(1, '—')}"`);
  });

  it('say of a total past the largest amount that it is, at the line', () => {
    const award = orderableAward([{ ...PAPER, unitPrice: MONEY_MAX_AMOUNT }]);
    const row = rowOf(creating({ award }), 'ql-1');
    expect(row).toContain(ar(`${Q}.refusals.lineTooLarge`));
    expect(text(row)).toContain(`${ar(`${P}.lines.lineTotal`)}: —`);
  });

  it('take of each request what the server split, by its number, its requester and what is still to buy', () => {
    const html = creating();
    expect(valueOf(html, `aria-label="${qtyOf(1)}"`)).toBe('6');
    expect(valueOf(html, `aria-label="${qtyOf(1, TWO)}"`)).toBe('4');
    expect(valueOf(html, `aria-label="${qtyOf(2)}"`)).toBe('3');
    const second = rowOf(html, 'ql-1').split('data-order-source="a-2"')[1] ?? '';
    expect(second).toContain('<span dir="ltr">PR-2026-000021</span>');
    expect(text(second)).toContain('كريم فؤاد — فرع القاهرة');
    expect(second).toContain(ar(`${R}.editor.stillToBuy`, { qty: digits(5), unit: 'رزمة' }));
    const box = page.boxes.find((props) => named(props, qtyOf(1)));
    expect(box).toMatchObject({ rule: 'integer', dir: 'ltr' });
  });

  it('come to the sum of their boxes and its total, as they are typed', () => {
    creating();
    type(qtyOf(1), '٢');
    const row = rowOf(creating(), 'ql-1');
    const said = text(row);
    expect(said).toContain(`${ar(`${P}.lines.qty`)}: ${digits(6)}`);
    expect(said).toContain(`${ar(`${P}.lines.lineTotal`)}: ${money(750)}`);
    type(qtyOf(1), '1.5');
    const unread = rowOf(creating(), 'ql-1');
    expect(unread).toContain(ar(`${REQUEST}.errors.wholeQty`));
    expect(text(unread)).toContain(`${ar(`${P}.lines.qty`)}: —`);
    expect(text(unread)).toContain(`${ar(`${P}.lines.lineTotal`)}: —`);
    const notes = page.boxes.find((props) => named(props, boxOf(1, `${P}.lines.notes`)));
    expect(notes).toMatchObject({ dir: 'auto', maxLength: 500 });
  });

  it('that hold what cannot be read stop the save, each by its number', async () => {
    fillIn();
    type(qtyOf(1), '1.5');
    creating();
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(missing(creating())).toContain(boxOf(1, `${P}.lines.qty`));
  });

  it('are red past what is left, of the offer or of a request, and stop the save', async () => {
    creating();
    type(qtyOf(1, TWO), '5');
    const eleven = rowOf(creating(), 'ql-1');
    expect(eleven).toMatch(
      new RegExp(
        `<p class="[^"]*text-red-600[^"]*" data-order-over="">${ar(`${P}.lines.takenOffer`, { qty: digits(10) })}<`,
        'u',
      ),
    );
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    // The list of what is missing names it by its line.
    expect(missing(creating())).toContain(boxOf(1, `${P}.lines.qty`));
    type(qtyOf(1, TWO), '0');
    creating();
    type(qtyOf(1), '7');
    const seven = rowOf(creating(), 'ql-1');
    expect(seven).toContain(ar(`${P}.lines.takenSource`, { qty: digits(6) }));
    expect(seven).not.toContain('data-order-over');
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    // Said at the box of the request that is short, and not at the other.
    const [, first, other] = seven.split('data-order-source="');
    expect(first).toContain(ar(`${P}.lines.takenSource`, { qty: digits(6) }));
    expect(other?.split('</ul>')[0]).not.toContain(
      ar(`${P}.lines.takenSource`, { qty: digits(6) }),
    );
  });

  it('are red where a part asks past a request, and not at another part that takes nothing of it', () => {
    creating();
    press(boxOf(1, `${E}.split`));
    creating();
    type(qtyOf(1), '7');
    const html = creating();
    const words = ar(`${P}.lines.takenSource`, { qty: digits(6) });
    expect(rowOf(html, 'ql-1')).toContain(words);
    expect(rowOf(html, 'new-1')).not.toContain(words);
  });

  it('are amber on a draft whose lines are as stored, which another order overtook: the rest is saved', async () => {
    const award = orderableAward([
      { ...PAPER, orderedQty: 8, orderableQty: 2, sources: [awardSource({ openQty: 4 })] },
      PENS,
    ]);
    editing({ award });
    const row = rowOf(editing({ award }), 'l-1');
    expect(row).toMatch(/<p class="[^"]*text-amber-600[^"]*" data-order-over="">/u);
    expect(row).toContain(ar(`${P}.lines.takenOffer`, { qty: digits(2) }));
    expect(row).toContain(ar(`${P}.lines.takenSource`, { qty: digits(4) }));
    expect(row).not.toContain('text-red-600');
    type('order-notes', 'عاجل');
    editing({ award });
    update.mockResolvedValue(DRAFT);
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('po-1', { notes: 'عاجل', version: 3 });
    // Once a line is typed on, the save sends them all, and the limit stops it.
    page.held = {};
    update.mockClear();
    editing({ award });
    type(qtyOf(1), '5');
    expect(rowOf(editing({ award }), 'l-1')).toMatch(
      /<p class="[^"]*text-red-600[^"]*" data-order-over="">/u,
    );
    await pressSave();
    expect(update).not.toHaveBeenCalled();
  });

  it('left out stay to be ordered again, say so, and ask for nothing', async () => {
    creating();
    press(boxOf(2, `${E}.leaveOut`));
    const row = rowOf(creating(), 'ql-2');
    expect(row).toContain(ar(`${E}.notOrdered`));
    expect(valueOf(row, `aria-label="${qtyOf(2)}"`)).toBe('');
    expect(button(boxOf(2, `${E}.leaveOut`))).toBeUndefined();
    expect(button(boxOf(2, `${E}.split`))).toBeUndefined();
    // With a note and no quantity it is on the order again, and asks for one.
    type(boxOf(2, `${P}.lines.notes`), 'أزرق');
    creating();
    page.submit?.();
    const noted = creating();
    expect(rowOf(noted, 'ql-2')).not.toContain(ar(`${E}.notOrdered`));
    expect(red(rowOf(noted, 'ql-2'))).toBe(1);
    expect(red(rowOf(noted, 'ql-1').split('data-order-line')[0] ?? '')).toBe(0);
    await settled();
    expect(create).not.toHaveBeenCalled();
  });

  it('split into a part of its own right under it, which can be taken off, and the last cannot', () => {
    creating();
    expect(button(ar(`${REQUEST}.editor.removeLine`, { n: digits(1) }))).toBeUndefined();
    press(boxOf(1, `${E}.split`));
    const html = creating();
    expect(keysOf(html)).toEqual(['ql-1', 'new-1', 'ql-2']);
    expect(valueOf(rowOf(html, 'new-1'), `aria-label="${qtyOf(2)}"`)).toBe('');
    // Numbered as they stand, each part with its trash, and the pens with none.
    expect(rowOf(html, 'ql-2')).toContain(ar(`${REQUEST}.editor.line`, { n: digits(3) }));
    expect(button(ar(`${REQUEST}.editor.removeLine`, { n: digits(3) }))).toBeUndefined();
    press(boxOf(3, `${E}.split`));
    expect(keysOf(creating())).toEqual(['ql-1', 'new-1', 'ql-2', 'new-2']);
    // The first part of a line may go too, so long as one stays.
    press(ar(`${REQUEST}.editor.removeLine`, { n: digits(1) }));
    expect(keysOf(creating())).toEqual(['new-1', 'ql-2', 'new-2']);
    expect(button(ar(`${REQUEST}.editor.removeLine`, { n: digits(1) }))).toBeUndefined();
  });

  it('hand the focus to a row that is there, for the button just pressed is not', () => {
    creating();
    press(boxOf(1, `${E}.split`));
    expect(page.held.EditorForm).toContainEqual({ key: 'new-1' });
    creating();
    press(boxOf(3, `${E}.leaveOut`));
    expect(page.held.EditorForm).toContainEqual({ key: 'ql-2' });
    creating();
    press(ar(`${REQUEST}.editor.removeLine`, { n: digits(2) }));
    expect(page.held.EditorForm).toContainEqual({ key: 'ql-1' });
    // The first part of the second line gone, it is the part that stays, and of no other line.
    page.held = {};
    creating();
    press(boxOf(2, `${E}.split`));
    const part = keysOf(creating())[2];
    press(ar(`${REQUEST}.editor.removeLine`, { n: digits(2) }));
    expect(keysOf(creating())).toEqual(['ql-1', part]);
    expect(page.held.EditorForm).toContainEqual({ key: part });
  });

  it('of which nothing could be ordered when the form opened are facts alone, and stay so', () => {
    const gone = { ...PENS, orderedQty: 3, orderableQty: 0 };
    const html = editing({ award: orderableAward([PAPER, gone]) });
    const row = rowOf(html, 'ql-2');
    expect(row).toContain('ITM-00002');
    expect(row).toContain(ar(`${E}.notOrdered`));
    expect(row).not.toContain('<input');
    // The draft's own row keeps its boxes, however little is left of it.
    page.held = {};
    const none = { ...PAPER, orderedQty: 10, orderableQty: 0 };
    expect(rowOf(editing({ award: orderableAward([none, PENS]) }), 'l-1')).toContain('<input');
    // Taken while the form is open, a line keeps its boxes; freed, one without them gets none.
    page.held = {};
    editing();
    expect(rowOf(editing({ award: orderableAward([PAPER, gone]) }), 'ql-2')).toContain('<input');
    page.held = {};
    // A second order of the award: the server splits nothing of a line that is all on orders.
    const all = {
      ...gone,
      sources: [awardSource({ prLineId: 'a-3', openQty: 3, defaultQty: 0 })],
    };
    const again = creating({ award: orderableAward([PAPER, all]) });
    expect(rowOf(again, 'ql-1')).toContain('<input');
    expect(rowOf(again, 'ql-2')).not.toContain('<input');
    expect(rowOf(creating(), 'ql-2')).not.toContain('<input');
  });
});

describe('where they are delivered', () => {
  it('is one warehouse for them all by one pick, shown while they share it, or each its own', () => {
    expect(creating()).toContain(ar(`${E}.oneWarehouseHint`));
    expect(forAll()).toBeNull();
    pick(ar(`${E}.oneWarehouse`), MAIN);
    const applied = creating();
    for (const key of ['ql-1', 'ql-2']) {
      expect(rowOf(applied, key), key).toContain('المخزن الرئيسي (CAI-01) — القاهرة');
    }
    expect(forAll()).toEqual(MAIN);
    pick(boxOf(2, `${P}.lines.warehouse`), SPARE);
    const own = creating();
    expect(rowOf(own, 'ql-1')).toContain(warehousePickerLabel(MAIN, 'ar'));
    expect(rowOf(own, 'ql-2')).toContain(warehousePickerLabel(SPARE, 'ar'));
    expect(forAll()).toBeNull();
    // Taken off there, it is taken off every line.
    pick(ar(`${E}.oneWarehouse`), SPARE);
    creating();
    pick(ar(`${E}.oneWarehouse`), null);
    const none = creating();
    for (const key of ['ql-1', 'ql-2']) expect(rowOf(none, key), key).not.toContain('CAI-0');
  });

  it('is said and not picked by who may not read warehouses, and why once', () => {
    const keys = HOLDS.filter((key) => key !== STORES);
    const html = editing({ keys });
    expect(html.split(ar('administration.warehouses.picker.noAccess'))).toHaveLength(2);
    expect(html).not.toContain(ar(`${E}.oneWarehouseHint`));
    // As the order's record writes it, its code in its own direction.
    expect(rowOf(html, 'l-1')).toMatch(
      /المخزن الرئيسي <span dir="ltr"[^>]*>CAI-01<\/span> — القاهرة/u,
    );
    expect(page.stores.map(({ searchLabel }) => searchLabel)).toEqual([ar(`${E}.oneWarehouse`)]);
    // A part is for another warehouse, which they could not say.
    expect(button(boxOf(1, `${E}.split`))).toBeUndefined();
    expect(button(boxOf(1, `${E}.leaveOut`))).toBeDefined();
  });
});

describe('the totals', () => {
  it('are this order’s, as typed: the net, then what its adjustment and its tax make of it', () => {
    const html = creating();
    expect(figure(html, 'net')).toBe(`${ar(`${P}.totals.net`)}${money(1310)}`);
    expect(figure(html, 'final')).toBe(`${ar(`${P}.totals.final`)}${money(1310 + 50 + 182)}`);
    type('order-direction', 'takesOff');
    expect(figure(creating(), 'final')).toBe(`${ar(`${P}.totals.final`)}${money(1310 - 50 + 182)}`);
    type('order-tax', '');
    expect(figure(creating(), 'final')).toBe(`${ar(`${P}.totals.final`)}—`);
  });

  it('say what the whole quotation’s were beside boxes that open empty on a part of it', () => {
    const html = creating({ award: awardWith({ takesWhole: false }) });
    expect(valueOf(html, 'id="order-tax"')).toBe('');
    expect(valueOf(html, 'id="order-adjustment"')).toBe('');
    expect(html).toContain(ar(`${E}.taxHint`, { amount: money(182) }));
    expect(html).toMatch(
      new RegExp(`${ar(`${E}.adjustmentHint`, { words: '' }).trim()} [^<]*${digits(50)}`, 'u'),
    );
    page.held = {};
    expect(creating({ award: awardWith({ adjustment: 0 }) })).not.toContain(
      ar(`${E}.adjustmentHint`, { words: '' }).trim(),
    );
  });

  it('ask for the tax always, and for the adjustment’s note once there is one', async () => {
    const award = awardWith({ takesWhole: false });
    expect(creating({ award })).not.toContain('id="order-adjustment-note"');
    type('order-adjustment', '50');
    expect(creating({ award })).toContain(ar(`${Q}.fields.notesHint`));
    type('order-adjustment', '');
    creating({ award });
    page.submit?.();
    const html = creating({ award });
    expect(red(html)).toBe(1);
    expect(html.split(ar(`${E}.tax`)).length).toBeGreaterThan(2);
    type('order-tax', '0');
    creating({ award });
    type('order-adjustment', '50');
    const adjusted = creating({ award });
    expect(red(adjusted)).toBe(1);
    expect(adjusted.split(ar(`${P}.totals.adjustmentNote`)).length).toBeGreaterThan(2);
    await settled();
    expect(create).not.toHaveBeenCalled();
  });

  it('below zero or past the largest amount are said at the total, and send nothing', async () => {
    creating();
    type('order-direction', 'takesOff');
    creating();
    type('order-adjustment', '5000');
    creating();
    type('order-adjustment-note', 'خصم');
    const below = creating();
    expect(below).toMatch(
      new RegExp(`data-order-final="">${ar(`${P}.refusals.totalNegative`)}<`, 'u'),
    );
    expect(figure(below, 'final')).toBe(`${ar(`${P}.totals.final`)}—`);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    type('order-adjustment', '9'.repeat(17));
    expect(creating()).toContain(ar(`${Q}.errors.amount`));
    type('order-adjustment', '0');
    creating();
    type('order-tax', String(MONEY_MAX_AMOUNT));
    expect(creating()).toContain(ar(`${Q}.refusals.totalTooLarge`));
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(SOURCE).toMatch(
      /if \(typeof figures\.final !== 'number'\) \{\s+finalRef\.current\?\.focus\(\);\s+return;/u,
    );
  });

  it('of an order past a hundred quantities are not sent: it says how many to take off', async () => {
    const many = orderableAward(
      Array.from({ length: 102 }, (_, n) => ({
        ...PENS,
        quotationLineId: `ql-${String(n)}`,
        sources: [awardSource({ prLineId: `s-${String(n)}`, openQty: 3, defaultQty: 3 })],
      })),
    );
    const html = creating({ award: many });
    expect(html).toContain(ar(`${E}.sourcesOver`, { over: digits(2) }));
    type('order-adjustment', '');
    creating({ award: many });
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(SOURCE).toMatch(/if \(over > 0\) \{\s+sourcesOverRef\.current\?\.focus\(\);\s+return;/u);
  });
});

/** A new order's form, complete: the quotation's adjustment explained. */
const fillIn = (award = AWARD): void => {
  creating({ award });
  type('order-adjustment-note', 'نقل');
  creating({ award });
};
/** In a tab of its own: the form, and what is typed on it, waits. */
const ORDERS_LINK =
  /<a (?=[^>]*target="_blank")[^>]*href="\/administration\/purchase-orders\?rfqId=rfq-1"[^>]*>[^<]*<\/a><\/div>/u;

describe('a new order', () => {
  it('sends what the form holds and no price, says so and opens its record', async () => {
    create.mockResolvedValue(orderDraft({ id: 'po-9' }));
    creating();
    pick(boxOf(1, `${P}.lines.warehouse`), MAIN);
    creating();
    press(boxOf(2, `${E}.leaveOut`));
    fillIn();
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      rfqId: 'rfq-1',
      quotationId: 'q-1',
      deliveryTerms: null,
      paymentTerms: null,
      notes: null,
      adjustment: 50,
      adjustmentNote: 'نقل',
      tax: 182,
      lines: [
        {
          quotationLineId: 'ql-1',
          deliveryWarehouseId: 'w-1',
          sources: [
            { purchaseRequestId: 'pr-1', prLineId: 'a-1', qty: 6 },
            { purchaseRequestId: 'pr-2', prLineId: 'a-2', qty: 4 },
          ],
        },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${R}.created`));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/purchase-orders/po-9');
  });

  it('is of the supplier the address names, whichever the award names first', async () => {
    const award = { ...AWARD, offers: [OFFER, SECOND] };
    const query = '?rfqId=rfq-1&quotationId=q-2';
    const html = creating({ award }, query);
    expect(html).toContain('SUP-00002');
    expect(html).not.toContain('SUP-00001');
    create.mockResolvedValue(DRAFT);
    type('order-adjustment-note', 'نقل');
    creating({ award }, query);
    await pressSave();
    expect(create.mock.lastCall?.[0]).toMatchObject({
      quotationId: 'q-2',
      tax: 7,
      lines: [{ quotationLineId: 'ql-2' }],
    });
  });

  it('is not sent with a reason of spaces for its adjustment', async () => {
    creating();
    type('order-adjustment-note', '  ');
    creating();
    await pressSave();
    expect(create).not.toHaveBeenCalled();
  });

  it('answered with no body is out of the reader’s reach now: they are told, and go to the home', async () => {
    create.mockResolvedValue(undefined);
    fillIn();
    await pressSave();
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${R}.created`), ar(`${P}.outcomes.gone`));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });

  it('that no answer came to may have been saved: it says so, with the way to the RFQ’s orders', async () => {
    create.mockRejectedValueOnce(crashed);
    fillIn();
    await pressSave();
    const html = creating();
    expect(alertOf(html)).toBe(ar(`${E}.recordUnknown`));
    expect(html).toMatch(ORDERS_LINK);
    expect(html).toContain('نقل</textarea>');
    // Refused for something known, there is nothing to look for.
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    create.mockRejectedValueOnce(forbidden);
    await pressSave();
    const known = creating();
    expect(alertOf(known)).toBe(errorMessage(forbidden, 'ar'));
    expect(known).not.toMatch(ORDERS_LINK);
  });

  /** The first line left out, so the server's first is the form's second, for the main store; saved. */
  const refusedSecond = async (error: ApiError): Promise<string> => {
    create.mockRejectedValueOnce(error);
    creating();
    press(boxOf(1, `${E}.leaveOut`));
    creating();
    pick(boxOf(2, `${P}.lines.warehouse`), MAIN);
    fillIn();
    await pressSave();
    return creating();
  };
  const firstRow = (html: string): string => rowOf(html, 'ql-1').split('data-order-line')[0] ?? '';

  it('refused for what a line asks for says it at that line’s box, until less is asked', async () => {
    const [source, offer] = [
      ar(`${P}.lines.takenSource`, { qty: digits(2) }),
      ar(`${P}.lines.takenOffer`, { qty: digits(1) }),
    ] as const;
    const refusal = refusedBy([
      { field: 'lines.0.sources.0.qty', code: 'qtyTooLarge', message: '2' },
      { field: 'lines.0.qty', code: 'overOffered', message: '1' },
    ]);
    const html = await refusedSecond(refusal);
    for (const words of [source, offer]) {
      expect(rowOf(html, 'ql-2'), words).toContain(words);
      expect(firstRow(html), words).not.toContain(words);
    }
    // Each is at its place, so the alert says only that the save was refused.
    expect(alertOf(html)).toBe(errorMessage(refusal, 'ar'));
    type(qtyOf(2), '1');
    const fewer = creating();
    for (const words of [source, offer]) expect(rowOf(fewer, 'ql-2')).not.toContain(words);
    // All of it answered, the alert goes with it: only the next save can say more.
    expect(alertOf(fewer)).toBeNull();
  });

  /** What is written under each request of the first line. */
  const requests = (html: string): string[] =>
    (rowOf(html, 'ql-1').split('</ul>')[0] ?? '').split('data-order-source="').slice(1);

  it('refused for a request of a line says it at that request, whichever of them the save took', async () => {
    const gone = ar(`${P}.lines.takenSourceNone`);
    create.mockRejectedValueOnce(
      refusedBy([{ field: 'lines.0.sources.1', code: 'notSourceable' }]),
    );
    fillIn();
    await pressSave();
    const [first, second] = requests(creating());
    expect(second).toContain(gone);
    expect(first).not.toContain(gone);
    // None of the first is taken, so the server's first is the second here.
    const two = ar(`${P}.lines.takenSource`, { qty: digits(2) });
    create.mockRejectedValueOnce(
      refusedBy([{ field: 'lines.0.sources.0.qty', code: 'qtyTooLarge', message: '2' }]),
    );
    type(qtyOf(1), '0');
    creating();
    await pressSave();
    const [none, taken] = requests(creating());
    expect(taken).toContain(two);
    expect(none).not.toContain(two);
  });

  it('refused for a retired warehouse or item says it at the box or the line, until it is answered', async () => {
    const [warehouse, item] = [
      ar(`${P}.refusals.warehouseInactive`),
      ar(`${P}.refusals.itemInactive`),
    ] as const;
    const html = await refusedSecond(
      refusedBy(
        [
          { field: 'lines.0.deliveryWarehouseId', code: 'inactive' },
          { field: 'lines.0.itemId', code: 'inactive' },
        ],
        INACTIVE,
      ),
    );
    for (const words of [warehouse, item]) {
      expect(rowOf(html, 'ql-2'), words).toContain(words);
      expect(firstRow(html), words).not.toContain(words);
    }
    expect(page.stores.filter((props) => props.error === true)).toMatchObject([
      { searchLabel: boxOf(2, `${P}.lines.warehouse`) },
    ]);
    pick(boxOf(2, `${P}.lines.warehouse`), SPARE);
    const moved = rowOf(creating(), 'ql-2');
    expect(moved).not.toContain(warehouse);
    expect(moved).toContain(item);
    press(boxOf(2, `${E}.leaveOut`));
    expect(alertOf(creating())).toBeNull();
  });

  it('refused for the order itself says it above, or at the box it is about', async () => {
    create.mockRejectedValueOnce(refusedBy([{ field: 'supplierId', code: 'inactive' }], INACTIVE));
    fillIn();
    await pressSave();
    expect(alertOf(creating())).toBe(ar(`${P}.refusals.supplierInactive`));
    create.mockRejectedValueOnce(refusedBy([{ field: 'finalTotal', code: 'negative' }]));
    await pressSave();
    expect(creating()).toMatch(
      new RegExp(`data-order-final="">${ar(`${P}.refusals.totalNegative`)}<`, 'u'),
    );
    type('order-tax', '200');
    expect(creating()).not.toContain('data-order-final');
  });
});

describe('a stored draft', () => {
  it('sends what changed alone, with the version it was judged by, says so and opens its record', async () => {
    update.mockResolvedValue(DRAFT);
    const html = editing();
    expect(valueOf(html, 'id="order-delivery"')).toBe('2099-01-10');
    expect(valueOf(html, 'id="order-tax"')).toBe('100');
    expect(rowOf(html, 'ql-2')).toContain(ar(`${E}.notOrdered`));
    type('order-payment-terms', 'آجل');
    editing();
    type(qtyOf(2), '2');
    editing();
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('po-1', {
      paymentTerms: 'آجل',
      lines: [
        {
          lineId: 'l-1',
          quotationLineId: 'ql-1',
          deliveryWarehouseId: 'w-1',
          sources: [{ purchaseRequestId: 'pr-1', prLineId: 'a-1', qty: 6 }],
        },
        {
          quotationLineId: 'ql-2',
          sources: [{ purchaseRequestId: 'pr-1', prLineId: 'a-3', qty: 2 }],
        },
      ],
      version: 3,
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/purchase-orders/po-1');
  });

  it('is judged by the draft it was opened on, however the order moved since: their words stand', async () => {
    update.mockResolvedValue(DRAFT);
    editing();
    type('order-notes', 'عاجل');
    // A signal read it again: another's terms, and more of the paper than is left.
    const moved = {
      ...DRAFT,
      version: 4,
      paymentTerms: 'آجل',
      lines: [orderLine({ qty: 2, lineTotal: 250, sources: [orderSource({ qty: 2 })] })],
    };
    const award = orderableAward([{ ...PAPER, orderedQty: 10, orderableQty: 0 }, PENS]);
    editing({ order: moved, award });
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('po-1', { notes: 'عاجل', version: 3 });
  });

  it('refused for one of its lines says it at that line’s box', async () => {
    const refusal = refusedBy([
      { field: 'lines.0.sources.0.qty', code: 'qtyTooLarge', message: '2' },
    ]);
    update.mockRejectedValueOnce(refusal);
    editing();
    type(qtyOf(1), '5');
    editing();
    await pressSave();
    const html = editing();
    expect(rowOf(html, 'l-1')).toContain(ar(`${P}.lines.takenSource`, { qty: digits(2) }));
    expect(alertOf(html)).toBe(errorMessage(refusal, 'ar'));
  });

  it('whose save was lost says the server’s own words: its record shows whether it landed', async () => {
    update.mockRejectedValueOnce(crashed);
    editing();
    type('order-notes', 'عاجل');
    editing();
    await pressSave();
    const html = editing();
    expect(alertOf(html)).toBe(errorMessage(crashed, 'ar'));
    expect(html).not.toMatch(ORDERS_LINK);
  });
});

describe('a save judged against a draft that has moved on', () => {
  const NEWER: AdministrationPurchaseOrderDetailDto = {
    ...DRAFT,
    version: 5,
    paymentTerms: 'آجل ثلاثون يومًا',
    lines: [
      ...DRAFT.lines,
      orderLine({
        lineId: 'l-2',
        quotationLineId: 'ql-2',
        qty: 1,
        deliveryWarehouse: SPARE,
        sources: [orderSource({ prLineId: 'a-3', qty: 1 })],
      }),
    ],
  };
  /** The draft's note changed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    editing();
    type('order-notes', 'عاجل');
    editing();
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    const html = editing({ order: NEWER });
    expect(html).toContain('عاجل</textarea>');
    expect(valueOf(html, 'id="order-payment-terms"')).toBe('آجل ثلاثون يومًا');
    expect(valueOf(html, `aria-label="${qtyOf(2)}"`)).toBe('1');
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('po-1', { notes: 'عاجل', version: 5 });
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let answer: (order: AdministrationPurchaseOrderDetailDto) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    type('order-delivery-terms', 'فورًا');
    answer(NEWER);
    await settled();
    const html = editing({ order: NEWER });
    expect(alertOf(html)).toBe(ar(`${E}.stale`));
    expect(valueOf(html, 'id="order-delivery-terms"')).toBe('فورًا');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing({ failing: ['order'] });
    expect(unreadOf(html)).toBeNull();
    expect(valueOf(html, 'id="order-payment-terms"')).toBe('');
    read.mockResolvedValue(NEWER);
    press(ar('common.retry'));
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    expect(valueOf(editing({ order: NEWER }), 'id="order-payment-terms"')).toBe('آجل ثلاثون يومًا');
  });

  it('gives a line the other save ordered its boxes, and takes none away', async () => {
    const award = orderableAward([PAPER, { ...PENS, orderedQty: 3, orderableQty: 0 }]);
    expect(rowOf(editing({ award }), 'ql-2')).not.toContain('<input');
    read.mockResolvedValue(NEWER);
    update.mockRejectedValueOnce(stale);
    type('order-notes', 'عاجل');
    editing({ award });
    page.submit?.();
    await vi.waitFor(() => expect(alertOf(editing({ award }))).toBe(ar(`${E}.stale`)));
    // The row is the one that stood there: it keeps its key, so nothing on the page is lost.
    expect(rowOf(editing({ award, order: NEWER }), 'ql-2')).toContain('<input');
  });

  it('of this reader’s own, whose answer was lost, takes a value put back since for a change', async () => {
    update.mockRejectedValueOnce(crashed);
    editing();
    type('order-tax', '150');
    editing();
    await pressSave();
    editing();
    type('order-tax', '100');
    editing();
    type('order-notes', 'عاجل');
    editing();
    read.mockResolvedValue({ ...DRAFT, version: 4, tax: 150 });
    update.mockRejectedValueOnce(stale);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    expect(valueOf(editing(), 'id="order-tax"')).toBe('100');
  });

  it('of this reader’s own, two of whose answers were lost, remembers what each sent', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(crashed);
    editing();
    for (const tax of ['150', '160']) {
      type('order-tax', tax);
      editing();
      await pressSave();
      editing();
    }
    type('order-tax', '100');
    editing();
    type('order-notes', 'عاجل');
    editing();
    // The first of them landed.
    read.mockResolvedValue({ ...DRAFT, version: 4, tax: 150 });
    update.mockRejectedValueOnce(stale);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    expect(valueOf(editing(), 'id="order-tax"')).toBe('100');
  });
});

describe('a save, its press and its page', () => {
  type Answer = AdministrationPurchaseOrderDetailDto | undefined;
  /** An answer the case gives when it wants to. */
  const waiting = <T,>() => {
    const at = {} as { resolve: (value: T) => void; reject: (reason: unknown) => void };
    const promise = new Promise<T>((resolve, reject) => Object.assign(at, { resolve, reject }));
    return { promise, ...at };
  };
  /** The page drawn afresh for a reader who is on it, ready to be saved. */
  const opened = (draw: () => unknown): void => {
    page.held = {};
    page.added.current = 0;
    page.here.current = true;
    draw();
  };
  const noted = (): void => {
    editing();
    type('order-notes', 'عاجل');
    editing();
  };
  /** The reader leaves; what the page held then, on which nothing may be put from now on. */
  const leave = (): unknown[] => {
    page.here.current = false;
    return [...(page.held.EditorForm ?? [])];
  };
  const toastOf = (title: 'notDoneTitle' | 'unconfirmedTitle', of: string): string =>
    ar(`${REQUEST}.refusals.${title}`, { act: ar(`${E}.${of}`) });
  /** An order of no number yet is named by its award: the RFQ, and the supplier. */
  const NAMED = `RFQ-2026-000007 — ${isolatedLabel('المورد الأول')}: `;

  it('sends one alone of two presses, however soon the second comes', async () => {
    for (const [draw, out] of [
      [fillIn, create],
      [noted, update],
    ] as const) {
      const saving = waiting<Answer>();
      out.mockReturnValue(saving.promise);
      page.navigate.mockClear();
      opened(draw);
      // Both of the same drawing: the button is not drawn as busy yet.
      page.submit?.();
      page.submit?.();
      await settled();
      page.submit?.();
      saving.resolve(DRAFT);
      await settled();
      // Taken, the page is on its way out, and a press before it is gone would write a second order.
      await pressSave();
      expect(out).toHaveBeenCalledOnce();
      expect(page.navigate).toHaveBeenCalledOnce();
    }
  });

  it('taken after the reader left says so, and takes them nowhere', async () => {
    for (const [draw, out, taken] of [
      [fillIn, create, `${R}.created`],
      [noted, update, `${P}.updated`],
    ] as const) {
      for (const [answer, words] of [
        [DRAFT, [ar(taken)]],
        // Out of their reach by then, they are told: the home is not where they were going either.
        [undefined, [ar(taken), ar(`${P}.outcomes.gone`)]],
      ] as const) {
        const saving = waiting<Answer>();
        out.mockReturnValue(saving.promise);
        success.mockClear();
        opened(draw);
        page.submit?.();
        leave();
        saving.resolve(answer);
        await settled();
        expect(success.mock.calls).toEqual([words]);
      }
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it('refused or unanswered after they left is said by its name with why, and put on no page', async () => {
    /** Too much of the server's first line, and of that line's first request. */
    const refusal = refusedBy([
      { field: 'lines.0.qty', code: 'overOffered', message: '1' },
      { field: 'lines.0.sources.0.qty', code: 'qtyTooLarge', message: '2' },
    ]);
    const ofOffer = (item: string): string =>
      ar(`${R}.refusals.onItem`, {
        item: isolatedLabel(item),
        words: ar(`${P}.lines.takenOffer`, { qty: digits(1) }),
      });
    const ofSource = (item: string, number: string): string =>
      ar(`${R}.refusals.onSource`, {
        item: isolatedLabel(item),
        number: isolatedLabel(number),
        words: ar(`${P}.lines.takenSource`, { qty: digits(2) }),
      });
    const taken = (item: string, number: string): string =>
      `${ofOffer(item)}\n${ofSource(item, number)}`;
    const pensAlone = (): void => {
      // The first line left out, so the server's first is the form's second: it is said by its item.
      creating();
      press(boxOf(1, `${E}.leaveOut`));
      fillIn();
    };
    const lessOfPaper = (): void => {
      // None of the paper's first request, so the server's first is the form's second.
      creating();
      type(qtyOf(1), '0');
      fillIn();
    };
    const paperParts = (): void => {
      // The paper in two parts, for two warehouses, so the server's third is the award's second.
      creating();
      press(boxOf(1, `${E}.split`));
      creating();
      type(qtyOf(1), '4');
      creating();
      type(qtyOf(2), '2');
      fillIn();
    };
    /** Too much of the paper's second part, and of the request the pens under it are of. */
    const ofParts = refusedBy([
      { field: 'lines.1.qty', code: 'overOffered', message: '1' },
      { field: 'lines.2.sources.0.qty', code: 'qtyTooLarge', message: '2' },
    ]);
    const fewer = (): void => {
      editing();
      type(qtyOf(1), '5');
      editing();
    };
    const RETURNED = { ...DRAFT, number: 'PO-2026-000007' };
    /** Returned to its buyer, it has a number, which names it. */
    const returned = (): void => {
      editing({ order: RETURNED });
      type('order-notes', 'عاجل');
      editing({ order: RETURNED });
    };
    const unconfirmed = ar(`${REQUEST}.refusals.unconfirmed`);
    for (const [draw, out, of, error, title, words, named = NAMED] of [
      [pensAlone, create, 'newTitle', refusal, 'notDoneTitle', taken('أقلام', 'PR-2026-000014')],
      [
        paperParts,
        create,
        'newTitle',
        ofParts,
        'notDoneTitle',
        `${ofOffer('ورق تصوير')}\n${ofSource('أقلام', 'PR-2026-000014')}`,
      ],
      [
        lessOfPaper,
        create,
        'newTitle',
        refusal,
        'notDoneTitle',
        taken('ورق تصوير', 'PR-2026-000021'),
      ],
      [fewer, update, 'editTitle', refusal, 'notDoneTitle', taken('ورق تصوير', 'PR-2026-000014')],
      [fillIn, create, 'newTitle', crashed, 'unconfirmedTitle', ar(`${E}.recordUnknown`)],
      [noted, update, 'editTitle', crashed, 'unconfirmedTitle', unconfirmed],
      [returned, update, 'editTitle', crashed, 'unconfirmedTitle', unconfirmed, 'PO-2026-000007: '],
    ] as const) {
      const saving = waiting<Answer>();
      out.mockReturnValue(saving.promise);
      failed.mockClear();
      opened(draw);
      page.submit?.();
      const left = leave();
      saving.reject(error);
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf(title, of), `${named}${words}`);
      expect(page.held.EditorForm).toEqual(left);
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('refused as stale to a reader who left is said once, and the order is not read for them', async () => {
    const moved = [
      toastOf('notDoneTitle', 'editTitle'),
      `${NAMED}${ar(`${REQUEST}.refusals.movedBefore`)}`,
    ] as const;
    const saving = waiting<Answer>();
    update.mockReturnValue(saving.promise);
    opened(noted);
    page.submit?.();
    leave();
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(...moved);
    expect(read).not.toHaveBeenCalled();
    // Left while it was being read again, whether it could be or not: nothing is put on the page.
    for (const answer of ['resolve', 'reject'] as const) {
      const reading = waiting<AdministrationPurchaseOrderDetailDto>();
      update.mockReset().mockRejectedValue(stale);
      read.mockReset().mockReturnValue(reading.promise);
      failed.mockClear();
      opened(noted);
      page.submit?.();
      await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
      const left = leave();
      reading[answer]({ ...DRAFT, version: 5 });
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(...moved);
      expect(page.held.EditorForm).toEqual(left);
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('refused as stale after one no answer came to is not called refused: that one may be what moved it', async () => {
    update.mockRejectedValueOnce(crashed);
    opened(noted);
    await pressSave();
    const saving = waiting<Answer>();
    update.mockReturnValue(saving.promise);
    editing();
    page.submit?.();
    leave();
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle', 'editTitle'),
      `${NAMED}${ar(`${REQUEST}.refusals.unconfirmed`)}`,
    );
  });
});

describe('what needs the page itself', () => {
  it('brings the alert into view on each new refusal, and puts the focus in a row added or left out', () => {
    expect(SOURCE).toMatch(
      /if \(failure !== null\) alertRef\.current\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s+\}, \[failure\]\);/u,
    );
    expect(SOURCE).toMatch(
      /\.find\(\(row\) => row\.getAttribute\('data-order-line'\) === focusRow\.key\)\s+\?\.querySelector\('input'\)\s+\?\.focus\(\);/u,
    );
    // Each stands where the page draws what it names, and the two sentences can hold the focus.
    expect(SOURCE).toContain('ref={alertRef}');
    expect(SOURCE).toContain('ref={linesRef}');
    expect(SOURCE.match(/ref=\{(?:sourcesOverRef|finalRef)\} tabIndex=\{-1\}/gu)).toHaveLength(2);
  });
});
