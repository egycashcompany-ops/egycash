// Who signs the purchasing papers (P3 plan §8.3, §9.4), proven against what the card renders: the three
// roles in the order they sign, each with its papers, its title and its name; a title required and a
// name not; only what changed sent; and a save cut short, whose alert is said at once while the policy
// is read again, what was stored no longer counting as a change and what was not still to save.
//
// The suite runs in node with no DOM: the card is drawn, what it drew is pressed, and it is drawn again
// over what that left, as the bands' card's spec does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as FormModule from '../../../shared/ui/form';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as PolicyQueries from '../api/procurement-policy-queries';
import {
  ADMINISTRATION_SIGNATORY_ROLES,
  ErrorCodes,
  type AdministrationProcurementPolicyDto,
  type AdministrationSignatoryDto,
  type AdministrationSignatoryRole,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as policyApi from '../api/procurement-policy-api';
import { holdSignatories, type HeldSignatories } from '../lib/procurement-policy-form';
import { SignatoriesCard } from './SignatoriesCard';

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
      page.boxes.push(props);
      return createElement(Watched as 'input', { ...props, ref } as never);
    }),
    Form: (props: Parameters<typeof actual.Form>[0]) => {
      page.submit = props.onSubmit;
      return actual.Form(props);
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
  updateSignatories: vi.fn(),
}));
vi.mock('../api/procurement-policy-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof PolicyQueries>();
  return {
    ...actual,
    useSaveSignatories: () => {
      const write = actual.useSaveSignatories();
      return { ...write, mutateAsync: write.mutateAsync, isPending: page.saving };
    },
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'SignatoriesCard.tsx'), 'utf8');
const P = 'administration.procurementPolicy.signatories';

const SIGNATORIES: AdministrationSignatoryDto[] = [
  { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: 'اسم أول' },
  { role: 'procurementManager', title: 'مدير المشتريات', name: 'اسم ثان' },
  { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
];
const after = (
  changes: Partial<Record<AdministrationSignatoryRole, Partial<AdministrationSignatoryDto>>>,
): AdministrationSignatoryDto[] => SIGNATORIES.map((one) => ({ ...one, ...changes[one.role] }));
const policyWith = (
  signatories: AdministrationSignatoryDto[],
): AdministrationProcurementPolicyDto => ({
  version: 1,
  quotationBands: [{ upTo: null, minimumQuotations: 3 }],
  signatories,
});

/** The card's own states, as the presses so far have left them, and the signatures its page read. */
interface Sitting {
  read: AdministrationSignatoryDto[];
  held: HeldSignatories;
  failure: unknown;
  tried: boolean;
  attempt: number;
}
const open = (read = SIGNATORIES): Sitting => ({
  read,
  held: holdSignatories(read),
  failure: null,
  tried: false,
  attempt: 0,
});

/** The card drawn over `state`, which every press on this drawing then changes. */
const drawn = (state: Sitting): string => {
  const before = page.effects[1]?.inputs;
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
  page.seeds = [
    seeded('held', (initial) => typeof initial === 'function'),
    seeded('failure', (initial) => initial === null),
    seeded('tried', (initial) => initial === false),
    seeded('attempt', (initial) => initial === 0),
  ];
  page.boxes = [];
  page.buttons = [];
  page.effects = [];
  const html = renderScreen({
    element: <SignatoriesCard signatories={state.read} />,
    route: '/',
    path: '/',
    keys: ['administrationProcurementPolicy.manage'],
  });
  expect(page.seeds, 'a state of the card’s that no hook asked for').toEqual([]);
  // The card's own effects are the first two of a drawing: the alert's, and the required fields',
  // which runs once a save that landed starts the form clean.
  const marks = page.effects[1];
  if (before !== undefined && before[0] !== marks?.inputs?.[0]) {
    marks?.effect();
    return drawn(state);
  }
  return html;
};

const box = (name: string): Drawn => {
  const found = page.boxes.find((props) => props.id === `signatory-${name}`);
  if (found === undefined) throw new Error(`no box «${name}»`);
  return found;
};
/** Draws the card, and types `value` in this box. */
const type = (state: Sitting, name: string, value: string): void => {
  drawn(state);
  (box(name).onChange as (event: unknown) => void)({ target: { value } });
};
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const saveButton = (state: Sitting): { asleep: boolean; waiting: boolean } => {
  drawn(state);
  const button = page.buttons.find((props) => props.type === 'submit');
  return { asleep: button?.disabled === true, waiting: button?.loading === true };
};
/** Draws the card, presses Save, and lets what the press sends leave. */
const save = async (state: Sitting): Promise<void> => {
  expect(saveButton(state).asleep, 'Save is asleep').toBe(false);
  page.submit?.();
  await settled();
};
const values = (state: Sitting): Record<string, unknown> => {
  drawn(state);
  return Object.fromEntries(
    page.boxes.map(({ id, value }) => [String(id).replace('signatory-', ''), value]),
  );
};
const alertOf = (state: Sitting): string | null =>
  /data-administration-refusal="" class="[^"]*">([^<]*)<\/p>/u.exec(drawn(state))?.[1] ?? null;

