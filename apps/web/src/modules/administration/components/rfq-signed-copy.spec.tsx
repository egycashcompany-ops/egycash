// The signed award sheet on an RFQ's record (P3.W2), proven against what it draws: absent before the
// award; what is filed and its scan state, whoever reads it; the acts the server's one `signedCopy` act
// gates, disabled with its reason; one dialog for a first filing and for another in its place, one call
// for both; and the removal, which asks no reason. Each write sends the version the record now has, says
// a refusal in its own box, says nothing of a record that moved until it has been read again, and closes
// once there is nothing left to do it to. A focus left nowhere goes to the button that files.
//
// The suite runs in node with no DOM. The states and the refs of the card's own components are kept from
// one drawing to the next, and their effects run when what they watch has changed; the buttons, the
// frame and the picker are watched. A case runs what the last drawing drew, and draws the card again.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import {
  ADMINISTRATION_SIGNED_PAPER_MIMES,
  ErrorCodes,
  type AdministrationAvailableActionDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as rfqsApi from '../api/rfqs-api';
import { act } from '../purchase-request-fixtures';
import { awardedRfq, rfqDetail, signedCopy } from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { RfqSignedCopy, signedCopyFocus } from './SignedCopyCard';

const doc = vi.hoisted(() => ({ body: { is: 'body' }, activeElement: null as unknown }));
(globalThis as Record<string, unknown>).document = doc;
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  dirty: false,
  watched: {} as Record<string, readonly unknown[]>,
  due: [] as (() => unknown)[],
  buttons: [] as Record<string, unknown>[],
  picker: null as Record<string, unknown> | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const callerOf = (hook: string): string =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] ?? '';
  const KEPT = [
    'SignedCopyCard',
    'FileSignedCopyDialog',
    'RemoveSignedCopyDialog',
    'useRefusedPress',
    'useRequiredFields',
  ];
  const slot = (key: string, initial: unknown): [unknown[], number] => {
    const held = (page.held[key] ??= []);
    const at = page.asked[key] ?? 0;
    page.asked[key] = at + 1;
    if (at === held.length) held.push(initial);
    return [held, at];
  };
  return {
    ...actual,
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const [held, at] = slot(caller, initial);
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
    useRef: (initial: unknown) => {
      const caller = callerOf('useRef');
      if (!['SignedCopyCard', 'useRefusedPress'].includes(caller)) return actual.useRef(initial);
      const [held, at] = slot(`${caller}:refs`, { current: initial });
      return held[at];
    },
    useEffect: (effect: () => unknown, watched: readonly unknown[] = []) => {
      const caller = callerOf('useEffect');
      if (![...KEPT, 'useClosedWhenActGone'].includes(caller)) return;
      const at = page.asked[`${caller}:effects`] ?? 0;
      page.asked[`${caller}:effects`] = at + 1;
      const key = `${caller}#${String(at)}`;
      const before = page.watched[key];
      if (before?.every((one, index) => Object.is(one, watched[index])) === true) return;
      page.watched[key] = watched;
      page.due.push(effect);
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
vi.mock('../../../shared/ui/FileUpload', async () => {
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    FileUpload: (props: Record<string, unknown>) => {
      page.picker = props;
      return createElement('div', { 'data-picker': '' });
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  fetchRfqSignedCopy: vi.fn(),
  fileRfqSignedCopy: vi.fn(),
  removeRfqSignedCopy: vi.fn(),
}));

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'SignedCopyCard.tsx'),
  'utf8',
);
const R = 'administration.rfqs';
const P = `${R}.signedCopy`;
const FILES = 'administration.purchaseRequests.attachments';
const AWARD = 'administrationRfq.award';
const file = vi.mocked(rfqsApi.fileRfqSignedCopy);
const remove = vi.mocked(rfqsApi.removeRfqSignedCopy);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const onRefused = vi.fn();

const MAY = [act('signedCopy', AWARD)];
const MAY_NOT: AdministrationAvailableActionDto[] = [
  { ...act('signedCopy', AWARD), enabled: false, reason: 'outOfReach' },
];
const PAPER = { name: 'signed.pdf', type: 'application/pdf', size: 9 } as File;

