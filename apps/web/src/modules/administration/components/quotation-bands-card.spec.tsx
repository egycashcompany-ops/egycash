// The value bands' card (P3 plan §9.4), proven against what it renders: the default policy and
// several bands, each box and bin named by its row; Save asleep while nothing would change, and a
// press over a missing or wrong value named and not sent; each wrong value marked on its own row, when
// typing on cannot cure it or a press was refused; the bands of two people — a stale save that says
// nothing until the policy is read again, the reader's bands kept whole over the newer policy, what is
// typed while a save or that read is out kept too, and each row still itself through all of it; and a
// save whose answer was lost, which is the reader's own when it turns out to be stored, and is said to
// be saved only when it is what the last press sent.
//
// The suite runs in node with no DOM, so nothing is typed or clicked in a page. The boxes and the
// buttons are watched, and React's `useState` replaced by one that keeps the card's states in `state`:
// a case draws the card, presses what it drew — types in a box, runs a button's click or the form's
// submit, never one that is closed — and draws it again over what that left. As the page would, a state
// set while drawing draws again, and an effect whose inputs moved between two drawings is run.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as FormModule from '../../../shared/ui/form';
import type * as MoneyInputModule from '../../../shared/ui/MoneyInput';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as PolicyQueries from '../api/procurement-policy-queries';
import {
  DEFAULT_QUOTATION_BANDS,
  ErrorCodes,
  MONEY_MAX_AMOUNT,
  type AdministrationPolicyChainDto,
  type AdministrationProcurementPolicyDto,
  type AdministrationQuotationBand,
  type ApprovalLevel,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as policyApi from '../api/procurement-policy-api';
import { holdBands, type HeldBands } from '../lib/procurement-policy-form';
import { QuotationBandsCard } from './QuotationBandsCard';

(globalThis as Record<string, unknown>).document ??= { body: {} };

type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  /** What each `useState` of the card is given, in the order it asks. */
  seeds: [] as { when: (initial: unknown) => boolean; value: unknown; set: unknown }[],
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  effects: [] as { effect: () => unknown; inputs: readonly unknown[] | undefined }[],
  /** A save is out: what a static drawing cannot see of its own mutation. */
  saving: false,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown, inputs?: readonly unknown[]) =>
      void page.effects.push({ effect, inputs }),
    useState: (initial: unknown) => {
      const at = page.seeds.findIndex((seed) => seed.when(initial));
      const [seed] = at === -1 ? [] : page.seeds.splice(at, 1);
      return seed === undefined ? actual.useState(initial) : [seed.value, seed.set];
    },
  };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement, forwardRef } = await vi.importActual<typeof ReactModule>('react');
  const Watched: unknown = actual.Input;
  return {
    ...actual,
    Input: forwardRef<unknown, Drawn>((props, ref) => {
      // The amount's own box is watched as `MoneyInput`, below.
      if (props['data-input-rule'] !== 'decimal') page.boxes.push(props);
      return createElement(Watched as 'input', { ...props, ref } as never);
    }),
    Form: (props: Parameters<typeof actual.Form>[0]) => {
      page.submit = props.onSubmit;
      return actual.Form(props);
    },
  };
});
vi.mock('../../../shared/ui/MoneyInput', async (importOriginal) => {
  const actual = await importOriginal<typeof MoneyInputModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  const Watched: unknown = actual.MoneyInput;
  return {
    ...actual,
    MoneyInput: (props: Drawn) => {
      page.boxes.push({ ...props, money: true });
      return createElement(Watched as 'input', props as never);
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
vi.mock('../api/procurement-policy-api', async (importOriginal) => ({
  ...(await importOriginal<typeof policyApi>()),
  getProcurementPolicy: vi.fn(),
  updateProcurementPolicy: vi.fn(),
}));
vi.mock('../api/procurement-policy-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof PolicyQueries>();
  return {
    ...actual,
    useUpdateProcurementPolicy: () => {
      const write = actual.useUpdateProcurementPolicy();
      return { ...write, mutateAsync: write.mutateAsync, isPending: page.saving };
    },
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'QuotationBandsCard.tsx'), 'utf8');
const P = 'administration.procurementPolicy';

/** A band as it is sent, with its approval number: 1 for the open one, 2 below 10,000, 3 above. */
const band = (upTo: number | null, minimumQuotations: number) => ({
  upTo,
  minimumQuotations,
  approvalBand: upTo === null ? 1 : upTo < 10_000 ? 2 : 3,
});
const policy = (
  version: number,
  quotationBands: readonly (AdministrationQuotationBand & {
    approvalBand?: number;
    chains?: AdministrationPolicyChainDto[];
  })[],
): AdministrationProcurementPolicyDto => ({
  version,
  quotationBands: quotationBands.map((one) => ({
    ...band(one.upTo, one.minimumQuotations),
    chains: [],
    ...one,
  })),
  signatories: [],
});

const THREE_BANDS = [band(5000, 1), band(50_000, 2), band(null, 3)];
const THREE = policy(1, THREE_BANDS);
/** What someone else saved since: another first limit, and one minimum more. */
const THEIRS = policy(2, [band(8000, 1), band(50_000, 2), band(null, 4)]);

/** The card's own states, as the presses so far have left them, and the policy its page read. */
interface Sitting {
  read: AdministrationProcurementPolicyDto;
  readAt: number;
  held: HeldBands;
  failure: { error: unknown; version: number; found: number } | null;
  rereading: boolean;
  tried: boolean;
  attempt: number;
  /** What the card's own effects were last run over. */
  ran: (readonly unknown[] | undefined)[];
}
const open = (read: AdministrationProcurementPolicyDto): Sitting => ({
  read,
  readAt: 1,
  held: holdBands(read, 1),
  failure: null,
  rereading: false,
  tried: false,
  attempt: 0,
  ran: [],
});
/** The page read the policy again, by itself: the same one or another. */
const readAgain = (state: Sitting, policyRead: AdministrationProcurementPolicyDto): void => {
  state.read = policyRead;
  state.readAt += 1;
};
/** The card's own effects are the first of a drawing: the alert's, the found save's, the marks'. */
const OWN_EFFECTS = 3;

/** The card drawn over `state`, which every press on this drawing then changes. */
const drawn = (state: Sitting): string => {
  let changed = false;
  const seeded = (
    key: Exclude<keyof Sitting, 'read' | 'readAt' | 'ran'>,
    initial: (start: unknown) => boolean,
  ) => ({
    when: initial,
    value: state[key],
    set: (change: unknown): void => {
      const was = state[key];
      const now =
        typeof change === 'function' ? (change as (was: unknown) => unknown)(was) : change;
      changed ||= now !== was;
      Object.assign(state, { [key]: now });
    },
  });
  const off = (initial: unknown): boolean => initial === false;
  // In the order the card asks for them: two start alike.
  page.seeds = [
    seeded('held', (initial) => typeof initial === 'function'),
    seeded('failure', (initial) => initial === null),
    seeded('rereading', off),
    seeded('tried', off),
    seeded('attempt', (initial) => initial === 0),
  ];
  page.boxes = [];
  page.buttons = [];
  page.effects = [];
  const html = renderScreen({
    element: <QuotationBandsCard policy={state.read} readAt={state.readAt} />,
    route: '/',
    path: '/',
    keys: ['administrationProcurementPolicy.manage'],
  });
  expect(page.seeds, 'a state of the card’s that no hook asked for').toEqual([]);
  if (!changed) {
    const { ran } = state;
    const own = page.effects.slice(0, OWN_EFFECTS);
    state.ran = own.map(({ inputs }) => inputs);
    for (const [index, { effect, inputs }] of own.entries()) {
      if (ran[index] === undefined || ran[index][0] !== inputs?.[0]) effect();
    }
  }
  return changed ? drawn(state) : html;
};

const n = (row: number): string => String(row);
const upTo = (row: number): string => ar(`${P}.bands.bandUpTo`, { n: n(row) });
const minimum = (row: number): string => ar(`${P}.bands.bandMinimum`, { n: n(row) });
const bin = (row: number): string => ar(`${P}.bands.remove`, { n: n(row) });

const box = (name: string): Drawn => {
  const found = page.boxes.find((props) => props['aria-label'] === name);
  if (found === undefined) throw new Error(`no box «${name}»`);
  return found;
};
/** Draws the card, and types `value` in the box of this name. */
const type = (state: Sitting, name: string, value: string): void => {
  drawn(state);
  const { money, onChange, disabled } = box(name);
  if (disabled === true) throw new Error(`«${name}» is closed`);
  (onChange as (typed: unknown) => void)(money === true ? value : { target: { value } });
};
/** Draws the card, and types over the box of this name what it holds: no change of its text. */
const retype = (state: Sitting, name: string): void => {
  drawn(state);
  (box(name).onInput as () => void)();
};
/** Draws the card, and leaves the box of this name. */
const leave = (state: Sitting, name: string): void => {
  drawn(state);
  (box(name).onBlur as () => void)();
};
const button = (name: string): Drawn => {
  const found = page.buttons.find((props) => [props['aria-label'], props.children].includes(name));
  if (found === undefined) throw new Error(`no button «${name}»`);
  return found;
};
/** Draws the card, and presses the button of this name. */
const press = (state: Sitting, name: string): void => {
  drawn(state);
  const { onClick, disabled, loading } = button(name);
  if (disabled === true || loading === true) throw new Error(`«${name}» is closed`);
  (onClick as () => void)();
};
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
/** Draws the card, presses Save, and lets what the press sends leave. */
const save = async (state: Sitting): Promise<void> => {
  drawn(state);
  expect(button(ar('common.save'))).toMatchObject({ type: 'submit', disabled: false });
  page.submit?.();
  await settled();
};
const saveButton = (state: Sitting): { asleep: boolean; waiting: boolean } => {
  drawn(state);
  const { disabled, loading } = button(ar('common.save'));
  return { asleep: disabled === true, waiting: loading === true };
};

/** The rows as drawn: each one's key, its limit's text or words, and its minimum. */
const rowsOf = (html: string): { key: string; markup: string }[] =>
  [...html.matchAll(/<li data-quotation-band="([^"]+)"[\s\S]*?<\/li>/gu)].map((m) => ({
    key: m[1] ?? '',
    markup: m[0],
  }));
const keysOf = (state: Sitting): string[] => rowsOf(drawn(state)).map(({ key }) => key);
/** The values the boxes hold, in reading order. */
const values = (state: Sitting): unknown[] => {
  drawn(state);
  return page.boxes.filter((props) => props['aria-label'] !== undefined).map(({ value }) => value);
};
/** The alert's words and its button, or null while there is none. */
const alertOf = (state: Sitting): { words: string; offers: string | null } | null => {
  const found =
    /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>([\s\S]*?)<\/div>/u.exec(
      drawn(state),
    );
  if (found === null) return null;
  const offers = text(found[2] ?? '');
  return { words: found[1] ?? '', offers: offers === '' ? null : offers };
};
const says = (key: string, offers: string | null) => ({ words: ar(`${P}.bands.${key}`), offers });
const SHOW_SAVED = ar(`${P}.bands.showSaved`);

const refusal = (code: string, status: number): ApiError =>
  new ApiError(code, 'server english', status);
const STALE = refusal(ErrorCodes.STALE_DOCUMENT, 409);

/** An answer the case gives when it chooses to. */
const waiting = <T,>(mock: {
  mockImplementationOnce: (run: () => Promise<T>) => unknown;
}): { answer: (value: T) => void; fail: (error: unknown) => void } => {
  const held = { answer: (_: T): void => undefined, fail: (_: unknown): void => undefined };
  mock.mockImplementationOnce(
    () =>
      new Promise<T>((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      }),
  );
  return { answer: (value) => held.answer(value), fail: (error) => held.fail(error) };
};

const update = vi.mocked(policyApi.updateProcurementPolicy);
const read = vi.mocked(policyApi.getProcurementPolicy);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
beforeEach(() => {
  update.mockReset();
  read.mockReset().mockRejectedValue(new Error('no read was asked for'));
  success.mockClear();
});
afterEach(() => {
  page.seeds = [];
  page.saving = false;
});

/** A save of `state` refused as stale, its re-read answering `fresh` or, for null, failing. */
const refusedAsStale = async (
  state: Sitting,
  fresh: AdministrationProcurementPolicyDto | null,
): Promise<void> => {
  update.mockRejectedValueOnce(STALE);
  if (fresh === null) read.mockRejectedValueOnce(refusal(ErrorCodes.INTERNAL, 500));
  else read.mockResolvedValueOnce(fresh);
  await save(state);
};

describe('the bands as they are stored', () => {
  it('draws the default policy as one band for any amount, with no limit and no bin', () => {
    const state = open(policy(0, [...DEFAULT_QUOTATION_BANDS]));
    const html = drawn(state);
    expect(html).toContain(ar(`${P}.bands.title`));
    expect(html).toContain(ar(`${P}.bands.hint`));
    expect(rowsOf(html)).toHaveLength(1);
    expect(text(html)).toContain(ar(`${P}.bands.anyAmount`));
    expect(html).not.toContain(`>${ar(`${P}.bands.anyHigher`)}<`);
    expect(page.boxes.map((props) => props['aria-label'])).toEqual([minimum(1)]);
    expect(box(minimum(1)).value).toBe('3');
    expect(html).not.toContain(bin(1));
    expect(saveButton(state)).toEqual({ asleep: true, waiting: false });
  });

  it('names each box and each bin by its row, and gives the open band neither a limit nor a bin', () => {
    const html = drawn(open(THREE));
    expect(page.boxes.filter((props) => props.money === true).map((props) => props.value)).toEqual([
      '5000',
      '50000',
    ]);
    for (const name of [upTo(1), minimum(1), upTo(2), minimum(2), minimum(3)]) {
      expect(box(name), name).toBeDefined();
    }
    const last = rowsOf(html)[2]?.markup ?? '';
    expect(text(last)).toContain(ar(`${P}.bands.anyHigher`));
    expect(last.match(/<input\b/gu)).toHaveLength(1);
    expect([1, 2].every((row) => html.includes(`aria-label="${bin(row)}"`))).toBe(true);
    expect(html).not.toContain(bin(3));
    expect(html).toContain(ar(`${P}.bands.upToHint`));
    // An amount and a count read left to right on an Arabic page, and a count takes digits alone.
    expect(html.match(/<input\b[^>]*dir="ltr"/gu)).toHaveLength(5);
    expect(page.boxes.filter((props) => props.money !== true)).toEqual(
      Array.from({ length: 3 }, () => expect.objectContaining({ rule: 'integer', dir: 'ltr' })),
    );
  });

  it('labels the boxes of every row, both required, and says a bin’s name on hover too', () => {
    const labelsOf = (markup: string): string[] =>
      [...markup.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gu)].map((m) => text(m[1] ?? ''));
    const [first, , last] = rowsOf(drawn(open(THREE)));
    const both = [`${ar(`${P}.bands.upTo`)} *`, `${ar(`${P}.bands.minimum`)} *`];
    expect(labelsOf(first?.markup ?? '')).toEqual(both);
    // The open band shows the limit's label with no box under it, so nothing is asked for there.
    expect(labelsOf(last?.markup ?? '')).toEqual(both.slice(1));
    expect(text(last?.markup ?? '')).toContain(ar(`${P}.bands.upTo`));
    expect(first?.markup).toContain(`title="${bin(1)}"`);
  });

  it('writes a band’s number, and the minimum it may ask for, in the reader’s digits', () => {
    const html = withReaderDigits('arab', () => {
      const state = open(THREE);
      type(state, ar(`${P}.bands.bandMinimum`, { n: '٢' }), '0');
      return drawn(state);
    });
    expect(text(html)).toContain(ar(`${P}.bands.band`, { n: '٢' }));
    expect(text(html)).toContain(ar(`${P}.errors.wholeMinimum`, { min: '١', max: '٢٠' }));
  });
});