const blocks = (html: string): { role: string; markup: string }[] =>
  [...html.matchAll(/<section data-signatory="([^"]+)"[\s\S]*?<\/section>/gu)].map((m) => ({
    role: m[1] ?? '',
    markup: m[0],
  }));

const update = vi.mocked(policyApi.updateSignatories);
const read = vi.mocked(policyApi.getProcurementPolicy);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const INTERNAL = new ApiError(ErrorCodes.INTERNAL, 'server english', 500);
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

describe('who signs', () => {
  it('is three blocks in the order they sign, whatever order they were answered in', () => {
    const html = drawn(open([...SIGNATORIES].reverse()));
    expect(html).toContain(ar(`${P}.title`));
    const found = blocks(html);
    expect(found.map(({ role }) => role)).toEqual([...ADMINISTRATION_SIGNATORY_ROLES]);
    for (const { role, markup } of found) {
      // The block is named by its role, which stays when its title is changed.
      expect(markup).toContain(`aria-labelledby="signatory-${role}"`);
      expect(markup).toMatch(
        new RegExp(`<h4 id="signatory-${role}"[^>]*>${ar(`${P}.roles.${role}`)}<`, 'u'),
      );
      expect(markup).toContain(ar(`${P}.signs.${role}`));
      for (const part of ['title', 'name'] as const) {
        const label = new RegExp(
          `<label for="signatory-${role}${part === 'title' ? 'Title' : 'Name'}"[^>]*>${ar(`${P}.fields.${part}`)}<`,
          'u',
        );
        expect(markup).toMatch(label);
      }
    }
  });

  it('is a title and a name each, in Arabic’s direction and no longer than the settings take', () => {
    const state = open();
    expect(values(state)).toEqual({
      procurementOfficerTitle: 'مسؤول المشتريات',
      procurementOfficerName: 'اسم أول',
      procurementManagerTitle: 'مدير المشتريات',
      procurementManagerName: 'اسم ثان',
      affairsManagerTitle: 'مدير الشئون الإدارية',
      affairsManagerName: '',
    });
    const html = drawn(state);
    const inputs = html.match(/<input\b[^>]*>/gu) ?? [];
    expect(inputs).toHaveLength(6);
    for (const input of inputs) {
      expect(input).toContain('dir="rtl"');
      expect(input).toMatch(/maxlength="160"/iu);
      // Any script may sign: a name is not held to Arabic letters.
      expect(input).not.toContain('data-input-rule');
    }
  });

  it('asks for the three titles and no name, and says once what a blank name prints', () => {
    const html = drawn(open());
    expect(html.match(/<span class="text-red-500"> \*<\/span>/gu)).toHaveLength(3);
    const required = [...html.matchAll(/<label for="([^"]+)"[^>]*>[^<]*<span/gu)].map((m) => m[1]);
    expect(required).toEqual(
      ADMINISTRATION_SIGNATORY_ROLES.map((role) => `signatory-${role}Title`),
    );
    const note = translate('ar', `${P}.hint`);
    expect(html.split(note)).toHaveLength(2);
    // Said whole in both languages: the blank line, and what an RFQ already issued keeps.
    expect(note).toContain('سطر خالٍ');
    expect(note).toContain('وطلب العروض الذي صدر');
    expect(translate('en', `${P}.hint`)).toContain('already issued');
  });
});

