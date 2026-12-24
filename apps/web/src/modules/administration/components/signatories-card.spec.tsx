// Who signs the purchasing papers (P3 plan §8.3, §9.4), proven against what the card renders: the three
// roles in the order they sign, each with its papers, its title and its name; a title required and a
// name not; only what changed sent; what is in force shown, whoever saved it, and never a copy from
// before the reader's own save; and a save cut short, whose alert is said at once while the policy is
// read again, what was stored no longer counting as a change and what was not still to save.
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
  quotationBands: [{ upTo: null, minimumQuotations: 3, approvalBand: 1, chains: [] }],
  signatories,
});

/** The card's own states, as the presses so far have left them, and the signatures its page read. */
interface Sitting {
  read: AdministrationSignatoryDto[];
  readAt: number;
  held: HeldSignatories;
  failure: unknown;
  tried: boolean;
  attempt: number;
  /** What the card's own effects were last run over. */
  ran: (readonly unknown[] | undefined)[];
}
const open = (read = SIGNATORIES): Sitting => ({
  read,
  readAt: 1,
  held: holdSignatories(read, 1),
  failure: null,
  tried: false,
  attempt: 0,
  ran: [],
});
/** The page read the policy again, the same signatures or others. */
const readAgain = (state: Sitting, signatories: AdministrationSignatoryDto[]): void => {
  state.read = signatories;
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
    element: <SignatoriesCard signatories={state.read} readAt={state.readAt} />,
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

const box = (name: string): Drawn => {
  const found = page.boxes.find((props) => props.id === `signatory-${name}`);
  if (found === undefined) throw new Error(`no box «${name}»`);
  return found;
};
/** Draws the card, and types `value` in this box. */
const type = (state: Sitting, name: string, value: string): void => {
  drawn(state);
  const { onChange, disabled } = box(name);
  if (disabled === true) throw new Error(`«${name}» is closed`);
  (onChange as (event: unknown) => void)({ target: { value } });
};
/** Draws the card, and leaves this box. */
const leave = (state: Sitting, name: string): void => {
  drawn(state);
  (box(name).onBlur as () => void)();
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
  read.mockReset().mockRejectedValue(new Error('no read was asked for'));
  success.mockClear();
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

  it('names the purchase order among the papers of the two who sign it, and what it keeps (P4.W4)', () => {
    for (const [locale, paper, kept] of [
      ['ar', 'أوامر الشراء', 'ويبقى أمر الشراء'],
      ['en', 'purchase orders', 'A purchase order keeps'],
    ] as const) {
      const signs = ADMINISTRATION_SIGNATORY_ROLES.filter((role) =>
        translate(locale, `${P}.signs.${role}`).includes(paper),
      );
      // The affairs manager signs award sheets alone (P4 plan §8.4).
      expect(signs, locale).toEqual(['procurementOfficer', 'procurementManager']);
      expect(translate(locale, `${P}.hint`), locale).toContain(kept);
      // The settings screen says the same of each of them.
      for (const role of ADMINISTRATION_SIGNATORY_ROLES) {
        for (const part of ['Name', 'Title']) {
          const key = `systemAdmin.settings.descriptions.administration.signatory.${role}${part}`;
          expect(translate(locale, key).includes(paper), key).toBe(role !== 'affairsManager');
        }
      }
    }
  });
});

describe('a save', () => {
  it('loses neither of two boxes filled on one drawing, as a browser may fill them', () => {
    const state = open();
    drawn(state);
    const [name, title] = [box('affairsManagerName'), box('affairsManagerTitle')];
    (name.onChange as (event: unknown) => void)({ target: { value: 'اسم ثالث' } });
    (title.onChange as (event: unknown) => void)({ target: { value: 'مدير آخر' } });
    expect(values(state)).toMatchObject({
      affairsManagerName: 'اسم ثالث',
      affairsManagerTitle: 'مدير آخر',
    });
    // A card just opened has nothing to say was saved.
    expect(success).not.toHaveBeenCalled();
  });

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
    readAgain(
      state,
      after({
        procurementOfficer: { name: null },
        affairsManager: { name: 'اسم ثالث' },
      }),
    );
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

  it('that was refused and then undone takes its marks with it', async () => {
    const state = open();
    type(state, 'procurementManagerTitle', '');
    await save(state);
    expect(drawn(state)).toContain('data-missing-fields');
    type(state, 'procurementManagerTitle', 'مدير المشتريات');
    expect(saveButton(state).asleep).toBe(true);
    type(state, 'procurementManagerTitle', '');
    expect(drawn(state)).not.toContain('data-missing-fields');
    await save(state);
    expect(drawn(state)).toContain('data-missing-fields');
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
    readAgain(state, after({ affairsManager: { name: 'اسم ثالث' } }));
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
    readAgain(state, after({ affairsManager: { name: 'اسم ثالث' } }));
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
    readAgain(other, after({ affairsManager: { name: 'اسم ثالث' } }));
    expect(values(other).affairsManagerName).toBe('');
  });
});