describe('who approves a band’s orders', () => {
  const rung = (level: ApprovalLevel, label: string | null = null) => ({
    level,
    label: label === null ? null : { ar: label, en: `${label} en` },
  });
  const chain = (
    rungs: AdministrationPolicyChainDto['rungs'],
    place: Partial<AdministrationPolicyChainDto> = {},
  ): AdministrationPolicyChainDto => ({ department: null, branch: null, ...place, rungs });
  /** What stands under each row's boxes: the caption, then its lines. */
  const wordsOf = (state: Sitting): string[][] =>
    rowsOf(drawn(state)).map(({ markup }) => {
      const block = markup.slice(markup.indexOf('data-band-approval'));
      return [...block.matchAll(/<p\b[^>]*>([^<]*)<\/p>/gu)].map((m) => m[1] ?? '');
    });
  const linesOf = (state: Sitting): string[][] => wordsOf(state).map((words) => words.slice(1));
  const captionOf = (number: number): string =>
    ar(`${P}.bands.approvalBand`, { n: String(number) });
  const none = (number: number): string => ar(`${P}.bands.noChain`, { n: String(number) });
  const level = (name: ApprovalLevel): string => ar(`approvals.level.${name}`);
  const then = ar(`${P}.bands.then`);

  it('is said by the desks of its one chain, in order, each by its caption or else its level', () => {
    const state = open(
      policy(1, [
        { ...band(null, 3), chains: [chain([rung('unit'), rung('organization', 'المدير العام')])] },
      ]),
    );
    expect(linesOf(state)).toEqual([[`${level('unit')}${then}المدير العام`]]);
    // The company's level is a reach, not a desk: without a caption it says who decides.
    const top = open(policy(1, [{ ...band(null, 3), chains: [chain([rung('organization')])] }]));
    expect(linesOf(top)).toEqual([[ar(`${P}.bands.companyDesk`)]]);
  });

  it('is said chain by chain, each led by whom it serves, once one is set for a place', () => {
    const department = { ar: 'إدارة تجريبية', en: 'Example department' };
    const branch = { ar: 'فرع تجريبي', en: 'Example branch' };
    const one = [rung('branch')];
    const of = (place: string): string => `${place}: ${level('branch')}`;
    const state = open(
      policy(1, [
        { ...band(5000, 1), chains: [chain(one, { branch })] },
        { ...band(null, 3), chains: [chain(one), chain(one, { department, branch })] },
      ]),
    );
    expect(linesOf(state)).toEqual([
      // Nobody approves the other branches' orders, which the one line would hide.
      [of('فرع تجريبي'), ar(`${P}.bands.noChainElsewhere`)],
      [of(ar('approvals.place.default')), of('إدارة تجريبية · فرع تجريبي')],
    ]);
  });

  it('is nobody without a chain, with the number to look for on the page that sets one', () => {
    const state = open(THREE);
    expect(linesOf(state)).toEqual([[none(2)], [none(3)], [none(1)]]);
    expect(none(2)).toContain('2');
    // A row's number is its band's, not its place: the first taken out, the others keep theirs.
    press(state, bin(1));
    expect(wordsOf(state)).toEqual([
      [captionOf(3), none(3)],
      [captionOf(1), none(1)],
    ]);
  });

  it('waits for the save of a band just added, and is read from its answer', async () => {
    const state = open(policy(1, [band(null, 3)]));
    press(state, ar(`${P}.bands.add`));
    expect(wordsOf(state)).toEqual([
      [ar(`${P}.bands.approval`), ar(`${P}.bands.chainAfterSave`)],
      [captionOf(1), none(1)],
    ]);
    type(state, upTo(1), '5000');
    type(state, minimum(1), '1');
    update.mockResolvedValueOnce(policy(2, [{ ...band(5000, 1), approvalBand: 4 }, band(null, 3)]));
    await save(state);
    expect(linesOf(state)).toEqual([[none(4)], [none(1)]]);
  });

  it('follows a chain set since, which moves no version of the policy, also under what is typed', () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    readAgain(
      state,
      policy(1, [{ ...band(5000, 1), chains: [chain([rung('branch')])] }, ...THREE_BANDS.slice(1)]),
    );
    expect(linesOf(state)).toEqual([[level('branch')], [none(3)], [none(1)]]);
    expect(values(state)[0]).toBe('6000');
  });

  it('is no more told by its old number for a band somebody else removed under what is typed', () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    readAgain(state, policy(2, THREE_BANDS.slice(1)));
    expect(wordsOf(state)[0]).toEqual([ar(`${P}.bands.approval`), ar(`${P}.bands.chainAfterSave`)]);
    expect(values(state)[0]).toBe('6000');
  });

  it('says from the second band on that split purchases are not looked for', () => {
    const words = ar(`${P}.bands.splitNotChecked`);
    const state = open(policy(1, [band(null, 3)]));
    expect(drawn(state)).not.toContain(words);
    press(state, ar(`${P}.bands.add`));
    expect(drawn(state)).toContain(words);
  });
});

