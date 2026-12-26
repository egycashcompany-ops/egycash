// The award of an RFQ (P3.W2), as whoever awards it fills it in: every offer listed under its line, one that
// cannot be awarded with its reasons and out of reach; what each line opens on, and what it asks when a
// person has to settle it; the words a choice asks for, kept while another is tried and sent only while
// their box is open; what the choices come to against the policy; and what comes back. A refusal is said
// beside the choice it is about while that is still the choice; a moved comparison is waited for, then
// said; one read again keeps the choices and lets go only what can no longer be awarded.
//
// The suite runs in node with no DOM. The dialog's own states are kept in `page.held` from one drawing to
// the next and its effects run when what they watch has changed, as React runs them; the radios, the
// buttons, the boxes and the frame are watched. A case presses what the last drawing drew, and draws the
// dialog again over what that left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as JsxDevRuntime from 'react/jsx-dev-runtime';
import type * as JsxRuntime from 'react/jsx-runtime';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import {
  ErrorCodes,
  type AdministrationAvailableActionDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { ApiError, post } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as rfqsApi from '../api/rfqs-api';
import type * as rfqsQueriesModule from '../api/rfqs-queries';
import { act } from '../purchase-request-fixtures';
import {
  comparisonLine,
  mixedComparison,
  rfqComparison,
  rfqDetail,
  rfqOffer,
} from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { AwardDialog } from './AwardDialog';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { REASON_MAX } from '../lib/purchase-request-form';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const page = vi.hoisted(() => ({
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  /** A state was set since the last drawing. */
  dirty: false,
  /** What each effect last watched, and those whose watch has changed. */
  watched: {} as Record<string, readonly unknown[]>,
  due: [] as (() => unknown)[],
  radios: [] as Record<string, unknown>[],
  buttons: [] as Record<string, unknown>[],
  boxes: [] as Record<string, unknown>[],
  /** The read of the comparison, as its hook answers it. */
  read: {} as Record<string, unknown>,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const callerOf = (hook: string): string =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] ?? '';
  const KEPT = ['AwardDialog', 'useRequiredFields', 'useRefusedPress'];
  const RUN = [...KEPT, 'useClosedWhenActGone'];
  const turn = (caller: string): number => {
    const at = page.asked[caller] ?? 0;
    page.asked[caller] = at + 1;
    return at;
  };
  return {
    ...actual,
    useRef: (initial: unknown) => {
      if (callerOf('useRef') !== 'useRefusedPress') return actual.useRef(initial);
      return ((page.held['useRefusedPress:ref'] ??= [{ current: initial }])[0] ??= null);
    },
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const held = (page.held[caller] ??= []);
      const at = turn(caller);
      if (at === held.length) held.push(initial);
      return [
        held[at],
        (next: unknown) => {
          const value =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(held[at]) : next;
          if (!Object.is(value, held[at])) page.dirty = true;
          held[at] = value;
        },
      ];
    },
    useEffect: (effect: () => unknown, watched: readonly unknown[] = []) => {
      const caller = callerOf('useEffect');
      if (!RUN.includes(caller)) return;
      const key = `${caller}#${String(turn(`${caller}:effects`))}`;
      const before = page.watched[key];
      if (before?.every((one, index) => Object.is(one, watched[index])) === true) return;
      page.watched[key] = watched;
      page.due.push(effect);
    },
  };
});
const watch = vi.hoisted(() => (type: unknown, props: unknown): void => {
  const own = (props ?? {}) as Record<string, unknown>;
  if (type === 'input' && own.type === 'radio') page.radios.push(own);
});
vi.mock('react/jsx-dev-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof JsxDevRuntime>();
  const jsxDEV: typeof actual.jsxDEV = (type, props, ...rest) => {
    watch(type, props);
    return actual.jsxDEV(type, props, ...rest);
  };
  return { ...actual, jsxDEV };
});
vi.mock('react/jsx-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof JsxRuntime>();
  const jsx: typeof actual.jsx = (type, props, key) => {
    watch(type, props);
    return actual.jsx(type, props, key);
  };
  return { ...actual, jsx };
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
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Textarea: (props: Parameters<typeof actual.Textarea>[0]) => {
      page.boxes.push({ ...props });
      return createElement(actual.Textarea, props);
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  awardRfq: vi.fn(),
}));
const askedFor = vi.hoisted(() => vi.fn());
vi.mock('../api/rfqs-queries', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsQueriesModule>()),
  useRfqComparison: (...asked: unknown[]) => {
    askedFor(...asked);
    return page.read;
  },
}));

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'AwardDialog.tsx'),
  'utf8',
);
const R = 'administration.rfqs';
const P = `${R}.dialogs.award`;
const C = `${R}.comparison`;
const EDIT = 'administrationRfq.edit';
const PAPER = '6500000000000000000000d1';
const PENS = '6500000000000000000000d2';
const award = vi.mocked(rfqsApi.awardRfq);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const refetch = vi.fn(() => Promise.resolve());
const onClose = vi.fn();

beforeEach(() => {
  page.held = {};
  page.watched = {};
  vi.clearAllMocks();
  award.mockResolvedValue(rfqDetail({ status: 'awarded' }));
  acts = [act('award', EDIT)];
  awarded = {};
});

/** What the record lists now, and what it says of its award. */
let acts: AdministrationAvailableActionDto[] = [];
let awarded: Partial<AdministrationRfqDetailDto> = {};
/** The record read again after an award: whoever recorded it, it lists the act no more. */
const awardedBy = (awardedByUserId: string): void => {
  acts = [];
  awarded = { status: 'awarded', awardedByUserId };
  reading(rfqComparison({ status: 'awarded', quotationBands: null, validQuotations: null }));
};

const reading = (
  data: AdministrationRfqComparisonDto | undefined,
  { isFetching = false, error = null as unknown } = {},
): void => {
  page.read = { data, error, isFetching, refetch };
};
/** The dialog as it settles over what it holds: drawn, its effects run, and drawn over what they left. */
const drawn = (open = true): string => {
  for (let turn = 0; turn < 10; turn += 1) {
    page.asked = {};
    page.due = [];
    page.dirty = false;
    page.radios = [];
    page.buttons = [];
    page.boxes = [];
    const html = renderScreen({
      element: (
        <AwardDialog
          open={open}
          onClose={onClose}
          rfq={rfqDetail({ availableActions: acts, ...awarded })}
        />
      ),
      route: '/',
      path: '/',
      keys: [EDIT],
    });
    for (const effect of page.due) effect();
    if (!page.dirty) return html;
  }
  throw new Error('the dialog never settles');
};
/** Opened over a comparison whose read answers it. */
const opened = (comparison: AdministrationRfqComparisonDto = mixedComparison()): string => {
  reading(undefined, { isFetching: true });
  drawn();
  reading(comparison);
  return drawn();
};

