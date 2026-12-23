// The value bands' card (P3 plan §9.4), proven against what it renders: the default policy and
// several bands, each box and bin named by its row; Save asleep while nothing would change, and a
// press over a missing or wrong value named and not sent; each wrong value marked on its own row, when
// typing on cannot cure it or a press was refused; and the bands of two people — a stale save that says
// nothing until the policy is read again, the reader's bands kept whole over the newer policy, what is
// typed while a save or that read is out kept too, and each row still itself through all of it.
//
// The suite runs in node with no DOM, so nothing is typed or clicked in a page. The boxes and the
// buttons are watched, and React's `useState` replaced by one that keeps the card's states in `state`:
// a case draws the card, presses what it drew — types in a box, runs a button's click or the form's
// submit — and draws it again over what that left. An effect whose inputs moved between two drawings
// is run between them, as the page would.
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
  type AdministrationProcurementPolicyDto,
  type AdministrationQuotationBand,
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

const band = (upTo: number | null, minimumQuotations: number): AdministrationQuotationBand => ({
  upTo,
  minimumQuotations,
});
const policy = (
  version: number,
  quotationBands: AdministrationQuotationBand[],
): AdministrationProcurementPolicyDto => ({ version, quotationBands, signatories: [] });

const THREE = policy(1, [band(5000, 1), band(50_000, 2), band(null, 3)]);
/** What someone else saved since: another first limit, and one minimum more. */
const THEIRS = policy(2, [band(8000, 1), band(50_000, 2), band(null, 4)]);

/** The card's own states, as the presses so far have left them, and the policy its page read. */
interface Sitting {
  read: AdministrationProcurementPolicyDto;
  held: HeldBands;
  failure: { error: unknown; version: number } | null;
  rereading: boolean;
  tried: boolean;
  attempt: number;
}
const open = (read: AdministrationProcurementPolicyDto): Sitting => ({
  read,
  held: holdBands(read),
  failure: null,
  rereading: false,
  tried: false,
  attempt: 0,
});

/** The card drawn over `state`, which every press on this drawing then changes. */
const drawn = (state: Sitting): string => {
  const before = page.effects.slice(0, 2).map(({ inputs }) => inputs);
  const seeded = (key: Exclude<keyof Sitting, 'read'>, initial: (start: unknown) => boolean) => ({
    when: initial,
    value: state[key],
    set: (change: unknown): void => {
      Object.assign(state, {
        [key]:
          typeof change === 'function' ? (change as (was: unknown) => unknown)(state[key]) : change,
      });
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
    element: <QuotationBandsCard policy={state.read} />,
    route: '/',
    path: '/',
    keys: ['administrationProcurementPolicy.manage'],
  });
  expect(page.seeds, 'a state of the card’s that no hook asked for').toEqual([]);
  // The card's own effects are the first two of a drawing: the alert's, and the required fields'.
  const [, marks] = page.effects;
  if (before[1] !== undefined && before[1][0] !== marks?.inputs?.[0]) {
    marks?.effect();
    return drawn(state);
  }
  return html;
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
  const { money, onChange } = box(name);
  (onChange as (typed: unknown) => void)(money === true ? value : { target: { value } });
};
const button = (name: string): Drawn => {
  const found = page.buttons.find((props) => [props['aria-label'], props.children].includes(name));
  if (found === undefined) throw new Error(`no button «${name}»`);
  return found;
};
/** Draws the card, and presses the button of this name. */
const press = (state: Sitting, name: string): void => {
  drawn(state);
  (button(name).onClick as () => void)();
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
  read.mockReset();
  success.mockClear();
  page.effects = [];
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

describe('Save', async () => {
  it('sleeps until something would change, and again once it is typed back', () => {
    const state = open(THREE);
    expect(saveButton(state).asleep).toBe(true);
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
    // The signal of this very save re-reads the policy before its answer is in.
    const saved = policy(2, [band(6000, 1), band(50_000, 2), band(null, 3)]);
    state.read = saved;
    expect(values(state)[0]).toBe('5000');
    answer.answer(saved);
    await settled();
    page.saving = false;
    expect(values(state)[0]).toBe('5000');
    expect(saveButton(state).asleep).toBe(false);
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
    state.read = THEIRS;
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
    typed.read = THEIRS;
    expect(values(typed)).toEqual(['6000', '1', '50000', '2', '3']);
    const same = open(THREE);
    same.read = policy(1, [band(null, 9)]);
    expect(values(same)).toEqual(['5000', '1', '50000', '2', '3']);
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
    state.read = THEIRS;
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

  it('that is read by itself after all ends that sentence, the reader’s bands still whole', async () => {
    const state = open(THREE);
    type(state, upTo(1), '6000');
    await refusedAsStale(state, null);
    // The connection is back, or someone's signal came in: the page read the policy again.
    state.read = THEIRS;
    expect(alertOf(state)).toEqual(says('stale', SHOW_SAVED));
    expect(values(state)).toEqual(['6000', '1', '50000', '2', '3']);
    // One saved after that is a new one: the next Save is refused for it, and says so.
    state.read = policy(3, [band(null, 9)]);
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
    '%s is said in its own words, the typing kept and nothing read again',
    async (_name, error) => {
      const state = open(THREE);
      type(state, upTo(1), '6000');
      update.mockRejectedValueOnce(error);
      await save(state);
      expect(alertOf(state)).toEqual({ words: errorMessage(error, 'ar'), offers: null });
      expect(read).not.toHaveBeenCalled();
      expect(values(state)[0]).toBe('6000');
      expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
      // Typing on leaves it: only the next press can say whether that was enough. Typed back, there
      // is no press left to make.
      type(state, upTo(1), '7000');
      expect(alertOf(state)).not.toBeNull();
      type(state, upTo(1), '5000');
      expect(alertOf(state)).toBeNull();
    },
  );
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

  it('leaves the boxes, the bins and Add open while a save is out: what is typed then is kept', () => {
    page.saving = true;
    drawn(open(THREE));
    expect(page.boxes.filter((props) => props.disabled === true)).toEqual([]);
    expect(
      page.buttons.filter((props) => props.loading === true).map((props) => props.children),
    ).toEqual([ar('common.save')]);
    expect(button(ar(`${P}.bands.add`)).disabled).toBe(false);
  });
});