describe('Save', async () => {
  it('sleeps until something would change, and again once it is typed back', () => {
    const state = open(THREE);
    expect(saveButton(state).asleep).toBe(true);
    // A card just opened has nothing to say was saved.
    expect(success).not.toHaveBeenCalled();
    type(state, upTo(1), '6000');
    expect(saveButton(state).asleep).toBe(false);
    type(state, upTo(1), '5000.');
    expect(saveButton(state).asleep).toBe(true);
    type(state, minimum(3), '4');
    expect(saveButton(state).asleep).toBe(false);
  });

  it('stays awake over a missing value, names it by its row, and sends nothing', async () => {
    const state = open(THREE);
    press(state, ar(`${P}.bands.add`));
    expect(drawn(state)).not.toContain('data-field-missing');
    await save(state);
    const html = drawn(state);
    const banner = /data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '';
    // The new band is the third, just before the open one.
    expect(text(banner)).toContain(`${upTo(3)}، ${minimum(3)}`);
    expect(text(banner)).not.toContain(minimum(4));
    const marked = rowsOf(html).map(
      ({ markup }) => (markup.match(/data-field-missing="true"/gu) ?? []).length,
    );
    expect(marked).toEqual([0, 0, 2, 0]);
    expect(update).not.toHaveBeenCalled();
    // Filled in, it is no longer said.
    type(state, upTo(3), '90000');
    type(state, minimum(3), '3');
    expect(drawn(state)).not.toContain('data-missing-fields');
  });

  it('sends every band with the version read, says so, and stays on the page', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    const answer = waiting(update);
    await save(state);
    expect(update).toHaveBeenCalledWith({
      version: 1,
      quotationBands: [band(6000, 1), band(50_000, 2), band(null, 3)],
    });
    page.saving = true;
    expect(saveButton(state).waiting).toBe(true);
    page.saving = false;
    expect(success).not.toHaveBeenCalled();
    const before = keysOf(state);
    answer.answer(policy(2, [band(6000, 1), band(50_000, 2), band(null, 3)]));
    await settled();
    expect(success).toHaveBeenCalledWith(ar(`${P}.bands.saved`));
    expect(saveButton(state)).toEqual({ asleep: true, waiting: false });
    // The page still holds the policy from before the save: the bands do not go back to it.
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '3']);
    expect(keysOf(state)).toEqual(before);
    // And the next change is sent over the version just saved.
    type(state, minimum(3), '4');
    await save(state);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
  });

  it('keeps what is typed while it is out, also what is typed back', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    const answer = waiting(update);
    await save(state);
    page.saving = true;
    type(state, upTo(1), '5000');
    leave(state, upTo(1));
    // The signal of this very save re-reads the policy before its answer is in.
    const saved = policy(2, [band(6000, 1), band(50_000, 2), band(null, 3)]);
    readAgain(state, saved);
    expect(values(state)[0]).toBe('5000');
    answer.answer(saved);
    await settled();
    page.saving = false;
    expect(values(state)[0]).toBe('5000');
    expect(saveButton(state).asleep).toBe(false);
  });

  it('loses none of several edits made on one drawing, as a browser may fill the boxes', () => {
    const state = open(THREE);
    drawn(state);
    const [first, limit, last, taken] = [
      box(minimum(1)),
      box(upTo(1)),
      box(minimum(3)),
      button(bin(2)),
    ];
    (first.onChange as (typed: unknown) => void)({ target: { value: '2' } });
    (limit.onChange as (typed: string) => void)('6000');
    (last.onChange as (typed: unknown) => void)({ target: { value: '4' } });
    (taken.onClick as () => void)();
    expect(values(state)).toEqual(['6000', '2', '4']);
  });

  it('starts clean after one that landed: a band added then is not marked before it is typed in', async () => {
    const state = open(THREE);
    type(state, minimum(1), '');
    await save(state);
    expect(drawn(state)).toContain('data-field-missing');
    type(state, minimum(1), '2');
    update.mockResolvedValueOnce(policy(2, [band(5000, 2), band(50_000, 2), band(null, 3)]));
    await save(state);
    press(state, ar(`${P}.bands.add`));
    expect(drawn(state)).not.toContain('data-field-missing');
  });

  it('starts clean after a refused press that was undone too', async () => {
    const state = open(THREE);
    press(state, ar(`${P}.bands.add`));
    await save(state);
    expect(drawn(state)).toContain('data-field-missing');
    press(state, bin(3));
    expect(saveButton(state).asleep).toBe(true);
    press(state, ar(`${P}.bands.add`));
    const html = drawn(state);
    expect(html).not.toContain('data-field-missing');
    expect(html).not.toContain('data-missing-fields');
    await save(state);
    expect(drawn(state)).toContain('data-missing-fields');
  });
});