describe('the signatures someone else saved', () => {
  it('show in every box the reader has not typed in, and are never sent back', async () => {
    const state = open();
    type(state, 'procurementManagerTitle', 'مدير إدارة المشتريات');
    readAgain(
      state,
      after({
        procurementManager: { name: 'اسم جديد' },
        procurementOfficer: { name: null },
      }),
    );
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

  it('never take the place of what is being typed, also as it passes through the old value', () => {
    const state = open();
    type(state, 'procurementOfficerName', 'اسم أول ');
    readAgain(
      state,
      after({ procurementOfficer: { name: 'اسم جديد' }, procurementManager: { name: 'اسم آخر' } }),
    );
    // The space before the next word is no change yet, and only the other boxes follow.
    expect(values(state)).toMatchObject({
      procurementOfficerName: 'اسم أول ',
      procurementManagerName: 'اسم آخر',
    });
    expect(saveButton(state).asleep).toBe(true);
    type(state, 'procurementOfficerName', 'اسم أول معدل');
    leave(state, 'procurementOfficerName');
    expect(values(state).procurementOfficerName).toBe('اسم أول معدل');
    expect(saveButton(state).asleep).toBe(false);
  });

  it('wait for a box whose text was put back over itself, for more may follow', () => {
    const state = open();
    drawn(state);
    (box('procurementOfficerName').onInput as () => void)();
    readAgain(state, after({ procurementOfficer: { name: 'اسم جديد' } }));
    expect(values(state).procurementOfficerName).toBe('اسم أول');
    expect(saveButton(state).asleep).toBe(true);
    leave(state, 'procurementOfficerName');
    expect(values(state).procurementOfficerName).toBe('اسم جديد');
  });

  it('show in the box being typed in once it is left, with nothing typed after all', () => {
    const state = open();
    type(state, 'procurementOfficerName', 'اسم أول ');
    readAgain(state, after({ procurementOfficer: { name: 'اسم جديد' } }));
    expect(values(state).procurementOfficerName).toBe('اسم أول ');
    leave(state, 'procurementOfficerName');
    expect(values(state).procurementOfficerName).toBe('اسم جديد');
    expect(saveButton(state).asleep).toBe(true);
  });

  it('are what the typing after them is judged against: the old value typed back is a change', async () => {
    const state = open();
    readAgain(state, after({ procurementOfficer: { name: 'اسم جديد' } }));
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
    readAgain(state, after({ affairsManager: { name: 'اسم رابع' } }));
    expect(values(state).affairsManagerName).toBe('اسم ثالث');
    land();
    await settled();
    page.saving = false;
    // Whether that read was from before this save or after it, the one that follows the answer says.
    expect(values(state).affairsManagerName).toBe('اسم ثالث');
    readAgain(state, state.read);
    expect(values(state).affairsManagerName).toBe('اسم رابع');
    expect(saveButton(state).asleep).toBe(true);
  });

  it('never gives way to a copy from before the reader’s own save, whatever is read after it', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockResolvedValueOnce(undefined);
    await save(state);
    // A slip, put right while the first save's own re-read is still out: it answers under the second.
    type(state, 'affairsManagerName', 'اسم ثالث معدل');
    let land = (): void => undefined;
    update.mockImplementationOnce(() => new Promise((resolve) => (land = () => resolve())));
    await save(state);
    page.saving = true;
    readAgain(state, after({ affairsManager: { name: 'اسم ثالث' } }));
    expect(values(state).affairsManagerName).toBe('اسم ثالث معدل');
    land();
    await settled();
    page.saving = false;
    // Where the read after it fails, the page keeps that copy, and it is still no news.
    expect(values(state).affairsManagerName).toBe('اسم ثالث معدل');
    expect(saveButton(state).asleep).toBe(true);
  });

  it.each([
    ['at once', false],
    ['after its own re-read had failed', true],
  ])(
    'show over the reader’s own save where they put the old value back, read %s',
    async (_name, late) => {
      const state = open();
      type(state, 'procurementOfficerName', 'اسم رابع');
      update.mockResolvedValueOnce(undefined);
      await save(state);
      if (late) expect(values(state).procurementOfficerName).toBe('اسم رابع');
      // The same values as the page still held, and read after the save: they are what is in force.
      readAgain(state, SIGNATORIES);
      expect(values(state).procurementOfficerName).toBe('اسم أول');
      expect(saveButton(state).asleep).toBe(true);
      // The saver sees it, and may save theirs again.
      type(state, 'procurementOfficerName', 'اسم رابع');
      expect(saveButton(state).asleep).toBe(false);
    },
  );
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
    readAgain(state, stored);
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
    readAgain(state, stored);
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
    readAgain(state, after({ procurementOfficer: { name: 'اسم رابع' } }));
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
    // They are the words of that press, and gone while the next one is out.
    update.mockImplementationOnce(() => new Promise(() => undefined));
    await save(state);
    expect(alertOf(state)).toBeNull();
  });

  it('is said whatever is typed, and the old value typed back is to save, until the policy is read', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    await save(state);
    type(state, 'affairsManagerName', 'اسم آخر');
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    // The name that was sent may be in force: the page does not look as if it was never saved.
    type(state, 'affairsManagerName', '');
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    update.mockRejectedValueOnce(INTERNAL);
    await save(state);
    expect(update).toHaveBeenLastCalledWith({
      signatories: [{ role: 'affairsManager', name: '' }],
    });
    // A read that says nothing of it was stored leaves nothing to save, and nothing to say.
    readAgain(state, SIGNATORIES);
    expect(saveButton(state).asleep).toBe(true);
    expect(alertOf(state)).toBeNull();
    // From then on typing back is all it takes.
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    await save(state);
    readAgain(state, SIGNATORIES);
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    type(state, 'affairsManagerName', '');
    expect(alertOf(state)).toBeNull();
    expect(success).not.toHaveBeenCalled();
  });

  it('is not settled by a read that came while it was out, which may be from before it', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    let refuse = (): void => undefined;
    update.mockImplementationOnce(
      () => new Promise((_, reject) => (refuse = () => reject(INTERNAL))),
    );
    await save(state);
    page.saving = true;
    type(state, 'affairsManagerName', '');
    readAgain(state, SIGNATORIES);
    drawn(state);
    refuse();
    await settled();
    page.saving = false;
    // The read after it failed too, so the name that was sent may be the one in force.
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    expect(saveButton(state).asleep).toBe(false);
  });

  it('is said to be saved where a read finds that it had stored all of it', async () => {
    const state = open();
    type(state, 'affairsManagerName', 'اسم ثالث');
    update.mockRejectedValueOnce(INTERNAL);
    await save(state);
    const stored = after({ affairsManager: { name: 'اسم ثالث' } });
    // Also with something else typed since, which is then still to save.
    type(state, 'procurementOfficerName', 'اسم رابع');
    readAgain(state, stored);
    expect(alertOf(state)).toBeNull();
    expect(success.mock.calls).toEqual([[ar(`${P}.saved`)]]);
    expect(saveButton(state).asleep).toBe(false);
    readAgain(state, stored);
    drawn(state);
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('keeps the reader’s own in its box where someone else saved the same one', async () => {
    const state = open();
    type(state, 'procurementOfficerName', 'اسم رابع');
    update.mockRejectedValueOnce(INTERNAL);
    await save(state);
    readAgain(state, after({ procurementOfficer: { name: 'اسم جديد' } }));
    expect(values(state).procurementOfficerName).toBe('اسم رابع');
    expect(alertOf(state)).toBe(errorMessage(INTERNAL, 'ar'));
    expect(saveButton(state).asleep).toBe(false);
  });

  it.each([
    ['was never read again', false],
    ['was read again, with nothing stored', true],
  ])(
    'and was undone leaves the box to someone else’s name, which is not sent back: the policy %s',
    async (_name, readFirst) => {
      const state = open();
      type(state, 'affairsManagerName', 'اسم ثالث');
      update.mockRejectedValueOnce(INTERNAL);
      await save(state);
      if (readFirst) readAgain(state, SIGNATORIES);
      type(state, 'affairsManagerName', '');
      leave(state, 'affairsManagerName');
      readAgain(state, after({ affairsManager: { name: 'اسم جديد' } }));
      expect(values(state).affairsManagerName).toBe('اسم جديد');
      expect(saveButton(state).asleep).toBe(true);
      expect(alertOf(state)).toBeNull();
      type(state, 'procurementManagerName', 'اسم آخر');
      update.mockResolvedValueOnce(undefined);
      await save(state);
      expect(update).toHaveBeenLastCalledWith({
        signatories: [{ role: 'procurementManager', name: 'اسم آخر' }],
      });
    },
  );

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