describe('a save', () => {
  it('sleeps until a box would change what is stored', () => {
    const state = open();
    expect(saveButton(state).asleep).toBe(true);
    type(state, 'procurementOfficerName', 'اسم أول ');
    expect(saveButton(state).asleep).toBe(true);
    type(state, 'procurementOfficerName', '');
    expect(saveButton(state).asleep).toBe(false);
  });

  it('sends only what changed, says so, and goes quiet once the policy is read', async () => {
    const state = open();
    type(state, 'procurementOfficerName', '');
    type(state, 'affairsManagerName', ' اسم ثالث ');
    update.mockResolvedValueOnce(undefined);
    await save(state);
    expect(update).toHaveBeenCalledWith({
      signatories: [
        { role: 'procurementOfficer', name: '' },
        { role: 'affairsManager', name: 'اسم ثالث' },
      ],
    });
    expect(success).toHaveBeenCalledWith(ar(`${P}.saved`));
    // The boxes hold what was sent, also while the page still holds the names from before.
    expect(values(state)).toMatchObject({
      procurementOfficerName: '',
      affairsManagerName: 'اسم ثالث',
    });
    state.read = after({
      procurementOfficer: { name: null },
      affairsManager: { name: 'اسم ثالث' },
    });
    expect(saveButton(state)).toEqual({ asleep: true, waiting: false });
    expect(values(state)).toMatchObject({
      procurementOfficerName: '',
      affairsManagerName: 'اسم ثالث',
    });
  });

  it('over an emptied title names it by its role, and sends nothing', async () => {
    const state = open();
    type(state, 'procurementManagerTitle', ' ');
    expect(drawn(state)).not.toContain('data-field-missing');
    await save(state);
    const html = drawn(state);
    expect(update).not.toHaveBeenCalled();
    const banner = /data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '';
    expect(text(banner)).toContain(
      ar(`${P}.titleOf`, { role: ar(`${P}.roles.procurementManager`) }),
    );
    expect(text(banner)).not.toContain(
      ar(`${P}.titleOf`, { role: ar(`${P}.roles.affairsManager`) }),
    );
    const marked = blocks(html).filter(({ markup }) =>
      markup.includes('data-field-missing="true"'),
    );
    expect(marked.map(({ role }) => role)).toEqual(['procurementManager']);
    // One that lands takes the marks away: the next emptied title waits for its own press.
    type(state, 'procurementManagerTitle', 'مدير إدارة المشتريات');
    update.mockResolvedValueOnce(undefined);
    await save(state);
    type(state, 'procurementManagerTitle', '');
    expect(drawn(state)).not.toContain('data-field-missing');
  });

  it('keeps what is typed while it is out, also what is typed back', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    let land = (): void => undefined;
    update.mockImplementationOnce(() => new Promise((resolve) => (land = () => resolve())));
    await save(state);
    page.saving = true;
    expect(saveButton(state).waiting).toBe(true);
    expect(page.boxes.filter((props) => props.disabled === true)).toEqual([]);
    type(state, 'affairsManagerName', '');
    type(state, 'procurementOfficerName', 'اسم آخر');
    // The signal of this very save re-reads the policy before its answer is in.
    state.read = after({ affairsManager: { name: 'اسم ثالث' } });
    expect(values(state).affairsManagerName).toBe('');
    land();
    await settled();
    page.saving = false;
    expect(values(state)).toMatchObject({
      affairsManagerName: '',
      procurementOfficerName: 'اسم آخر',
    });
    update.mockResolvedValueOnce(undefined);
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      signatories: [
        { role: 'procurementOfficer', name: 'اسم آخر' },
        { role: 'affairsManager', name: '' },
      ],
    });
  });

  it('is judged as stored from its answer on, though the page still holds the names from before', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    let land = (): void => undefined;
    update.mockImplementationOnce(() => new Promise((resolve) => (land = () => resolve())));
    await save(state);
    page.saving = true;
    type(state, 'affairsManagerName', '');
    land();
    await settled();
    page.saving = false;
    // The answer is in and its re-read is not: the page is drawn over the old names once more.
    expect(values(state).affairsManagerName).toBe('');
    expect(saveButton(state).asleep).toBe(false);
    state.read = after({ affairsManager: { name: 'اسم ثالث' } });
    expect(values(state).affairsManagerName).toBe('');
    // Nothing typed back: Save sleeps at once, and what is typed then is a change over what was sent.
    const other = open();
    type(other, 'affairsManagerName', 'اسم ثالث');
    update.mockResolvedValueOnce(undefined);
    await save(other);
    expect(saveButton(other)).toEqual({ asleep: true, waiting: false });
    expect(values(other).affairsManagerName).toBe('اسم ثالث');
    type(other, 'affairsManagerName', '');
    expect(saveButton(other).asleep).toBe(false);
    other.read = after({ affairsManager: { name: 'اسم ثالث' } });
    expect(values(other).affairsManagerName).toBe('');
  });
});