describe('a wrong value', async () => {
  const errorsOf = (state: Sitting): string[] =>
    rowsOf(drawn(state)).map(({ markup }) =>
      [...markup.matchAll(/<p class="text-xs text-red-600[^"]*">([^<]*)<\/p>/gu)]
        .map((m) => m[1] ?? '')
        .join('|'),
    );
  const TOO_LARGE = ar(`${P}.errors.limitTooLarge`, {
    amount: formatMoney(MONEY_MAX_AMOUNT, 'EGP', 'ar'),
  });
  const notAbove = (amount: number): string =>
    ar(`${P}.errors.limitNotAbove`, { amount: formatMoney(amount, 'EGP', 'ar') });
  const WHOLE = ar(`${P}.errors.wholeMinimum`, { min: 1, max: 20 });

  it('that typing on cannot cure is marked at once, on its own row and its own box', () => {
    const state = open(THREE);
    type(state, upTo(2), String(MONEY_MAX_AMOUNT + 1));
    expect(errorsOf(state)).toEqual(['', TOO_LARGE, '']);
    expect(box(upTo(2)).error).toBe(true);
    expect(box(upTo(1)).error).toBe(false);
    type(state, upTo(2), '50000');
    type(state, minimum(1), '21');
    expect(errorsOf(state)).toEqual([WHOLE, '', '']);
    expect(box(minimum(1)).error).toBe(true);
    expect(box(minimum(2)).error).toBe(false);
  });

  it('in the order of the limits waits for a press, then follows the typing on the later row', async () => {
    const state = open(THREE);
    // 60,000 passes through 6 and 60, none of them above 5,000.
    type(state, upTo(2), '60');
    expect(errorsOf(state)).toEqual(['', '', '']);
    await save(state);
    expect(update).not.toHaveBeenCalled();
    expect(errorsOf(state)).toEqual(['', notAbove(5000), '']);
    expect(box(upTo(2)).error).toBe(true);
    // The banner names the later row's limit, and that alone.
    const banner = /data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(drawn(state))?.[1];
    expect(text(banner ?? '')).toContain(upTo(2));
    expect(text(banner ?? '')).not.toContain(upTo(1));
    type(state, upTo(1), '50');
    expect(errorsOf(state)).toEqual(['', '', '']);
    type(state, upTo(1), '60');
    expect(errorsOf(state)).toEqual(['', notAbove(60), '']);
  });

  it('stays with its row when a band before it is removed', () => {
    const state = open(THREE);
    type(state, minimum(2), '0');
    const [, second, last] = keysOf(state);
    press(state, bin(1));
    expect(errorsOf(state)).toEqual([WHOLE, '']);
    // The row keeps its key and what it holds; only its number moves.
    expect(keysOf(state)).toEqual([second, last]);
    expect(values(state)).toEqual(['50000', '0', '3']);
  });
});

describe('a band added and removed', async () => {
  it('stops at ten, with the sentence that says so beside the button', () => {
    const state = open(policy(1, [...DEFAULT_QUOTATION_BANDS]));
    for (let row = 1; row < 10; row += 1) {
      expect(drawn(state)).not.toContain(ar(`${P}.bands.full`));
      expect(button(ar(`${P}.bands.add`)).disabled).toBe(false);
      press(state, ar(`${P}.bands.add`));
    }
    const html = drawn(state);
    expect(rowsOf(html)).toHaveLength(10);
    expect(button(ar(`${P}.bands.add`)).disabled).toBe(true);
    expect(html).toContain(ar(`${P}.bands.full`));
    press(state, bin(9));
    expect(drawn(state)).not.toContain(ar(`${P}.bands.full`));
  });

  it('is the open band for any amount again once it is the only one', () => {
    const state = open(THREE);
    press(state, bin(2));
    press(state, bin(1));
    const html = drawn(state);
    expect(text(html)).toContain(ar(`${P}.bands.anyAmount`));
    expect(html).not.toContain(`>${ar(`${P}.bands.anyHigher`)}<`);
    expect(saveButton(state).asleep).toBe(false);
  });
});

describe('a policy saved elsewhere', async () => {
  it('is followed while nothing is typed, each surviving band still its own row', async () => {
    const state = open(THREE);
    const before = keysOf(state);
    readAgain(state, THEIRS);
    expect(values(state)).toEqual(['8000', '1', '50000', '2', '4']);
    const after = keysOf(state);
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(after[0]).not.toBe(before[0]);
    expect(saveButton(state).asleep).toBe(true);
    // Typed over it, it is the policy the next Save is judged against.
    update.mockRejectedValueOnce(new Error('unread'));
    type(state, minimum(1), '2');
    await save(state);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
  });

  it('moves nothing under what is typed, nor when the signatures alone were saved', () => {
    const typed = open(THREE);
    type(typed, upTo(1), '6000');
    readAgain(typed, THEIRS);
    expect(values(typed)).toEqual(['6000', '1', '50000', '2', '3']);
    const same = open(THREE);
    readAgain(same, policy(1, [band(null, 9)]));
    expect(values(same)).toEqual(['5000', '1', '50000', '2', '3']);
  });

  it('never takes the place of what is being typed, also as it passes through the old number', async () => {
    const state = open(THREE);
    type(state, minimum(2), '4');
    readAgain(state, policy(2, [band(5000, 1), band(50_000, 1), band(null, 3)]));
    // The box is selected whole, and `20` typed over it: a 2 first, the number it was read as.
    type(state, minimum(2), '2');
    expect(values(state)).toEqual(['5000', '1', '50000', '2', '3']);
    type(state, minimum(2), '20');
    expect(values(state)).toEqual(['5000', '1', '50000', '20', '3']);
    // Nor is the other save written over unseen: the bands go out over the version they were typed on.
    await refusedAsStale(state, state.read);
    expect(update).toHaveBeenLastCalledWith({
      version: 1,
      quotationBands: [band(5000, 1), band(50_000, 20), band(null, 3)],
    });
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
  });

  it.each([
    ['limit', upTo(1), '5000', '50000'],
    ['minimum', minimum(1), '1', '10'],
  ])(
    'waits from the first key over a %s, also one that leaves its text as it was',
    (_box, name, stored, typed) => {
      const theirs = policy(2, [band(8000, 4), band(null, 5)]);
      const state = open(THREE);
      retype(state, name);
      readAgain(state, theirs);
      expect(values(state)).toContain(stored);
      type(state, name, typed);
      leave(state, name);
      expect(values(state)).toContain(typed);
      expect(saveButton(state).asleep).toBe(false);
      // Left with just that key, nothing was typed, and the newer policy is taken.
      const same = open(THREE);
      retype(same, name);
      readAgain(same, theirs);
      leave(same, name);
      expect(values(same)).toEqual(['8000', '4', '5']);
    },
  );

  it('leaves a limit its row, and so its box, as it passes through the old one', () => {
    const state = open(THREE);
    const before = keysOf(state);
    type(state, upTo(1), '7000');
    readAgain(state, THEIRS);
    for (const typed of ['5', '50', '500', '5000', '50000']) type(state, upTo(1), typed);
    expect(values(state)[0]).toBe('50000');
    expect(keysOf(state)).toEqual(before);
    expect(saveButton(state).asleep).toBe(false);
  });

  it('is taken once the box is left with nothing typed after all, or the band added is gone', () => {
    const state = open(THREE);
    type(state, minimum(3), '5');
    readAgain(state, THEIRS);
    leave(state, minimum(3));
    expect(values(state)).toEqual(['5000', '1', '50000', '2', '5']);
    type(state, minimum(3), '3');
    expect(values(state)).toEqual(['5000', '1', '50000', '2', '3']);
    leave(state, minimum(3));
    expect(values(state)).toEqual(['8000', '1', '50000', '2', '4']);
    // One that comes just as the box holds the old number waits the same.
    type(state, upTo(1), '8000');
    readAgain(state, policy(3, [band(null, 9)]));
    expect(values(state)).toEqual(['8000', '1', '50000', '2', '4']);
    leave(state, upTo(1));
    expect(values(state)).toEqual(['9']);
    press(state, ar(`${P}.bands.add`));
    type(state, upTo(1), '500');
    readAgain(state, policy(4, [band(null, 7)]));
    expect(values(state)).toEqual(['500', '', '9']);
    press(state, bin(1));
    expect(values(state)).toEqual(['7']);
  });

  it('is followed again after a save by Enter, which leaves no box', async () => {
    const state = open(THREE);
    type(state, minimum(3), '4');
    const own = policy(2, [band(5000, 1), band(50_000, 2), band(null, 4)]);
    update.mockResolvedValueOnce(own);
    await save(state);
    readAgain(state, policy(3, [band(null, 9)]));
    expect(values(state)).toEqual(['9']);
  });

  it('refuses the save, which says nothing until it is read again, and keeps Save waiting', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    update.mockRejectedValueOnce(STALE);
    const fresh = waiting(read);
    await save(state);
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).waiting).toBe(true);
    // Read under the card first, as the refused save's own re-read does: still nothing moves.
    readAgain(state, THEIRS);
    // What is typed while that read is out is the reader's too.
    type(state, minimum(3), '5');
    expect(alertOf(state)).toBeNull();
    fresh.answer(THEIRS);
    await settled();
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
    expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '5']);
    // Saved again, the reader's bands go over the version just read.
    update.mockResolvedValueOnce(policy(3, [band(6000, 1), band(50_000, 2), band(null, 5)]));
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      version: 2,
      quotationBands: [band(6000, 1), band(50_000, 2), band(null, 5)],
    });
    // The sentence of the refusal before it is gone while this one is out.
    expect(alertOf(state)).toBeNull();
    await settled();
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('is shown in place of the reader’s bands on their word', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    const before = keysOf(state);
    await refusedAsStale(state, THEIRS);
    press(state, SHOW_SAVED);
    expect(values(state)).toEqual(['8000', '1', '50000', '2', '4']);
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(true);
    expect(keysOf(state).slice(1)).toEqual(before.slice(1));
  });

  it('that is the reader’s own leaves nothing to save, and is said until the next thing typed', async () => {
    const state = open(THREE);
    type(state, upTo(1), '8000');
    type(state, minimum(3), '4');
    await refusedAsStale(state, THEIRS);
    expect(alertOf(state)).toEqual(says('staleShown', null));
    expect(saveButton(state).asleep).toBe(true);
    type(state, minimum(3), '5');
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(false);
  });

  it('is no longer said once the reader types the saved bands themselves', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    await refusedAsStale(state, THEIRS);
    type(state, upTo(1), '8000');
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
    type(state, minimum(3), '4');
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(true);
  });

  it('that could not be read again is said as that, with a retry that rebases once it answers', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    await refusedAsStale(state, null);
    const unread = says('staleUnread', ar('common.retry'));
    expect(alertOf(state)).toEqual(unread);
    // Typing on, or typing back, does not make the policy read.
    type(state, upTo(1), '5000');
    expect(alertOf(state)).toEqual(unread);
    type(state, upTo(1), '7000');
    const again = waiting(read);
    press(state, ar('common.retry'));
    drawn(state);
    expect(button(ar('common.retry')).loading).toBe(true);
    expect(saveButton(state).waiting).toBe(true);
    again.fail(refusal(ErrorCodes.INTERNAL, 500));
    await settled();
    expect(alertOf(state)).toEqual(unread);
    read.mockResolvedValueOnce(THEIRS);
    press(state, ar('common.retry'));
    await settled();
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
    expect(values(state)).toEqual(['7000', '1', '50000', '2', '3']);
    update.mockResolvedValueOnce(policy(3, []));
    await save(state);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
    await settled();
  });

  it('that could not be read is still said over the reader’s own last save, also once typed back', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    update.mockResolvedValueOnce(policy(2, [band(6000, 1), band(50_000, 2), band(null, 3)]));
    await save(state);
    type(state, upTo(1), '7000');
    await refusedAsStale(state, null);
    type(state, upTo(1), '6000');
    expect(alertOf(state)).toEqual(says('staleUnread', ar('common.retry')));
    readAgain(state, policy(3, [band(8000, 1), band(null, 4)]));
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
  });

  it('that is read by itself after all ends that sentence, the reader’s bands still whole', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    await refusedAsStale(state, null);
    // The connection is back, or someone's signal came in: the page read the policy again.
    readAgain(state, THEIRS);
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '3']);
    // One saved after that is a new one: the next Save is refused for it, and says so.
    readAgain(state, policy(3, [band(null, 9)]));
    update.mockRejectedValueOnce(new Error('unread'));
    await save(state);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
    await settled();
  });
});