/** The record the card is handed now, and how it was last read. */
let now: { rfq: AdministrationRfqDetailDto; unread: boolean; rereading: boolean };
const record = (over: Partial<AdministrationRfqDetailDto> = {}, read = {}): void => {
  now = {
    rfq: awardedRfq({ availableActions: MAY, ...over }),
    unread: false,
    rereading: false,
    ...read,
  };
};
beforeEach(() => {
  page.held = {};
  page.watched = {};
  doc.activeElement = doc.body;
  vi.clearAllMocks();
  file.mockResolvedValue(awardedRfq());
  remove.mockResolvedValue(awardedRfq());
  record();
});

/** The card as it settles: drawn, its effects run, and drawn over what they left. */
const drawn = (): string => {
  for (let turn = 0; turn < 10; turn += 1) {
    page.asked = {};
    page.due = [];
    page.dirty = false;
    page.buttons = [];
    page.picker = null;
    const html = renderScreen({
      element: <RfqSignedCopy {...now} onRefused={onRefused} />,
      route: '/',
      path: '/',
      keys: [AWARD],
    });
    for (const effect of page.due) effect();
    if (!page.dirty) return html;
  }
  throw new Error('the card never settles');
};
const button = (word: string): Record<string, unknown> | undefined =>
  page.buttons.find((one) => one['aria-label'] === ar(word) || one.children === ar(word));
const press = (word: string): string => {
  const one = button(word);
  if (one === undefined || one.disabled === true) throw new Error(`no button ${word}`);
  (one.onClick as () => void)();
  return drawn();
};
const frame = (): Parameters<typeof AdministrationDialogFrame>[0] => {
  const last = vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0];
  if (last === undefined) throw new Error('no dialog');
  return last;
};
const pick = (...files: File[]): string => {
  (page.picker?.onFiles as (picked: File[]) => void)(files);
  return drawn();
};
const save = async (): Promise<string> => {
  let sent: unknown;
  frame().required.guard(() => (sent = frame().onSave()))();
  await sent;
  return drawn();
};
/** The removal's own confirm, which answers nothing to wait for. */
const confirmRemoval = async (): Promise<string> => {
  (button('common.remove')?.onClick as () => void)();
  await vi.waitFor(() => expect(remove).toHaveBeenCalled());
  await new Promise((done) => setTimeout(done));
  return drawn();
};
const isOpen = (html: string): boolean => /<div[^>]*role="dialog"/u.test(html);
const alertOf = (html: string): string | null => {
  const said = /data-administration-refusal=""[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1];
  return said === undefined ? null : text(said);
};
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
/** Why the act is held, in words: each time the card says it. */
const reasons = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map(([, said]) => said ?? '');