describe('the signatures someone else saved', () => {
  it('show in every box the reader has not typed in, and are never sent back', async () => {
    const state = open();
    type(state, 'procurementManagerTitle', 'مدير إدارة المشتريات');
    state.read = after({
      procurementManager: { name: 'اسم جديد' },
      procurementOfficer: { name: null },
    });
    expect(values(state)).toMatchObject({
      procurementManagerTitle: 'مدير إدارة المشتريات',
      procurementManagerName: 'اسم جديد',
      procurementOfficerName: '',
    });
    update.mockResolvedValueOnce(undefined);
    await save(state);
    expect(update).toHaveBeenCalledWith({
      signatories: [{ role: 'procurementManager', title: 'مدير إدارة المشتريات' }],
    });
  });

  it('are what the typing after them is judged against: the old value typed back is a change', async () => {
    const state = open();
    state.read = after({ procurementOfficer: { name: 'اسم جديد' } });
    expect(values(state).procurementOfficerName).toBe('اسم جديد');
    type(state, 'procurementOfficerName', 'اسم أول');
    expect(values(state).procurementOfficerName).toBe('اسم أول');
    update.mockResolvedValueOnce(undefined);
    await save(state);
    expect(update).toHaveBeenCalledWith({
      signatories: [{ role: 'procurementOfficer', name: 'اسم أول' }],
    });
  });

  it('show over a save that landed before theirs, also when they are read before its answer', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    let land = (): void => undefined;
    update.mockImplementationOnce(() => new Promise((resolve) => (land = () => resolve())));
    await save(state);
    page.saving = true;
    state.read = after({ affairsManager: { name: 'اسم رابع' } });
    expect(values(state).affairsManagerName).toBe('اسم ثالث');
    land();
    await settled();
    page.saving = false;
    expect(values(state).affairsManagerName).toBe('اسم رابع');
    expect(saveButton(state).asleep).toBe(true);
  });
});