describe('any other refusal', async () => {
  it.each([
    ['of a key held at one branch', refusal(ErrorCodes.FORBIDDEN, 403)],
    ['of the server’s own', refusal(ErrorCodes.INTERNAL, 500)],
  ])(
    '%s is said at once in its own words, the typing kept, while the policy is read again',
    async (_name, error) => {
      const state = open(THREE);
      type(state, upTo(1), '6000');
      update.mockRejectedValueOnce(error);
      const fresh = waiting(read);
      await save(state);
      expect(alertOf(state)).toEqual({ words: errorMessage(error, 'ar'), offers: null });
      expect(read).toHaveBeenCalledTimes(1);
      expect(values(state)[0]).toBe('6000');
      expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
      // Read again, nothing of it was stored: it is said until the next press, or until it is typed
      // back, when there is no press left to make.
      fresh.answer(THREE);
      await settled();
      type(state, upTo(1), '7000');
      expect(alertOf(state)).not.toBeNull();
      type(state, upTo(1), '5000');
      expect(alertOf(state)).toBeNull();
      expect(saveButton(state).asleep).toBe(true);
      expect(success).not.toHaveBeenCalled();
    },
  );
});

describe('a save whose answer was lost', async () => {
  const LOST = new TypeError('Failed to fetch');
  /** What the reader's own save stored: another first limit. */
  const OWN = policy(2, [band(6000, 1), band(50_000, 2), band(null, 3)]);
  /** The first limit saved as 6,000, and the connection gone before the answer. */
  const lost = async (answer: AdministrationProcurementPolicyDto | null): Promise<Sitting> => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    update.mockRejectedValueOnce(LOST);
    if (answer !== null) read.mockResolvedValueOnce(answer);
    await save(state);
    return state;
  };

  it('is said to be saved once the policy read again holds it, with nothing left to save', async () => {
    const state = await lost(OWN);
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state)).toEqual({ asleep: true, waiting: false });
    expect(success.mock.calls).toEqual([[ar(`${P}.bands.saved`)]]);
    // The page's own copy of that read is no more news, and the next change is judged against it.
    readAgain(state, OWN);
    type(state, minimum(3), '4');
    update.mockResolvedValueOnce(policy(3, []));
    await save(state);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
    expect(success).toHaveBeenCalledTimes(2);
  });

  it('keeps what is typed before it is known to be lost', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    const answer = waiting(update);
    await save(state);
    page.saving = true;
    type(state, minimum(3), '5');
    answer.fail(LOST);
    await settled();
    page.saving = false;
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '5']);
    readAgain(state, OWN);
    expect(alertOf(state)).toBeNull();
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '5']);
  });

  it('is found the same by a read that comes by itself, whatever was typed since', async () => {
    const state = await lost(null);
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    type(state, minimum(3), '5');
    readAgain(state, OWN);
    expect(alertOf(state)).toBeNull();
    expect(success.mock.calls).toEqual([[ar(`${P}.bands.saved`)]]);
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '5']);
    update.mockResolvedValueOnce(policy(3, []));
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      version: 2,
      quotationBands: [band(6000, 1), band(50_000, 2), band(null, 5)],
    });
  });

  it('leaves the old number typed back to save, and its alert, for the new one may be stored', async () => {
    const state = await lost(null);
    type(state, upTo(1), '5000');
    expect(saveButton(state).asleep).toBe(false);
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    readAgain(state, OWN);
    expect(values(state)[0]).toBe('5000');
    update.mockResolvedValueOnce(policy(3, THREE_BANDS));
    await save(state);
    expect(update).toHaveBeenLastCalledWith({ version: 2, quotationBands: THREE_BANDS });
    expect(saveButton(state).asleep).toBe(true);
  });

  it('is nothing to save or to say once typed back and read as never stored', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    update.mockRejectedValueOnce(LOST);
    const fresh = waiting(read);
    await save(state);
    type(state, upTo(1), '5000');
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    fresh.answer(THREE);
    await settled();
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state)).toEqual({ asleep: true, waiting: false });
    expect(success).not.toHaveBeenCalled();
  });

  it('never blames someone else: the next press goes over it, and once', async () => {
    const state = await lost(null);
    type(state, minimum(3), '5');
    update.mockRejectedValueOnce(STALE);
    read.mockResolvedValueOnce(OWN);
    const answer = waiting(update);
    await save(state);
    expect(update).toHaveBeenCalledTimes(3);
    expect(update).toHaveBeenLastCalledWith({
      version: 2,
      quotationBands: [band(6000, 1), band(50_000, 2), band(null, 5)],
    });
    // One press, so Save waits all through it, and what is typed meanwhile is not in it.
    expect(saveButton(state).waiting).toBe(true);
    expect(alertOf(state)).toBeNull();
    type(state, minimum(2), '4');
    answer.answer(policy(3, [band(6000, 1), band(50_000, 2), band(null, 5)]));
    await settled();
    expect(alertOf(state)).toBeNull();
    expect(success.mock.calls).toEqual([[ar(`${P}.bands.saved`)]]);
    expect(values(state)).toEqual(['6000', '1', '50000', '4', '5']);
    expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
  });

  it('goes over it by itself with a band that save had added, under the number it was stored with', async () => {
    const state = open(THREE);
    press(state, ar(`${P}.bands.add`));
    type(state, upTo(3), '90000');
    type(state, minimum(3), '3');
    leave(state, upTo(3));
    update.mockRejectedValueOnce(LOST);
    await save(state);
    type(state, minimum(3), '4');
    // The row said until now that its path is known once it is saved: no path it showed changes.
    const added = (minimumQuotations: number) => ({
      ...band(90_000, minimumQuotations),
      approvalBand: 4,
    });
    const over = (version: number, asked: number) =>
      policy(version, [band(5000, 1), band(50_000, 2), added(asked), band(null, 3)]);
    update.mockRejectedValueOnce(STALE).mockResolvedValueOnce(over(3, 4));
    read.mockResolvedValueOnce(over(2, 3));
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      version: 2,
      quotationBands: [band(5000, 1), band(50_000, 2), added(4), band(null, 3)],
    });
    expect(alertOf(state)).toBeNull();
    expect(success).toHaveBeenCalledOnce();
  });

  // The desks shown beside a row are what its Save was pressed on, so no other path is saved unseen.
  it.each<[string, (state: Sitting) => void, (state: Sitting) => void, readonly number[], number]>([
    [
      'typed over with the limit that save gave another',
      (state) => type(state, upTo(2), '20000'),
      (state) => {
        press(state, bin(2));
        type(state, upTo(1), '20000');
      },
      [2, 1],
      3,
    ],
    [
      'left alone, under the limit that save gave it',
      (state) => {
        type(state, upTo(2), '100000');
        type(state, upTo(1), '50000');
      },
      (state) => press(state, bin(2)),
      [3, 1],
      2,
    ],
    [
      'that save put in the middle, once the one after it moved',
      (state) => {
        press(state, ar(`${P}.bands.add`));
        type(state, upTo(2), '20000');
        type(state, upTo(3), '50000');
        type(state, minimum(3), '2');
      },
      (state) => type(state, upTo(3), '70000'),
      [2, 3, 0, 1],
      4,
    ],
    [
      'added anew under the limit that save gave another, whose chain it was not shown with',
      (state) => type(state, upTo(2), '20000'),
      (state) => {
        press(state, bin(2));
        press(state, ar(`${P}.bands.add`));
        type(state, upTo(2), '20000');
        type(state, minimum(2), '4');
      },
      [2, 0, 1],
      3,
    ],
  ])(
    'goes over it only where each band keeps the path shown at the press: not for one %s',
    async (_name, first, second, shown, moved) => {
      const desk = (number: number, name: string) => ({
        chains: [
          {
            department: null,
            branch: null,
            rungs: [{ level: 'branch' as const, label: { ar: name, en: name } }],
          },
        ],
        approvalBand: number,
      });
      const chained = (stored: AdministrationProcurementPolicyDto) => ({
        ...stored,
        quotationBands: stored.quotationBands.map((one) => ({
          ...one,
          ...desk(one.approvalBand, `مكتب ${String(one.approvalBand)}`),
        })),
      });
      const pathsOf = (state: Sitting): number[] =>
        rowsOf(drawn(state)).map(({ markup }) => Number(/مكتب (\d)/.exec(markup)?.[1] ?? 0));
      const state = open(chained(THREE));
      first(state);
      leave(state, upTo(1));
      update.mockRejectedValueOnce(LOST);
      await save(state);
      // Stored as the server numbers it: a band without a number takes the next one.
      const sent = update.mock.calls[0]?.[0].quotationBands ?? [];
      const stored = chained(
        policy(
          2,
          sent.map((one) => ({ ...one, approvalBand: one.approvalBand ?? 4 })),
        ),
      );
      second(state);
      leave(state, upTo(1));
      expect(pathsOf(state)).toEqual(shown);

      await refusedAsStale(state, stored);
      expect(update, 'nothing is sent again by itself').toHaveBeenCalledTimes(2);
      expect(success).not.toHaveBeenCalled();
      expect(alertOf(state)).toEqual(says('staleOwn', SHOW_SAVED));
      expect(pathsOf(state), 'the rows now say their own').toContain(moved);
      expect(pathsOf(state)).not.toEqual(shown);
      expect(saveButton(state)).toEqual({ asleep: false, waiting: false });

      update.mockResolvedValueOnce(stored);
      await save(state);
      expect(update.mock.lastCall?.[0]).toMatchObject({ version: 2 });
      expect(update.mock.lastCall?.[0].quotationBands.map((one) => one.approvalBand)).toEqual(
        pathsOf(state).map((number) => number || null),
      );
    },
  );

  it.each<[string, (state: Sitting) => Promise<void>]>([
    [
      'the retry too, which sends nothing nobody pressed',
      async (state) => {
        read.mockResolvedValueOnce(OWN);
        press(state, ar('common.retry'));
        await settled();
      },
    ],
    ['a read that comes by itself', async (state) => Promise.resolve(readAgain(state, OWN))],
  ])(
    'is found by %s: the last press is said to be neither saved nor saved over elsewhere',
    async (_name, find) => {
      const state = await lost(null);
      type(state, minimum(3), '5');
      await refusedAsStale(state, null);
      expect(alertOf(state)).toEqual(says('staleUnread', ar('common.retry')));
      await find(state);
      expect(alertOf(state)).toEqual(says('staleOwn', SHOW_SAVED));
      expect(success).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledTimes(2);
      expect(values(state)).toEqual(['6000', '1', '50000', '2', '5']);
      expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
      // Someone else's saved after it is told of by the next press, and not before.
      readAgain(state, policy(3, [band(null, 9)]));
      expect(alertOf(state)).toEqual(says('staleOwn', SHOW_SAVED));
      // Typed back to what was stored, there is nothing left to say or to save.
      type(state, minimum(3), '3');
      expect(alertOf(state)).toBeNull();
      expect(saveButton(state).asleep).toBe(true);
      expect(success).not.toHaveBeenCalled();
    },
  );

  it('has nothing left to say where what it stored was typed back before the retry', async () => {
    const state = await lost(null);
    type(state, minimum(3), '5');
    await refusedAsStale(state, null);
    type(state, minimum(3), '3');
    read.mockResolvedValueOnce(OWN);
    press(state, ar('common.retry'));
    await settled();
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(true);
    expect(success).not.toHaveBeenCalled();
  });

  it.each([
    ['at once', OWN, 1],
    ['by the retry', null, 0],
  ])(
    'pressed again as it was, is found and said once, %s, with nothing sent over it',
    async (_name, answer, said) => {
      const state = await lost(null);
      await refusedAsStale(state, answer);
      drawn(state);
      expect(success).toHaveBeenCalledTimes(said);
      if (answer === null) {
        read.mockResolvedValueOnce(OWN);
        press(state, ar('common.retry'));
        await settled();
      }
      expect(alertOf(state)).toBeNull();
      expect(saveButton(state)).toEqual({ asleep: true, waiting: false });
      expect(success.mock.calls).toEqual([[ar(`${P}.bands.saved`)]]);
      expect(update).toHaveBeenCalledTimes(2);
    },
  );

  it('takes no word of a later press that failed too, which is what is left to save', async () => {
    const state = await lost(null);
    type(state, upTo(1), '7000');
    update.mockRejectedValueOnce(LOST);
    await save(state);
    readAgain(state, OWN);
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    expect(success).not.toHaveBeenCalled();
    expect(values(state)[0]).toBe('7000');
    // The next press goes over the save that was found, with nobody to tell of.
    update.mockResolvedValueOnce(policy(3, [band(7000, 1), band(50_000, 2), band(null, 3)]));
    await save(state);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
    expect(alertOf(state)).toBeNull();
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('takes no word of the press that went over it and failed', async () => {
    const state = await lost(null);
    type(state, upTo(1), '7000');
    const broken = refusal(ErrorCodes.INTERNAL, 500);
    update.mockRejectedValueOnce(STALE).mockRejectedValueOnce(broken);
    read.mockResolvedValueOnce(OWN).mockResolvedValueOnce(OWN);
    await save(state);
    expect(update).toHaveBeenCalledTimes(3);
    expect(alertOf(state)).toEqual({ words: errorMessage(broken, 'ar'), offers: null });
    expect(success).not.toHaveBeenCalled();
    expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
    // The read told that nothing of it was stored: typed back, nothing is left to save.
    type(state, upTo(1), '6000');
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(true);
  });

  it('leaves the press that went over it, lost in its turn, to be found as the reader’s own', async () => {
    const state = await lost(null);
    type(state, upTo(1), '7000');
    update.mockRejectedValueOnce(STALE).mockRejectedValueOnce(LOST);
    const first = waiting(read);
    await save(state);
    // The page holds what that press goes over, read before it was sent.
    readAgain(state, OWN);
    drawn(state);
    first.answer(OWN);
    await settled();
    expect(update).toHaveBeenCalledTimes(3);
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    type(state, upTo(1), '6000');
    expect(saveButton(state).asleep).toBe(false);
    type(state, upTo(1), '7000');
    readAgain(state, policy(3, [band(7000, 1), band(50_000, 2), band(null, 3)]));
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(true);
    expect(success.mock.calls).toEqual([[ar(`${P}.bands.saved`)]]);
  });

  it('is over once the page reads the same policy again: nothing of it was stored', async () => {
    const state = await lost(null);
    readAgain(state, THREE);
    // What was pressed is still to save, so its failure is still said.
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    expect(saveButton(state).asleep).toBe(false);
    type(state, upTo(1), '5000');
    leave(state, upTo(1));
    expect(alertOf(state)).toBeNull();
    expect(saveButton(state).asleep).toBe(true);
    // The same where the old number was typed back before that read.
    const back = await lost(null);
    type(back, upTo(1), '5000');
    leave(back, upTo(1));
    expect(saveButton(back).asleep).toBe(false);
    readAgain(back, THREE);
    expect(alertOf(back)).toBeNull();
    expect(saveButton(back).asleep).toBe(true);
    expect(success).not.toHaveBeenCalled();
  });

  it('is not settled by a policy the page read while it was out, which may be from before it', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    const answer = waiting(update);
    await save(state);
    page.saving = true;
    // The signatures' own save sends the signal, say.
    readAgain(state, THREE);
    drawn(state);
    answer.fail(LOST);
    await settled();
    page.saving = false;
    type(state, upTo(1), '5000');
    leave(state, upTo(1));
    expect(alertOf(state)).toEqual({ words: errorMessage(LOST, 'ar'), offers: null });
    expect(saveButton(state).asleep).toBe(false);
  });

  it('leaves what is typed after a second press alone when its own re-read answers late', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    update.mockRejectedValueOnce(LOST);
    const first = waiting(read);
    await save(state);
    type(state, upTo(1), '7000');
    const second = waiting(update);
    await save(state);
    type(state, upTo(1), '5000');
    leave(state, upTo(1));
    // The server had stored the second press already, which has not been answered yet.
    const stored = policy(2, [band(7000, 1), band(50_000, 2), band(null, 3)]);
    first.answer(stored);
    await settled();
    expect(values(state)[0]).toBe('5000');
    second.answer(stored);
    await settled();
    expect(values(state)[0]).toBe('5000');
    expect(saveButton(state).asleep).toBe(false);
  });

  it('is someone else’s to tell of where they saved over it', async () => {
    const state = await lost(null);
    const theirs = policy(3, [band(8000, 1), band(null, 4)]);
    await refusedAsStale(state, theirs);
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
    expect(success).not.toHaveBeenCalled();
    // The same where they saved over it just before the press that went over it.
    const later = await lost(null);
    type(later, upTo(1), '7000');
    update.mockRejectedValueOnce(STALE);
    read.mockResolvedValueOnce(OWN);
    await refusedAsStale(later, theirs);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 2 }));
    expect(alertOf(later)).toEqual(says('stale', SHOW_SAVED));
    expect(values(later)[0]).toBe('7000');
    update.mockResolvedValueOnce(policy(4, []));
    await save(later);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ version: 3 }));
  });
});