describe('the card', () => {
  it('stands once the RFQ is awarded, for every reader, and not before', () => {
    for (const status of ['draft', 'issued', 'evaluating', 'cancelled'] as const) {
      now = { ...now, rfq: rfqDetail({ status, availableActions: MAY }) };
      expect(drawn(), status).toBe('');
    }
    record({ availableActions: [] });
    const html = drawn();
    expect(html).toContain(ar(`${P}.title`));
    expect(html).toContain(ar(`${P}.none`));
    expect(page.buttons).toHaveLength(0);
    // On a phone the filing button goes under the title, which the shared header would cut instead.
    expect(html).toMatch(/<div class="\[&amp;&gt;div:first-child\]:flex-wrap" data-rfq-signed/u);
    // What a file may be is said to whoever may file one.
    expect(html).not.toContain(ar(`${P}.caption`, { size: '10' }));
    record();
    expect(drawn()).toContain(ar(`${P}.caption`, { size: '10' }));
  });

  it('offers a first filing by the act the server lists, disabled with its reason, in words too', () => {
    const may = drawn();
    expect(may.match(/data-signed-copy-file=""/gu)).toHaveLength(1);
    expect(reasons(may)).toEqual([]);
    expect(button(`${P}.add`)?.disabled).toBe(false);
    expect(button(`${P}.add`)?.title).toBeUndefined();
    record({ availableActions: MAY_NOT });
    const html = drawn();
    expect(button(`${P}.add`)).toMatchObject({
      disabled: true,
      title: ar(`${R}.reasons.outOfReach`),
    });
    expect(reasons(html)).toEqual([ar(`${R}.reasons.outOfReach`)]);
    expect(html).not.toContain(ar(`${P}.caption`, { size: '10' }));
  });

  it('says what is filed, and draws each act on it by the one the server lists', () => {
    record({ awardSignedCopy: signedCopy() });
    const html = drawn();
    expect(html).toContain('<span dir="auto" class="min-w-0 truncate" title="award-signed.pdf">');
    expect(html).toContain(ar(`${FILES}.size.kb`, { size: '500' }));
    expect(html).toContain(formatDate('2026-12-13T09:00:00.000Z', 'ar'));
    expect(html).not.toContain(ar(`${P}.none`));
    // The header's button is for a first filing.
    expect(button(`${P}.add`)).toBeUndefined();
    const listed = (): unknown[] =>
      ['open', 'replace', 'remove'].map((key) => button(`${P}.${key}`)?.disabled);
    expect(page.buttons).toHaveLength(3);
    expect(listed()).toEqual([undefined, false, false]);
    // Each says its name to the pointer too, and one of them is where the focus goes after a write.
    for (const key of ['open', 'replace', 'remove']) {
      expect(button(`${P}.${key}`)?.title, key).toBe(ar(`${P}.${key}`));
    }
    expect(html.match(/data-signed-copy-file=""/gu)).toHaveLength(1);
    // An award's copy may always be taken off, so nothing says that it stays, as a closed order's does.
    expect(html).not.toContain('data-signed-copy-kept');
    expect(reasons(html)).toEqual([]);
    record({ awardSignedCopy: signedCopy(), availableActions: MAY_NOT });
    // One act holds both, so its reason is in words once.
    expect(reasons(drawn())).toEqual([ar(`${R}.reasons.outOfReach`)]);
    expect(listed()).toEqual([undefined, true, true]);
    expect(button(`${P}.remove`)?.title).toBe(ar(`${R}.reasons.outOfReach`));
    record({ awardSignedCopy: signedCopy(), availableActions: [] });
    expect(reasons(drawn())).toEqual([]);
    expect(page.buttons).toHaveLength(1);
    expect(button(`${P}.open`)).toBeDefined();
  });

  it('opens a file that opens, says of one that does not why, and takes another over any of them', () => {
    for (const [scanStatus, chip] of [
      ['clean', null],
      ['unscanned', null],
      ['pending', 'pending'],
      ['blocked', 'blocked'],
      [null, 'unavailable'],
    ] as const) {
      record({ awardSignedCopy: signedCopy({ scanStatus }) });
      const html = drawn();
      expect(button(`${P}.open`) !== undefined, String(scanStatus)).toBe(chip === null);
      for (const one of ['pending', 'blocked', 'unavailable']) {
        expect(html.includes(ar(`${FILES}.scan.${one}`)), `${String(scanStatus)} ${one}`).toBe(
          one === chip,
        );
      }
      expect(button(`${P}.replace`)?.disabled).toBe(false);
      expect(button(`${P}.remove`)?.disabled).toBe(false);
    }
  });

  it('shows the file in the module’s viewer, and never one filed since by itself', () => {
    record({ awardSignedCopy: signedCopy() });
    drawn();
    const shown = press(`${P}.open`);
    expect(isOpen(shown)).toBe(true);
    expect(shown).toMatch(new RegExp(`<h2[^>]*>${ar(`${P}.open`)}</h2>`, 'u'));
    // Its bytes, its new tab and its refusal's words, which only an effect asks for.
    for (const handed of [
      'load={() => fetchRfqSignedCopy(rfq.id)}',
      'newTab={t(`${FILES}.openNewTab`)}',
      'refusal={(error) => fileRefusalWords(error, locale, t)}',
      'onRefused={onRefused}',
    ]) {
      expect(SOURCE, handed).toContain(handed);
    }
    record({ awardSignedCopy: signedCopy({ fileId: 'f-later' }) });
    expect(isOpen(drawn())).toBe(false);
    record({ awardSignedCopy: signedCopy() });
    drawn();
    expect(isOpen(press('common.close'))).toBe(false);
  });
});