const choose = (lineId: string, quotationId: string | null): string => {
  const radio = page.radios.find(
    (one) => one.name === `award-${lineId}` && one.value === (quotationId ?? ''),
  );
  if (radio === undefined || radio.disabled === true) throw new Error('that cannot be chosen');
  (radio.onChange as () => void)();
  return drawn();
};
const chosenOn = (lineId: string): unknown =>
  page.radios.find((one) => one.name === `award-${lineId}` && one.checked === true)?.value;
const boxOf = (label: string): Record<string, unknown> | undefined =>
  page.boxes.find((box) => String(box['aria-label'] ?? '') === label);
const JUSTIFY = (item: string): string => `${ar(`${C}.justification`)} — ${item}`;
/** The one box with no name of its own: the reason under the minimum. */
const shortfallBox = (): Record<string, unknown> | undefined =>
  page.boxes.find((box) => box['aria-label'] === undefined);
const typeIn = (box: Record<string, unknown> | undefined, value: string): string => {
  if (box === undefined) throw new Error('the box is not open');
  (box.onChange as (event: unknown) => void)({ target: { value } });
  return drawn();
};
const frame = (): Parameters<typeof AdministrationDialogFrame>[0] => {
  const last = vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0];
  if (last === undefined) throw new Error('no dialog');
  return last;
};
/** The confirm pressed as the frame presses it: guarded, then sent. */
const confirm = async (): Promise<string> => {
  const { required, onSave, busy, saveDisabled } = frame();
  if (busy || saveDisabled === true) throw new Error('the confirm is held');
  let sent: unknown;
  required.guard(() => (sent = onSave()))();
  await sent;
  return drawn();
};
const held = (): boolean => frame().busy || frame().saveDisabled === true;
const lineOf = (html: string, lineId: string): string =>
  html.split(`data-award-line="${lineId}"`)[1]?.split('</li>')[0] ?? '';
const offerOf = (html: string, lineId: string, quotationId: string): string =>
  lineOf(html, lineId).split(`data-award-offer="${quotationId}"`)[1]?.split('</label>')[0] ?? '';
const alertOf = (html: string): string | null => {
  const said = /data-administration-refusal=""[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1];
  return said === undefined ? null : text(said);
};
const sums = (html: string): string[][] =>
  [
    ...(html.split('data-award-sum=""')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const blocked = (...details: [field: string, code: string][]): ApiError =>
  new ApiError(
    ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
    'server english',
    422,
    details.map(([field, code]) => ({ field, code, message: 'server english' })),
  );
/** A write that left and was never answered, as the client marks one. */
const lostAnswer = async (): Promise<Error> => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  try {
    await post('/administration/rfqs/rfq-1/award', {});
  } catch (error) {
    return error as Error;
  } finally {
    vi.unstubAllGlobals();
  }
  throw new Error('it was answered');
};
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
/** The server's own error, which may answer an award it had already stored. */
const broken = new ApiError(ErrorCodes.INTERNAL, 'server english', 500);
const money = (amount: number): string => formatMoney(amount, 'EGP', 'ar');
const mark = (name: string): string => ar(`${C}.marks.${name}`);

describe('the read it stands on', () => {
  it('is made at each opening, and nothing is chosen or sent before it answers', () => {
    reading(rfqComparison());
    drawn(false);
    expect(askedFor).toHaveBeenLastCalledWith('rfq-1', false, { staleTime: 0 });
    // What the record had read already is not what it goes by.
    reading(rfqComparison(), { isFetching: true });
    const waiting = drawn();
    expect(askedFor).toHaveBeenLastCalledWith('rfq-1', true, { staleTime: 0 });
    expect(waiting).toContain(ar('common.loading'));
    expect(waiting).not.toContain('data-award-line');
    expect(held()).toBe(true);
    // The band moved meanwhile, which raises no version: the read's own answer is what is drawn.
    reading(rfqComparison({ quotationBands: [{ upTo: null, minimumQuotations: 2 }] }));
    expect(sums(drawn())).toContainEqual([ar(`${C}.required`), '2']);
    expect(chosenOn(PAPER)).toBe('q-1');
    expect(held()).toBe(false);
    // Closed and opened again, it waits again.
    drawn(false);
    reading(rfqComparison(), { isFetching: true });
    expect(drawn()).toContain(ar('common.loading'));
  });

  it('says a read that failed with its retry, over what the record held too, and stays held', () => {
    reading(rfqComparison(), { isFetching: true });
    drawn();
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);
    reading(rfqComparison(), { error: forbidden });
    const html = drawn();
    expect(html).not.toContain('data-award-line');
    expect(html).toContain(errorMessage(forbidden, 'ar'));
    expect(html).toContain(ar('common.retry'));
    expect(held()).toBe(true);
    expect(SOURCE).toContain('<ErrorState error={unread} onRetry={() => void refetch()} />');
    reading(rfqComparison(), { error: new Error('offline'), isFetching: true });
    expect(drawn()).toContain(ar('common.loading'));
    reading(rfqComparison());
    expect(drawn()).toContain(`data-award-line="${PAPER}"`);
  });
});