describe('what only a page can show', () => {
  it('brings each press’s banner into view, from the source', () => {
    expect(SOURCE).toContain(
      '<MissingFieldsBanner missing={required.missing} attempt={required.attempt} />',
    );
  });

  it('brings each new refusal into view, from the source', () => {
    expect(SOURCE).toMatch(
      /useEffect\(\(\) => \{\s*if \(failure !== null\) alertRef\.current\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s*\}, \[failure\]\);/u,
    );
    expect(SOURCE).toMatch(/ref=\{alertRef\}\s*role="alert"/u);
  });

  it('gives React each row’s own key, which no markup shows: by its place, the box being typed in is lost', () => {
    expect(SOURCE).toMatch(/<li\s+key=\{row\.key\}\s+data-quotation-band=\{row\.key\}/u);
  });

  it.each([
    ['a save', true, false],
    ['its re-read', false, true],
  ])(
    'leaves the boxes, the bins and Add open while %s is out: what is typed then is kept',
    (_name, saving, rereading) => {
      page.saving = saving;
      const html = drawn({ ...open(THREE), rereading });
      expect(page.boxes.filter((props) => props.disabled === true)).toEqual([]);
      const closed = page.buttons.filter(
        (props) => props.loading === true || props.disabled === true,
      );
      expect(closed.map((props) => props.children)).toEqual([ar('common.save')]);
      // Nor is one of them drawn closed: five boxes, two bins, Add, and Save, which alone waits.
      expect(html.match(/<input\b/gu)).toHaveLength(5);
      expect(html.match(/ disabled=""/gu)).toHaveLength(1);
    },
  );
});