describe('a save that failed', () => {
  it.each([
    ['cut short', INTERNAL],
    ['refused at one branch', new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403)],
  ])(
    '%s is said at once in its own words, before the policy is read again',
    async (_name, error) => {
      const state = open();
      type(state, 'affairsManagerName', 'اسم ثالث');
      update.mockRejectedValueOnce(error);
      read.mockImplementationOnce(() => new Promise(() => undefined));
      await save(state);
      expect(read).toHaveBeenCalledTimes(1);
      expect(alertOf(state)).toBe(errorMessage(error, 'ar'));
      expect(success).not.toHaveBeenCalled();
      // The read holds nothing back: the boxes keep what was typed, and Save may be pressed again.
      expect(values(state).affairsManagerName).toBe('اسم ثالث');
      expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
    },
  );

  it('leaves to save only what it had not stored', async () => {
    const state = open();
    type(state, 'procurementOfficerName', 'اسم رابع');
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    const stored = after({ procurementOfficer: { name: 'اسم رابع' } });
    read.mockResolvedValueOnce(policyWith(stored));
    await save(state);
    state.read = stored;
    expect(values(state)).toMatchObject({
      procurementOfficerName: 'اسم رابع',
      affairsManagerName: 'اسم ثالث',
    });
    update.mockResolvedValueOnce(undefined);
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      signatories: [{ role: 'affairsManager', name: 'اسم ثالث' }],
    });
    expect(alertOf(state)).toBeNull();
  });

  it('keeps what was typed back while it was out, over what it had stored', async () => {
    const state = open();
    type(state, 'procurementOfficerName', 'اسم رابع');
    let refuse = (): void => undefined;
    update.mockImplementationOnce(
      () => new Promise((_, reject) => (refuse = () => reject(INTERNAL))),
    );
    const stored = after({ procurementOfficer: { name: 'اسم رابع' } });
    read.mockResolvedValueOnce(policyWith(stored));
    await save(state);
    page.saving = true;
    type(state, 'procurementOfficerName', 'اسم أول');
    refuse();
    await settled();
    page.saving = false;
    // The refusal is drawn over the names from before, and so is what is typed until the read answers.
    expect(values(state).procurementOfficerName).toBe('اسم أول');
    state.read = stored;
    expect(values(state).procurementOfficerName).toBe('اسم أول');
    update.mockResolvedValueOnce(undefined);
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      signatories: [{ role: 'procurementOfficer', name: 'اسم أول' }],
    });
  });

  it('keeps what is typed back while the read after it is out', async () => {
    const state = open();
    type(state, 'procurementOfficerName', 'اسم رابع');
    update.mockRejectedValueOnce(INTERNAL);
    read.mockImplementationOnce(() => new Promise(() => undefined));
    await save(state);
    type(state, 'procurementOfficerName', 'اسم أول');
    expect(values(state).procurementOfficerName).toBe('اسم أول');
    state.read = after({ procurementOfficer: { name: 'اسم رابع' } });
    expect(values(state).procurementOfficerName).toBe('اسم أول');
    expect(saveButton(state).asleep).toBe(false);
  });

  it('keeps its own words, the typing and an awake Save when the read fails too', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    read.mockRejectedValueOnce(new Error('the read’s own'));
    // A rejection nobody caught would fail this suite.
    await save(state);
    await settled();
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    expect(values(state).affairsManagerName).toBe('اسم ثالث');
    expect(saveButton(state)).toEqual({ asleep: false, waiting: false });
  });

  it('is said no more once nothing of it is left to save', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    read.mockRejectedValueOnce(INTERNAL);
    await save(state);
    type(state, 'affairsManagerName', 'اسم آخر');
    expect(alertOf(state)).not.toBeNull();
    type(state, 'affairsManagerName', '');
    expect(alertOf(state)).toBeNull();
    // Or once it turns out to have stored all of it, and the reader goes on to something else.
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    read.mockRejectedValueOnce(INTERNAL);
    await save(state);
    state.read = after({ affairsManager: { name: 'اسم ثالث' } });
    expect(saveButton(state).asleep).toBe(true);
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    type(state, 'procurementOfficerName', 'اسم رابع');
    expect(alertOf(state)).toBeNull();
  });

  it('is brought into view, as each press’s banner is, from the source', () => {
    expect(SOURCE).toContain(
      '<MissingFieldsBanner missing={required.missing} attempt={required.attempt} />',
    );
    expect(SOURCE).toMatch(
      /useEffect\(\(\) => \{\s*if \(failure !== null\) alertRef\.current\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s*\}, \[failure\]\);/u,
    );
    expect(SOURCE).toMatch(/ref=\{alertRef\}\s*role="alert"/u);
  });
});