describe('a line and its offers', () => {
  it('says first that an award is final', () => {
    const html = opened();
    expect(html).toContain(ar(`${P}.title`));
    expect(html.indexOf(ar(`${P}.body`))).toBeLessThan(html.indexOf('data-award-line'));
    expect(frame().saveLabel).toBe(ar(`${P}.confirm`));
    expect(frame().saveVariant).toBeUndefined();
    frame().onClose();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('names the item, what was asked for and its note, and offers every quotation in its order', () => {
    const html = opened();
    const paper = lineOf(html, PAPER);
    expect(paper).toContain('ورق تصوير');
    expect(paper).toContain(ar(`${P}.asked`, { qty: '10', unit: 'رزمة' }));
    expect(paper).toContain('<span dir="auto">مقاس A4</span>');
    expect(paper).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    expect([...paper.matchAll(/data-award-offer="([^"]*)"/gu)].map((m) => m[1])).toEqual([
      'q-1',
      'q-2',
      'q-4',
      '',
    ]);
    expect(paper).toContain(`role="radiogroup" aria-label="ورق تصوير"`);
    const offer = text(offerOf(html, PAPER, 'q-2'));
    for (const said of ['المورد الثاني', 'SUP-00002', money(120), money(1200), 'قبل الضريبة']) {
      expect(offer).toContain(said);
    }
    // No days is said as none.
    expect(offer).toContain(`${ar(`${C}.columns.leadTime`)}: 0`);
    expect(offerOf(html, PENS, 'q-1')).not.toContain(ar(`${C}.columns.leadTime`));
    // A name keeps its own direction, and a code reads left to right.
    expect(offerOf(html, PAPER, 'q-2')).toMatch(/<span dir="auto"[^>]*>المورد الثاني<\/span>/u);
    expect(offerOf(html, PAPER, 'q-2')).toMatch(/<span dir="ltr"[^>]*>SUP-00002<\/span>/u);
  });

  it('says a line whose requests have nothing left to buy, which may be awarded still (P4.W1)', () => {
    const words = ar(`${P}.nothingToBuy`);
    const of = (sourceableQty: number | null): string => {
      page.held = {};
      page.watched = {};
      return opened(rfqComparison({ lines: [comparisonLine({ sourceableQty })] }));
    };
    const line = lineOf(of(0), PAPER);
    expect(line).toContain(words);
    // Said, never enforced: its offers stay open, the one lowest is chosen still, and it may be sent.
    expect(chosenOn(PAPER)).toBe('q-1');
    expect(line).not.toContain('disabled=""');
    expect(held()).toBe(false);
    // Something left to buy, and an RFQ that ended, say nothing.
    for (const left of [3, null])
      expect(lineOf(of(left), PAPER), String(left)).not.toContain(words);
  });

  it('says each quotation’s adjustment in words and its notes, and none where it has none', () => {
    const html = opened();
    expect(offerOf(html, PAPER, 'q-1')).toContain(ar(`${C}.discount`, { amount: money(50) }));
    expect(offerOf(html, PAPER, 'q-1')).toContain('<span dir="auto">خصم على إجمالي العرض</span>');
    expect(offerOf(html, PAPER, 'q-2')).toContain(ar(`${C}.addition`, { amount: money(30) }));
    expect(offerOf(html, PENS, 'q-3')).not.toContain('خصم');
    // Either may stand without the other, and nothing holds an empty line's place.
    const [first, second] = rfqComparison().quotations;
    page.held = {};
    page.watched = {};
    const each = opened(
      rfqComparison({
        quotations: [
          { ...first!, adjustment: -50 },
          { ...second!, notes: 'التسليم بالمخزن' },
        ],
      }),
    );
    expect(offerOf(each, PAPER, 'q-1')).toContain(ar(`${C}.discount`, { amount: money(50) }));
    expect(offerOf(each, PAPER, 'q-2')).toContain('<span dir="auto">التسليم بالمخزن</span>');
    page.held = {};
    page.watched = {};
    for (const drawing of [html, each, opened(rfqComparison())]) {
      expect(drawing).not.toMatch(/<(?:span|p)[^>]*><\/(?:span|p)>/u);
    }
  });

  it('lists an offer that cannot be awarded with every reason, and out of reach', () => {
    const both = rfqComparison();
    const [first, second] = both.quotations;
    const html = opened({
      ...both,
      lines: [
        comparisonLine({
          offers: [
            rfqOffer({
              lowest: true,
              expired: true,
              fileBlocked: true,
              fileUnavailable: true,
              supplierInactive: true,
            }),
            rfqOffer({ quotationId: 'q-2', quotationLineId: 'ql-2', unitPrice: 130 }),
          ],
        }),
      ],
      quotations: [{ ...first!, valid: false }, second!],
      validQuotations: 1,
    });
    for (const reason of ['expired', 'fileBlocked', 'fileUnavailable', 'supplierInactive']) {
      expect(offerOf(html, PAPER, 'q-1'), reason).toContain(mark(reason));
    }
    const radios = page.radios.map((one) => [one.value, one.disabled]);
    expect(radios).toEqual([
      ['q-1', true],
      ['q-2', false],
      ['', false],
    ]);
    const faded = [...html.matchAll(/<label class="([^"]*)" data-award-offer="([^"]*)"/gu)];
    expect(faded.map((m) => [m[2], m[1]?.includes('opacity-60')])).toEqual([
      ['q-1', true],
      ['q-2', false],
      ['', false],
    ]);
    // One valid offer alone is said, and asks nothing of itself (P3Q-7).
    expect(html).toContain(ar(`${P}.oneValid`));
    expect(opened()).toContain(ar(`${P}.oneValid`));
    page.held = {};
    page.watched = {};
    expect(opened(rfqComparison())).not.toContain(ar(`${P}.oneValid`));
  });
});

describe('what a line opens on', () => {
  it('its one lowest valid offer; else it says why none is chosen', () => {
    const html = opened();
    expect(chosenOn(PAPER)).toBeUndefined();
    expect(lineOf(html, PAPER)).toContain(ar(`${P}.tie`));
    expect(chosenOn(PENS)).toBeUndefined();
    expect(lineOf(html, PENS)).toContain(ar(`${P}.lowestUnusable`));
    const stapler = lineOf(html, '6500000000000000000000d3');
    expect(stapler).toContain(ar(`${P}.noValid`));
    // What waits for an answer stands out from what is only said.
    const tone = (line: string, key: string): string | undefined =>
      new RegExp(`<p[^>]*class="([^"]*)"[^>]*>${ar(`${P}.${key}`)}`, 'u').exec(
        lineOf(html, line),
      )?.[1];
    for (const [line, key] of [
      [PAPER, 'tie'],
      [PENS, 'lowestUnusable'],
    ] as const) {
      expect(tone(line, key), key).toContain('text-amber-600');
    }
    expect(tone('6500000000000000000000d3', 'noValid')).toContain('text-slate-500');
    expect(stapler).not.toContain('type="radio"');
    for (const line of [PAPER, PENS]) expect(lineOf(html, line)).not.toContain(ar(`${P}.noValid`));
    page.held = {};
    page.watched = {};
    opened(rfqComparison());
    expect(chosenOn(PAPER)).toBe('q-1');
  });

  it('asks a line nobody settled: an answer is an offer, or no award', async () => {
    opened();
    choose(PENS, 'q-1');
    typeIn(boxOf(JUSTIFY('أقلام جاف')), 'العرض الصالح الوحيد');
    const html = await confirm();
    expect(award).not.toHaveBeenCalled();
    expect(frame().required.missing.map(({ label }) => label)).toEqual(['ورق تصوير']);
    expect(lineOf(html, PAPER)).toContain('data-field-missing="true"');
    expect(lineOf(html, PAPER)).toContain('border-red-400');
    expect(lineOf(html, PENS)).not.toContain('border-red-400');
    // The card chosen is told from the others by more than its dot.
    expect(lineOf(html, PENS).match(/border-brand-500/gu)).toHaveLength(1);
    expect(lineOf(html, PENS)).not.toContain('data-field-missing="true"');
    const settled = choose(PAPER, null);
    expect(settled).not.toContain('data-field-missing="true"');
    expect(settled).not.toContain(ar(`${P}.tie`));
    await confirm();
    expect(award.mock.lastCall?.[1].selections).toHaveLength(1);
  });

  it('holds the confirm while no line is awarded, and says what to do', () => {
    opened(rfqComparison());
    expect(held()).toBe(false);
    const html = choose(PAPER, null);
    expect(html).toMatch(new RegExp(`role="status"[^>]*>${ar(`${P}.nothing`)}`, 'u'));
    expect(sums(html)).toEqual([
      [ar(`${C}.awardedTotal`), '—'],
      [ar(`${C}.valid`), '2'],
    ]);
    expect(held()).toBe(true);
    expect(choose(PAPER, 'q-1')).not.toContain(ar(`${P}.nothing`));
  });
});

describe('the words a choice asks for', () => {
  it('a justification for any offer but the lowest, kept while another is tried', async () => {
    opened(rfqComparison());
    expect(boxOf(JUSTIFY('ورق تصوير'))).toBeUndefined();
    choose(PAPER, 'q-2');
    await confirm();
    expect(award).not.toHaveBeenCalled();
    expect(frame().required.missing.map(({ key }) => key)).toContain(`justification:${PAPER}`);
    // Its box says so too, under its name, and takes what any reason of the module may be.
    const asked = lineOf(drawn(), PAPER);
    expect(asked).toContain('data-field-missing="true"');
    expect(text(asked)).toContain(`${ar(`${C}.justification`)} *`);
    expect(boxOf(JUSTIFY('ورق تصوير'))).toMatchObject({ dir: 'auto', maxLength: REASON_MAX });
    expect(lineOf(typeIn(boxOf(JUSTIFY('ورق تصوير')), ' أسرع توريدًا '), PAPER)).not.toContain(
      'data-field-missing="true"',
    );
    choose(PAPER, 'q-1');
    expect(boxOf(JUSTIFY('ورق تصوير'))).toBeUndefined();
    choose(PAPER, 'q-2');
    expect(boxOf(JUSTIFY('ورق تصوير'))?.value).toBe(' أسرع توريدًا ');
    // The lowest needs none, and none is sent with it.
    choose(PAPER, 'q-1');
    await confirm();
    expect(award).toHaveBeenCalledWith('rfq-1', {
      version: 6,
      selections: [{ lineId: PAPER, quotationId: 'q-1' }],
    });
  });

  it('none for a part of the quantity that is the lowest', () => {
    opened(
      rfqComparison({
        lines: [comparisonLine({ offers: [rfqOffer({ lowest: true, partial: true })] })],
      }),
    );
    expect(chosenOn(PAPER)).toBe('q-1');
    expect(boxOf(JUSTIFY('ورق تصوير'))).toBeUndefined();
  });

  it('a reason while the total asks for more valid quotations than there are, and only then', async () => {
    opened();
    choose(PAPER, 'q-2');
    // 1,200 is the first band's own limit, which asks for one.
    let html = choose(PENS, null);
    expect(sums(html)).toEqual([
      [ar(`${C}.awardedTotal`), money(1200)],
      [ar(`${P}.band`), ar(`${C}.bandUpTo`, { amount: money(1200) })],
      [ar(`${C}.required`), '1'],
      [ar(`${C}.valid`), '2'],
    ]);
    expect(html).toContain(ar(`${C}.valueNote`));
    // What the choices come to is heard as they are made.
    expect(html).toMatch(/<dl aria-live="polite"[^>]*data-award-sum=""/u);
    expect(shortfallBox()).toBeUndefined();
    html = choose(PENS, 'q-1');
    expect(sums(html)[0]).toEqual([ar(`${C}.awardedTotal`), money(1350)]);
    expect(sums(html)[1]).toEqual([ar(`${P}.band`), ar(`${C}.bandHigher`)]);
    typeIn(boxOf(JUSTIFY('أقلام جاف')), 'العرض الصالح الوحيد');
    const asked = (await confirm()).split('data-award-sum')[1] ?? '';
    expect(award).not.toHaveBeenCalled();
    expect(asked).toContain('data-field-missing="true"');
    expect(text(asked)).toContain(`${ar(`${C}.shortfallReason`)} *`);
    expect(shortfallBox()).toMatchObject({ dir: 'auto', maxLength: REASON_MAX });
    typeIn(shortfallBox(), 'لا يوجد مورد ثالث');
    choose(PENS, null);
    expect(shortfallBox()).toBeUndefined();
    // Not asked for, it is not sent, though it is kept.
    await confirm();
    expect(award.mock.lastCall?.[1]).toEqual({
      version: 6,
      selections: [{ lineId: PAPER, quotationId: 'q-2' }],
    });
    choose(PENS, 'q-1');
    expect(shortfallBox()?.value).toBe('لا يوجد مورد ثالث');
    await confirm();
    expect(award).toHaveBeenLastCalledWith('rfq-1', {
      version: 6,
      selections: [
        { lineId: PAPER, quotationId: 'q-2' },
        { lineId: PENS, quotationId: 'q-1', justification: 'العرض الصالح الوحيد' },
      ],
      shortfallReason: 'لا يوجد مورد ثالث',
    });
  });
});

describe('the confirm', () => {
  // No press here is still out when the dialog is drawn, and no drawing stands between a comparison read
  // again and the choices carried to it: both are held by the source.
  it('waits for the press before it, for the re-read after a moved version, and for the choices to follow', () => {
    expect(SOURCE).toContain(
      'busy={award.isPending || waits || (ready && !ended && base !== comparison)}',
    );
  });
});

describe('an award that lands', () => {
  it('says so and closes, and says on a 204 that the RFQ is out of reach', async () => {
    opened(rfqComparison({ version: 9 }));
    await confirm();
    // The version is the comparison's, whatever the record's is.
    expect(award.mock.lastCall?.[1].version).toBe(9);
    expect(success).toHaveBeenCalledWith(ar(`${R}.outcomes.awarded`));
    expect(onClose).toHaveBeenCalledTimes(1);
    award.mockResolvedValue(undefined);
    await confirm();
    expect(success).toHaveBeenLastCalledWith(ar(`${R}.outcomes.awarded`), ar(`${R}.outcomes.gone`));
  });
});

/** A line whose every offer now comes a day sooner. */
const sooner = (line: AdministrationRfqComparisonLineDto): AdministrationRfqComparisonLineDto => ({
  ...line,
  offers: line.offers.map((offer) => ({ ...offer, leadTimeDays: 1 })),
});

describe('a refused award', () => {
  /** Paper to the second supplier and pens to the first, so that pens is the second one sent. */
  const pressed = async (error: Error): Promise<string> => {
    opened();
    choose(PAPER, 'q-2');
    choose(PENS, 'q-1');
    typeIn(boxOf(JUSTIFY('أقلام جاف')), 'العرض الصالح الوحيد');
    typeIn(shortfallBox(), 'لا يوجد مورد ثالث');
    award.mockRejectedValue(error);
    return confirm();
  };
  const said = (key: string): string => ar(`${R}.refusals.award.${key}`);

  it('is said beside the line and the offer it names, each of them, and stays open', async () => {
    const html = await pressed(
      blocked(
        ['selections.1.lineId', 'notSourceable'],
        ['selections.1.quotationId', 'expired'],
        ['selections.1.quotationId', 'fileBlocked'],
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
    for (const key of ['notSourceable', 'expired', 'fileBlocked']) {
      expect(lineOf(html, PENS), key).toContain(said(key));
      expect(lineOf(html, PAPER), key).not.toContain(said(key));
    }
    // The offer's words stand under the card chosen, and the alert says the code's own sentence.
    expect(lineOf(html, PENS).indexOf(said('expired'))).toBeGreaterThan(
      lineOf(html, PENS).indexOf('data-award-offer="q-1"'),
    );
    expect(lineOf(html, PENS).indexOf(said('expired'))).toBeLessThan(
      lineOf(html, PENS).indexOf('data-award-offer="q-3"'),
    );
    expect(alertOf(html)).toBe(
      errorMessage(blocked(['selections.1.quotationId', 'expired']), 'ar'),
    );
    // Under the one offer it is about, and the others of its line say nothing.
    expect(html.split(said('expired'))).toHaveLength(2);
    // An offer that is its line's lowest has no box, and its refusal is said beside it all the same.
    page.held = {};
    page.watched = {};
    const lowest = await pressed(blocked(['selections.0.quotationId', 'fileBlocked']));
    expect(lineOf(lowest, PAPER)).toContain(said('fileBlocked'));
    expect(alertOf(lowest)).toBe(
      errorMessage(blocked(['selections.0.quotationId', 'fileBlocked']), 'ar'),
    );
  });

  it('that names no line is said by the alert, and so is one of a line that was not sent', async () => {
    const html = await pressed(blocked(['selections', 'empty']));
    expect(alertOf(html)).toBe(ar(`${P}.nothing`));
    page.held = {};
    page.watched = {};
    const beyond = await pressed(blocked(['selections.7.quotationId', 'expired']));
    expect(alertOf(beyond)).toBe(said('expired'));
    expect(beyond.split(said('expired'))).toHaveLength(2);
  });

  it('is said no more once its choice is another, and never on another line', async () => {
    await pressed(
      blocked(['selections.1.lineId', 'notSourceable'], ['selections.0.quotationId', 'expired']),
    );
    let html = choose(PAPER, 'q-1');
    expect(html).not.toContain(said('expired'));
    expect(lineOf(html, PENS)).toContain(said('notSourceable'));
    expect(alertOf(html)).not.toBeNull();
    // The line left out is what the server asked for: nothing is refused any more.
    html = choose(PENS, null);
    expect(html).not.toContain(said('notSourceable'));
    expect(alertOf(html)).toBeNull();
    // The offer named is not chosen on the other line by being the one it once was.
    expect(choose(PAPER, null)).not.toContain(said('expired'));
  });

  it('for a justification it did not have says so at its box, or by the item where none is open', async () => {
    const html = await pressed(
      blocked(
        ['selections.0.justification', 'required'],
        ['selections.1.justification', 'required'],
      ),
    );
    // Paper went to a lowest offer, so it has no box here; the box of pens was filled since.
    const ofPaper = ar(`${R}.refusals.onItem`, {
      item: isolatedLabel('ورق تصوير'),
      words: said('justification'),
    });
    expect(alertOf(html)).toBe(ofPaper);
    // By the comparison it was made on, whatever the one read since calls the line.
    const itemName = { ar: 'صنف آخر', en: 'Another item' };
    const lines = mixedComparison().lines.map((line) => ({ ...line, itemName }));
    reading(mixedComparison({ version: 7, lines }));
    expect(alertOf(drawn())).toBe(ofPaper);
    reading(mixedComparison());
    drawn();
    expect(lineOf(typeIn(boxOf(JUSTIFY('أقلام جاف')), ' '), PENS)).toContain(said('justification'));
    // Paper goes without an award: what was said of it has been answered, box or none.
    const answered = choose(PAPER, null);
    expect(alertOf(answered)).toBe(
      errorMessage(blocked(['selections.1.justification', 'required']), 'ar'),
    );
  });

  it('is said no more while the next press is out, nor what moved on a line before it', async () => {
    await pressed(blocked(['selections.1.lineId', 'notSourceable']));
    reading(mixedComparison({ version: 7, lines: mixedComparison().lines.map(sooner) }));
    const moved = drawn();
    expect(lineOf(moved, PENS)).toContain(said('notSourceable'));
    expect(lineOf(moved, PENS)).toContain(ar(`${P}.lineChanged`));
    let answer: (error: Error) => void = () => undefined;
    award.mockReturnValue(new Promise((_, reject) => (answer = reject)));
    const pressing = confirm();
    const out = drawn();
    expect(alertOf(out)).toBeNull();
    expect(out).not.toContain(said('notSourceable'));
    answer(blocked(['selections.1.lineId', 'notSourceable']));
    const back = await pressing;
    expect(lineOf(back, PENS)).toContain(said('notSourceable'));
    expect(back).not.toContain(ar(`${P}.lineChanged`));
  });

  it('for a reason the figures here did not ask opens its box, and says so until it is written', async () => {
    opened(rfqComparison());
    expect(shortfallBox()).toBeUndefined();
    award.mockRejectedValue(blocked(['shortfallReason', 'required']));
    const html = await confirm();
    expect(shortfallBox()).toBeDefined();
    // Once, at its box: the alert over it says the code's own sentence.
    expect(html.split(said('shortfall'))).toHaveLength(2);
    expect(alertOf(html)).toBe(errorMessage(blocked(['shortfallReason', 'required']), 'ar'));
    const written = typeIn(shortfallBox(), 'لا يوجد مورد ثالث');
    expect(written).not.toContain(said('shortfall'));
    expect(alertOf(written)).toBeNull();
    await confirm();
    expect(award.mock.lastCall?.[1].shortfallReason).toBe('لا يوجد مورد ثالث');
  });

  it('for anything else asks for no such reason of the choices that were sent', async () => {
    const quotationBands = [{ upTo: null, minimumQuotations: 1 }];
    opened(rfqComparison({ quotationBands }));
    award.mockRejectedValueOnce(blocked(['selections.0.quotationId', 'supplierInactive']));
    expect(await confirm()).toContain(said('supplierInactive'));
    expect(shortfallBox()).toBeUndefined();
  });

  it('for that reason asks for it of the choices that were sent, and of no others', async () => {
    const two = rfqComparison({
      quotationBands: [{ upTo: null, minimumQuotations: 1 }],
      lines: [
        comparisonLine({ offers: [rfqOffer({ lowest: true })] }),
        comparisonLine({ lineId: PENS, offers: [rfqOffer({ lowest: true })] }),
      ],
    });
    opened(two);
    award.mockRejectedValueOnce(blocked(['shortfallReason', 'required']));
    await confirm();
    expect(shortfallBox()).toBeDefined();
    // One line less asks for no reason that the figures here do not ask for, and none is sent.
    expect(alertOf(choose(PENS, null))).toBeNull();
    expect(shortfallBox()).toBeUndefined();
    await confirm();
    expect(award).toHaveBeenCalledTimes(2);
    expect(award.mock.lastCall?.[1]).toEqual({
      version: two.version,
      selections: [{ lineId: PAPER, quotationId: 'q-1' }],
    });
  });

  it('for that reason asks for it no more once the figures read again do not', async () => {
    opened(rfqComparison());
    award.mockRejectedValueOnce(blocked(['shortfallReason', 'required']));
    await confirm();
    // The policy asks for fewer now, and its bands raise no version.
    const bands = [{ upTo: null, minimumQuotations: 1 }];
    reading(rfqComparison({ quotationBands: bands }));
    const html = drawn();
    expect(shortfallBox()).toBeUndefined();
    // The press was refused all the same, and nothing here would say so.
    expect(alertOf(html)).toBe(ar(`${P}.notRecorded`));
    await confirm();
    expect(award).toHaveBeenCalledTimes(2);
    expect(award.mock.lastCall?.[1]).not.toHaveProperty('shortfallReason');
  });

  it('that names an offer the comparison read again lets go says that nothing was recorded, until another is chosen', async () => {
    await pressed(blocked(['selections.0.quotationId', 'supplierInactive']));
    const now = mixedComparison();
    reading({
      ...now,
      quotations: now.quotations.map((one) =>
        one.quotationId === 'q-2' ? { ...one, valid: false } : one,
      ),
    });
    const html = drawn();
    expect(chosenOn(PAPER)).toBeUndefined();
    expect(lineOf(html, PAPER)).toContain(ar(`${P}.pickLost`));
    expect(html).not.toContain(said('supplierInactive'));
    expect(alertOf(html)).toBe(ar(`${P}.notRecorded`));
    // Another line's answer is none to it.
    expect(alertOf(choose(PENS, null))).toBe(ar(`${P}.notRecorded`));
    expect(alertOf(choose(PAPER, 'q-1'))).toBeNull();
  });

  it('with no detail of its own says the code’s sentence, a lost answer that it may have landed', async () => {
    const { noDetail, lost } = {
      noDetail: new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403),
      lost: await lostAnswer(),
    };
    expect(alertOf(await pressed(noDetail))).toBe(errorMessage(noDetail, 'ar'));
    page.held = {};
    page.watched = {};
    const html = await pressed(lost);
    expect(alertOf(html)).toBe(errorMessage(lost, 'ar'));
    expect(onClose).not.toHaveBeenCalled();
    // Cancelled meanwhile, it was no award: the act is gone, as it is after any refusal.
    acts = [];
    awarded = { status: 'cancelled' };
    drawn();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledWith(
      ar('administration.purchaseRequests.refusals.movedTitle'),
      ar(`${R}.refusals.moved`),
    );
  });

  // An award nobody confirmed is no act that was refused: the reader is told whose award stands.
  it.each([
    { by: 'its own author', who: 'u-1', press: 'lost', says: 'landed' },
    { by: 'somebody else', who: 'u-lead', press: 'lost', says: 'overtaken' },
    { by: 'somebody else', who: 'u-lead', press: 'broken', says: 'overtaken' },
    { by: 'its own author, pressed twice', who: 'u-1', press: 'refused', says: 'landed' },
    { by: 'somebody who was first', who: 'u-lead', press: 'refused', says: null },
  ] as const)('over an RFQ awarded by $by ($press) says so and closes', async (one) => {
    const failures = { lost: await lostAnswer(), broken, refused: stale };
    await pressed(failures[one.press]);
    awardedBy(one.who);
    drawn();
    expect(onClose).toHaveBeenCalledTimes(1);
    if (one.says === null) {
      expect(told).not.toHaveBeenCalled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        ar('administration.purchaseRequests.refusals.movedTitle'),
        ar(`${R}.refusals.moved`),
      );
      return;
    }
    expect(failed).not.toHaveBeenCalled();
    expect(told).toHaveBeenCalledExactlyOnceWith(
      ar(`${R}.outcomes.awarded`),
      ar(`${P}.${one.says}`),
    );
  });

  it('says nothing of an award when nothing was pressed here, its own author’s included', async () => {
    opened();
    awardedBy('u-1');
    drawn();
    expect(told).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('that comes after the dialog was closed is told, by the RFQ’s number and each line’s item', async () => {
    const { number } = rfqDetail();
    const toldOf = async (error: Error): Promise<unknown> => {
      vi.clearAllMocks();
      opened();
      choose(PAPER, 'q-2');
      let refuse: (why: Error) => void = () => undefined;
      award.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
      const pressing = frame().onSave();
      drawn(false);
      refuse(error);
      await pressing;
      // Not held for the next opening.
      expect(alertOf(opened())).toBeNull();
      drawn(false);
      expect(failed).toHaveBeenCalledOnce();
      return failed.mock.lastCall;
    };
    const LATE = 'administration.purchaseRequests.refusals';
    const act = ar(`${P}.title`);
    // Beside no choice now, so the sentence says which.
    expect(await toldOf(blocked(['selections.0.quotationId', 'expired']))).toEqual([
      ar(`${LATE}.notDoneTitle`, { act }),
      `${number ?? ''}: ${ar(`${R}.refusals.onItem`, {
        item: isolatedLabel('ورق تصوير'),
        words: said('expired'),
      })}`,
    ]);
    expect(await toldOf(await lostAnswer())).toEqual([
      ar(`${LATE}.unconfirmedTitle`, { act }),
      `${number ?? ''}: ${ar(`${LATE}.unconfirmed`)}`,
    ]);
  });

  it('that comes after the dialog was closed leaves the choices after a moved version, and none to one open again', async () => {
    const LATE = 'administration.purchaseRequests.refusals';
    const late = async (error: Error, reopened: boolean): Promise<string> => {
      vi.clearAllMocks();
      page.held = {};
      page.watched = {};
      const asks = { quotationBands: [{ upTo: null, minimumQuotations: 3 }] };
      opened(rfqComparison(asks));
      choose(PAPER, 'q-2');
      typeIn(boxOf(JUSTIFY('ورق تصوير')), 'أسرع توريدًا');
      typeIn(shortfallBox(), 'لا يوجد مورد ثالث');
      let refuse: (why: Error) => void = () => undefined;
      award.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
      const pressing = frame().onSave();
      drawn(false);
      if (reopened) opened(rfqComparison({ ...asks, version: 7 }));
      refuse(error);
      await pressing;
      return reopened ? drawn() : opened(rfqComparison({ ...asks, version: 7 }));
    };
    const entered = (): unknown[] => [
      chosenOn(PAPER),
      boxOf(JUSTIFY('ورق تصوير'))?.value,
      shortfallBox()?.value,
    ];
    await late(stale, false);
    expect(entered()).toEqual(['q-2', 'أسرع توريدًا', 'لا يوجد مورد ثالث']);
    const anew = ['q-1', undefined, ''];
    await late(blocked(['selections.0.quotationId', 'expired']), false);
    expect(entered()).toEqual(anew);
    // Nothing was pressed in the one now open: it holds no refusal, and says of no choice that it was kept.
    for (const error of [stale, blocked(['selections.0.quotationId', 'expired'])]) {
      const html = await late(error, true);
      expect(alertOf(html)).toBeNull();
      expect(html).not.toContain(said('expired'));
      expect(entered()).toEqual(anew);
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        ar(`${LATE}.notDoneTitle`, { act: ar(`${P}.title`) }),
        expect.any(String),
      );
    }
  });

  it('closed before the RFQ was read again says nothing of an award it no longer shows', async () => {
    await pressed(await lostAnswer());
    awardedBy('u-1');
    drawn(false);
    expect(told).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('for a moved comparison says nothing and waits, then says that it is read again', async () => {
    await pressed(stale);
    reading(mixedComparison(), { isFetching: true });
    let html = drawn();
    expect(alertOf(html)).toBeNull();
    expect(held()).toBe(true);
    reading(mixedComparison({ version: 7 }));
    html = drawn();
    expect(alertOf(html)).toBe(ar(`${P}.stale`));
    expect(held()).toBe(false);
    // The choices and the words are where they were, and the next press carries the new version.
    expect([chosenOn(PAPER), chosenOn(PENS)]).toEqual(['q-2', 'q-1']);
    expect(boxOf(JUSTIFY('أقلام جاف'))?.value).toBe('العرض الصالح الوحيد');
    await confirm();
    expect(award.mock.lastCall?.[1].version).toBe(7);
  });

  it('says a comparison that could not be read again as such, and reads it again from there', async () => {
    await pressed(stale);
    reading(mixedComparison(), { error: new Error('offline') });
    const html = drawn();
    expect(alertOf(html)).toContain(ar(`${P}.staleUnread`));
    const retry = page.buttons.find((button) => button.children === ar('common.retry'));
    (retry?.onClick as () => void)();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(alertOf(html)).not.toContain(ar(`${P}.stale`));
    // What another refusal says does not hang on that read, so it offers no retry of it.
    page.held = {};
    page.watched = {};
    await pressed(blocked(['selections.1.lineId', 'notSourceable']));
    reading(page.read.data as AdministrationRfqComparisonDto, { error: new Error('offline') });
    expect(drawn()).toContain(said('notSourceable'));
    expect(page.buttons.map(({ children }) => children)).not.toContain(ar('common.retry'));
  });

  it('keeps the choices for a dialog opened again after a moved version, and starts anew after another', async () => {
    await pressed(stale);
    drawn(false);
    opened(mixedComparison({ version: 7 }));
    expect([chosenOn(PAPER), chosenOn(PENS)]).toEqual(['q-2', 'q-1']);
    expect(shortfallBox()?.value).toBe('لا يوجد مورد ثالث');
    expect(alertOf(drawn())).toBeNull();
    award.mockRejectedValue(blocked(['selections.0.quotationId', 'expired']));
    await confirm();
    drawn(false);
    opened(mixedComparison({ version: 7 }));
    expect([chosenOn(PAPER), chosenOn(PENS)]).toEqual([undefined, undefined]);
    choose(PENS, 'q-1');
    expect(boxOf(JUSTIFY('أقلام جاف'))?.value).toBe('');
    expect(shortfallBox()).toBeUndefined();
  });

  it('closed with no press at all, starts anew: the lowest chosen, no word kept and no line that moved', () => {
    const asking = (version: number, leadTimeDays: number): AdministrationRfqComparisonDto =>
      rfqComparison({
        version,
        quotationBands: [{ upTo: null, minimumQuotations: 3 }],
        lines: [
          comparisonLine({
            offers: [
              rfqOffer({ lowest: true, leadTimeDays }),
              rfqOffer({ quotationId: 'q-2', quotationLineId: 'ql-2', unitPrice: 130 }),
            ],
          }),
        ],
      });
    opened(asking(6, 7));
    choose(PAPER, 'q-2');
    typeIn(boxOf(JUSTIFY('ورق تصوير')), 'أسرع توريدًا');
    typeIn(shortfallBox(), 'لا يوجد مورد ثالث');
    reading(asking(7, 9));
    expect(drawn()).toContain(ar(`${P}.lineChanged`));
    drawn(false);
    const html = opened(asking(8, 9));
    expect(chosenOn(PAPER)).toBe('q-1');
    expect(shortfallBox()?.value).toBe('');
    expect(html).not.toContain(ar(`${P}.lineChanged`));
    choose(PAPER, 'q-2');
    expect(boxOf(JUSTIFY('ورق تصوير'))?.value).toBe('');
  });
});

describe('a comparison read again with no press', () => {
  const later = (over: (quotationId: string) => boolean | null): AdministrationRfqComparisonDto => {
    const now = mixedComparison({ version: 7 });
    return {
      ...now,
      quotations: now.quotations.map((one) => ({ ...one, valid: over(one.quotationId) })),
      lines: now.lines.map((line) => ({
        ...line,
        offers: line.offers.map((offer) => ({
          ...offer,
          supplierInactive: over(offer.quotationId) === false && offer.quotationId !== 'q-3',
        })),
      })),
    };
  };

  it('keeps a choice that stands and says that the line’s offers changed, until the line is answered', () => {
    opened();
    choose(PAPER, 'q-1');
    choose(PENS, null);
    reading(later((id) => id === 'q-1'));
    const html = drawn();
    expect(chosenOn(PAPER)).toBe('q-1');
    expect(lineOf(html, PAPER)).toContain(ar(`${P}.lineChanged`));
    expect(held()).toBe(false);
    expect(lineOf(choose(PAPER, 'q-1'), PAPER)).not.toContain(ar(`${P}.lineChanged`));
  });

  it('lets go a choice that can no longer be awarded, says so, and asks for another', async () => {
    opened();
    choose(PAPER, 'q-2');
    choose(PENS, 'q-1');
    typeIn(boxOf(JUSTIFY('أقلام جاف')), 'العرض الصالح الوحيد');
    reading(later((id) => id === 'q-1'));
    const html = drawn();
    expect(chosenOn(PAPER)).toBeUndefined();
    expect(lineOf(html, PAPER)).toContain(ar(`${P}.pickLost`));
    expect(lineOf(html, PAPER)).not.toContain(ar(`${P}.lineChanged`));
    expect(sums(html)[0]).toEqual([ar(`${C}.awardedTotal`), money(150)]);
    await confirm();
    expect(award).not.toHaveBeenCalled();
    // Beside it, and not in its place, that nothing of the line is left to buy (P4.W1).
    const kept = later((id) => id === 'q-1');
    expect(lineOf(html, PAPER)).not.toContain(ar(`${P}.nothingToBuy`));
    reading({ ...kept, lines: kept.lines.map((one) => ({ ...one, sourceableQty: 0 })) });
    const both = lineOf(drawn(), PAPER);
    expect(both).toContain(ar(`${P}.pickLost`));
    expect(both).toContain(ar(`${P}.nothingToBuy`));
    expect(lineOf(choose(PAPER, 'q-1'), PAPER)).not.toContain(ar(`${P}.pickLost`));
  });

  // The one offer of a line is withdrawn while the dialog is open: nothing is left to choose there, and
  // the other lines are still to be awarded.
  it.each([{ how: 'with no press' }, { how: 'after a press refused for a moved version' }])(
    'leaves a line without an award once its one offer is gone, and awards the others — $how',
    async ({ how }) => {
      const lone = comparisonLine({ lineId: PENS, offers: [rfqOffer({ lowest: true })] });
      const quotationBands = [{ upTo: null, minimumQuotations: 1 }];
      opened(rfqComparison({ quotationBands, lines: [comparisonLine(), lone] }));
      expect(chosenOn(PENS)).toBe('q-1');
      const refusedFirst = how !== 'with no press';
      if (refusedFirst) {
        award.mockRejectedValueOnce(stale);
        await confirm();
      }
      const lines = [comparisonLine(), { ...lone, offers: [] }];
      reading(rfqComparison({ quotationBands, version: 7, lines }));
      const html = drawn();
      expect(lineOf(html, PENS)).toContain(ar(`${P}.pickLostAlone`));
      expect(lineOf(html, PENS)).not.toContain(ar(`${P}.pickLost`));
      expect(alertOf(html)).toBe(refusedFirst ? ar(`${P}.stale`) : null);
      expect(held()).toBe(false);
      await confirm();
      expect(frame().required.missing).toEqual([]);
      expect(award.mock.lastCall?.[1]).toEqual({
        version: 7,
        selections: [{ lineId: PAPER, quotationId: 'q-1' }],
      });
    },
  );

  it('leaves a tie that ended to the reader, and says no more why it was open', () => {
    opened();
    reading(later((id) => id === 'q-1'));
    const html = lineOf(drawn(), PAPER);
    expect(chosenOn(PAPER)).toBeUndefined();
    expect(html).toContain(ar(`${P}.lineChanged`));
    for (const key of ['tie', 'lowestUnusable']) expect(html).not.toContain(ar(`${P}.${key}`));
  });

  it('for an RFQ that ended holds the confirm and says that it no longer takes an award', () => {
    opened();
    reading(mixedComparison({ status: 'cancelled', quotationBands: null, validQuotations: null }));
    const html = drawn();
    expect(html).toMatch(new RegExp(`role="status"[^>]*>${ar(`${R}.refusals.moved`)}`, 'u'));
    expect(html).not.toContain('data-award-line');
    expect(held()).toBe(true);
    // Nothing was pressed, so the record's own act going away closes nothing by itself.
    expect(onClose).not.toHaveBeenCalled();
  });
});