describe('the filing', () => {
  it('asks for the one file, and sends it with the version the record now has', async () => {
    drawn();
    const html = press(`${P}.add`);
    expect(frame().title).toBe(ar(`${P}.add`));
    expect(frame().description).toBe(now.rfq.number);
    expect(html).not.toContain(ar(`${P}.replaceBody`));
    expect(text(html)).toContain(`${ar(`${P}.file`)} *`);
    expect(html).toContain(ar(`${FILES}.fileHint`));
    expect(html).not.toContain('data-field-missing="true"');
    expect(page.picker).toMatchObject({
      accept: ADMINISTRATION_SIGNED_PAPER_MIMES.join(','),
      maxSizeMb: 10,
    });
    expect(await save()).toContain('data-field-missing="true"');
    expect(file).not.toHaveBeenCalled();
    expect(frame().required.missing.map(({ label }) => label)).toEqual([ar(`${P}.file`)]);
    pick(PAPER);
    record({ version: 12 });
    drawn();
    expect(isOpen(await save())).toBe(false);
    expect(file.mock.lastCall?.[0]).toEqual({ id: 'rfq-1', file: PAPER, version: 12 });
    expect(success).toHaveBeenCalledWith(ar(`${P}.saved`));
  });

  it('takes another in the place of the first through the same call, and says that it does', async () => {
    record({ awardSignedCopy: signedCopy({ scanStatus: 'blocked' }) });
    drawn();
    const html = press(`${P}.replace`);
    expect(frame().title).toBe(ar(`${P}.replace`));
    expect(html).toContain(ar(`${P}.replaceBody`));
    pick(PAPER);
    file.mockResolvedValue(undefined);
    await save();
    expect(file).toHaveBeenCalledTimes(1);
    // A 204: whoever may file it may not read it.
    expect(success).toHaveBeenCalledWith(ar(`${P}.saved`), ar(`${R}.outcomes.gone`));
  });

  it('refuses a file of another type on its field, sends nothing, and lists it no more', async () => {
    drawn();
    press(`${P}.add`);
    const html = pick({ name: 'notes.docx', type: 'application/msword' } as File);
    expect(html).toContain(ar('administration.suppliers.papers.wrongType'));
    expect(page.picker?.initialFiles).toEqual([]);
    await save();
    expect(file).not.toHaveBeenCalled();
    expect(pick(PAPER)).not.toContain(ar('administration.suppliers.papers.wrongType'));
    // Taken off again it is a file that is missing, never one of a wrong type.
    expect(pick()).not.toContain(ar('administration.suppliers.papers.wrongType'));
    expect(page.picker?.initialFiles).toEqual([]);
    // Nor does the next opening say anything of it.
    pick({ name: 'notes.docx', type: 'application/msword' } as File);
    press('common.cancel');
    expect(press(`${P}.add`)).not.toContain(ar('administration.suppliers.papers.wrongType'));
  });

  it('makes its picker anew after a refused type alone, never at an opening, which has given it the focus', () => {
    expect(SOURCE).toMatch(/<FileUpload\s+key=\{picker\}/u);
    expect(SOURCE.match(/setPicker\(.*/gu)).toEqual(['setPicker((n) => n + 1);']);
    expect(SOURCE).toContain('if (wrong) setPicker((n) => n + 1);');
    // The dialog draws a picker of its own at each opening, which starts from the file held: none is, by
    // then, since the last one goes as the dialog closes.
    drawn();
    press(`${P}.add`);
    pick(PAPER);
    press('common.cancel');
    const states = (): unknown[] => [...(page.held.FileSignedCopyDialog ?? [])];
    const closed = states();
    expect(closed).not.toContain(PAPER);
    press(`${P}.add`);
    expect(states()).toEqual(closed);
    expect(page.picker?.initialFiles).toEqual([]);
  });

  it('says a refusal in its box, and no more once the file is another', async () => {
    drawn();
    press(`${P}.add`);
    pick(PAPER);
    const refused = new ApiError(ErrorCodes.VALIDATION_FAILED, 'server english', 400, [
      { field: 'file', code: 'REQUIRED', message: 'server english' },
    ]);
    file.mockRejectedValue(refused);
    const html = await save();
    expect(isOpen(html)).toBe(true);
    expect(html).toContain(ar(`${R}.refusals.fileMissing`));
    expect(alertOf(html)).toBe(errorMessage(refused, 'ar'));
    const another = pick({ ...PAPER, name: 'again.pdf' });
    expect(alertOf(another)).toBeNull();
    expect(another).not.toContain(ar(`${R}.refusals.fileMissing`));
    const large = new ApiError(ErrorCodes.PAYLOAD_TOO_LARGE, 'server english', 413);
    file.mockRejectedValue(large);
    expect(alertOf(await save())).toBe(errorMessage(large, 'ar'));
    // The next press takes the words of the last one with it.
    let answer: (answered: AdministrationRfqDetailDto) => void = () => undefined;
    file.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const pressing = save();
    expect(alertOf(drawn())).toBeNull();
    answer(awardedRfq());
    expect(isOpen(await pressing)).toBe(false);
  });

  it('says of a file it could not save that it was not saved, where no shared word does', async () => {
    drawn();
    press(`${P}.add`);
    pick(PAPER);
    for (const code of [ErrorCodes.FILE_CATEGORY_INACTIVE, ErrorCodes.BUSINESS_RULE_VIOLATION]) {
      file.mockRejectedValue(new ApiError(code, 'server english', 422));
      expect(alertOf(await save()), code).toBe(ar(`${P}.notSaved`));
    }
  });

  it('waits for a record that moved, says that it did, and keeps the file for the next press', async () => {
    drawn();
    press(`${P}.add`);
    pick(PAPER);
    file.mockRejectedValue(stale);
    record({}, { rereading: true });
    let html = await save();
    expect(alertOf(html)).toBeNull();
    expect(frame().busy).toBe(true);
    // Read again to no avail, it is not said to be on the page.
    record({}, { unread: true });
    expect(alertOf(drawn())).toBe(ar(`${R}.refusals.staleUnread`));
    record({ version: 8 });
    html = drawn();
    expect(alertOf(html)).toBe(ar(`${R}.refusals.stale`));
    expect(frame().busy).toBe(false);
    // It is of the version, so it stands whatever file is chosen.
    expect(alertOf(pick({ ...PAPER, name: 'again.pdf' }))).toBe(ar(`${R}.refusals.stale`));
    pick(PAPER);
    // Closed to look at the page, and opened again.
    press('common.cancel');
    expect(alertOf(press(`${P}.add`))).toBeNull();
    expect(page.picker?.initialFiles).toEqual([PAPER]);
    file.mockResolvedValue(awardedRfq());
    await save();
    expect(file.mock.lastCall?.[0]).toMatchObject({ file: PAPER, version: 8 });
    // A filing that landed leaves nothing for the next one.
    press(`${P}.add`);
    expect(page.picker?.initialFiles).toEqual([]);
  });

  it('closes once the record no longer lets it be filed, saying why', async () => {
    drawn();
    press(`${P}.add`);
    pick(PAPER);
    file.mockRejectedValue(stale);
    await save();
    record({ version: 8, availableActions: MAY_NOT });
    expect(isOpen(drawn())).toBe(false);
    expect(failed).toHaveBeenCalledWith(
      ar('administration.purchaseRequests.refusals.movedTitle'),
      ar(`${R}.refusals.moved`),
    );
  });
});

describe('a press that is out', () => {
  // None is ever out when the card is drawn here, so its buttons' wait is held by the source.
  it('holds the button it was made with, and the file it sends', () => {
    expect(SOURCE).toContain('busy={send.isPending || waits}');
    expect(SOURCE).toContain('disabled={send.isPending}');
    expect(SOURCE).toContain('loading={pressed || remove.isPending || waits}');
  });
});

describe('the removal', () => {
  const FILED = { awardSignedCopy: signedCopy(), version: 9 };
  const asked = (): string => {
    record(FILED);
    drawn();
    return press(`${P}.remove`);
  };

  it('says first what it does, asks no reason, and takes the version alone', async () => {
    const html = asked();
    expect(SOURCE).toMatch(/<Dialog\s+open=\{open\}\s+onClose=\{onClose\}/u);
    expect(html).toMatch(new RegExp(`<h2[^>]*>${ar(`${P}.remove`)}</h2>`, 'u'));
    expect(html).toContain(ar(`${P}.removeBody`));
    expect(html).toContain('\u2068award-signed.pdf\u2069');
    expect(html).not.toContain('<textarea');
    expect(button('common.remove')?.variant).toBe('danger');
    // The focus lands on the way out.
    expect(button('common.cancel')?.autoFocus).toBe(true);
    expect(isOpen(await confirmRemoval())).toBe(false);
    expect(remove.mock.lastCall?.[0]).toEqual({ id: 'rfq-1', version: 9 });
    expect(success).toHaveBeenCalledWith(ar(`${P}.removed`));
  });

  it('is sent once by a double click', async () => {
    asked();
    const confirm = button('common.remove')?.onClick as () => void;
    confirm();
    confirm();
    await vi.waitFor(() => expect(success).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('says on a 204 that the RFQ is out of reach', async () => {
    asked();
    remove.mockResolvedValue(undefined);
    await confirmRemoval();
    expect(success).toHaveBeenCalledWith(ar(`${P}.removed`), ar(`${R}.outcomes.gone`));
  });

  it('waits for a record that moved, then says so and carries its version', async () => {
    asked();
    remove.mockRejectedValue(stale);
    record(FILED, { rereading: true });
    expect(alertOf(await confirmRemoval())).toBeNull();
    expect(button('common.remove')?.loading).toBe(true);
    record({ ...FILED, version: 10 });
    const html = drawn();
    expect(alertOf(html)).toBe(ar(`${R}.refusals.stale`));
    expect(html).toMatch(/<p role="alert" data-administration-refusal=""/u);
    // The next press takes the words of the last one with it.
    let refuse: (error: Error) => void = () => undefined;
    remove.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    (button('common.remove')?.onClick as () => void)();
    expect(alertOf(drawn())).toBeNull();
    refuse(stale);
    await confirmRemoval();
    expect(remove.mock.lastCall?.[0].version).toBe(10);
    // Opened again, it says nothing of the last press.
    press('common.cancel');
    expect(alertOf(press(`${P}.remove`))).toBeNull();
  });

  it('closes once the copy is gone already, whoever took it off', async () => {
    asked();
    remove.mockRejectedValue(stale);
    await confirmRemoval();
    record({ awardSignedCopy: null, version: 10 });
    expect(isOpen(drawn())).toBe(false);
    expect(failed).toHaveBeenCalledWith(
      ar('administration.purchaseRequests.refusals.movedTitle'),
      ar(`${R}.refusals.moved`),
    );
  });
});

describe('the focus after a write', () => {
  /** The card's own box, holding the button that files. */
  const focused = vi.fn();
  const seat = (): void => {
    const card = { querySelector: vi.fn(() => ({ focus: focused })) };
    ((page.held['SignedCopyCard:refs'] ?? [])[0] as { current: unknown }).current = card;
  };

  it('left nowhere goes to the button that files, as the dialog closes and once the record is read', async () => {
    record({ awardSignedCopy: signedCopy() });
    drawn();
    seat();
    press(`${P}.remove`);
    expect(focused).not.toHaveBeenCalled();
    await confirmRemoval();
    expect(focused).toHaveBeenCalledTimes(1);
    record();
    drawn();
    expect(focused).toHaveBeenCalledTimes(2);
    // A copy filed later by somebody else is no write of this card's.
    record({ awardSignedCopy: signedCopy() });
    drawn();
    expect(focused).toHaveBeenCalledTimes(2);
  });

  it('waits while another dialog of the card is open, and asks the opener for none: it is gone', async () => {
    record({ awardSignedCopy: signedCopy() });
    drawn();
    seat();
    press(`${P}.remove`);
    await confirmRemoval();
    expect(focused).toHaveBeenCalledTimes(1);
    press(`${P}.replace`);
    record();
    drawn();
    expect(focused).toHaveBeenCalledTimes(1);
    press('common.cancel');
    expect(focused).toHaveBeenCalledTimes(2);
    expect(SOURCE).toMatch(
      /\$\{P\}\.removed`\), answered\);\s+focus\.openerLeaves\(\);\s+onDone\(\);\s+onClose\(\);/u,
    );
  });

  it('goes after a filing to the button that files another, once the record holds the copy', async () => {
    drawn();
    seat();
    press(`${P}.add`);
    pick(PAPER);
    await save();
    expect(focused).toHaveBeenCalledTimes(1);
    record({ awardSignedCopy: signedCopy() });
    drawn();
    expect(focused).toHaveBeenCalledTimes(2);
    record();
    drawn();
    expect(focused).toHaveBeenCalledTimes(2);
  });

  it('stays where the reader put it, and goes nowhere on a card with nothing to press', () => {
    const [body, elsewhere, add] = [{}, {}, {}] as HTMLElement[];
    const ask = vi.fn((): HTMLElement | null => add ?? null);
    const card = { querySelector: ask } as unknown as ParentNode;
    const from = (active: HTMLElement | undefined | null): HTMLElement | null =>
      signedCopyFocus(active ?? null, body as HTMLElement, card);
    expect(from(body)).toBe(add);
    expect(from(null)).toBe(add);
    expect(ask).toHaveBeenLastCalledWith('[data-signed-copy-file]:not([disabled])');
    expect(from(elsewhere)).toBeNull();
    // What it asks is the card's own box, held here by the source.
    expect(SOURCE).toContain('<div ref={cardRef} ');
    ask.mockReturnValue(null);
    expect(from(body)).toBeNull();
    expect(signedCopyFocus(null, body as HTMLElement, null)).toBeNull();
  });
});
