// One stock return's record, proven against what it renders (P6 plan §6.6, §9.4; P6.W4a): its number, or the
// words of one without, as the title under the register; the acts the server lists that it has a button for,
// each its own dialog; what a posted one says of damaged goods, and where they are written off; its issue, the
// department that had asked, its store, who brought the goods back and their own department, who wrote it and
// how it ended; its files; and its lines, each in its condition and for its reason, with what may still come
// back of it on a draft alone. A record outlives a re-read that failed, says so with a retry, and goes once
// one is refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open`, and the buttons and the dialog are watched: a case
// runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as RouterModule from 'react-router-dom';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as QueriesModule from '../api/stock-returns-queries';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as ErrorModule from '../components/RecordErrorState';
import type * as DialogsModule from '../components/StockReturnActionDialogs';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  ErrorCodes,
  type AdministrationStockReturnDetailDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { stockReturnKey } from '../api/administration-keys';
import * as returnsApi from '../api/stock-returns-api';
import { useStockReturn } from '../api/stock-returns-queries';
import { DocumentAttachments, isolatedLabel } from '../components/DocumentAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  CancelStockReturnDialog,
  PostStockReturnDialog,
} from '../components/StockReturnActionDialogs';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';
import { act } from '../purchase-request-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import {
  stockReturnBox,
  stockReturnCancelled,
  stockReturnDraft,
  stockReturnLine,
  stockReturnPosted,
} from '../stock-return-fixtures';
import { StockReturnDetailPage } from './StockReturnDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** Which act's dialog the page holds open. */
  open: null as string | null,
  /** The page's own `useState(null)` is the first of a drawing. */
  asked: false,
}));
/** The buttons as the last drawing drew them. */
const page = vi.hoisted(() => ({
  buttons: [] as Record<string, unknown>[],
  navigate: vi.fn(),
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial !== null || state.asked) return actual.useState(initial);
      state.asked = true;
      return [
        state.open,
        (next: string | null | ((was: string | null) => string | null)) =>
          (state.open = typeof next === 'function' ? next(state.open) : next),
      ];
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof RouterModule>()),
  useNavigate: () => page.navigate,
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
vi.mock('../components/StockReturnActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    PostStockReturnDialog: vi.fn(actual.PostStockReturnDialog),
    CancelStockReturnDialog: vi.fn(actual.CancelStockReturnDialog),
  };
});
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/stock-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  getStockReturn: vi.fn(),
  addStockReturnAttachment: vi.fn(),
  removeStockReturnAttachment: vi.fn(),
  fetchStockReturnAttachment: vi.fn(),
}));
vi.mock('../api/stock-returns-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useStockReturn: vi.fn(actual.useStockReturn) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockReturnDetailPage.tsx'), 'utf8');

type Detail = AdministrationStockReturnDetailDto;

const VIEW = 'administrationStockReturn.view';
const CREATE = 'administrationStockReturn.create';
const ISSUES = 'administrationStockIssue.view';
const WRITES_OFF = ['administrationStockAdjustment.view', 'administrationStockAdjustment.create'];
const P = 'administration.stockReturns';
const STOCK = 'administration.stockAdjustments';
/** What a return to a supplier says of a line, in the same words. */
const BACK = 'administration.supplierReturns';
/** What any request is called by. */
const ANY = 'administration.purchaseRequests';

const profile = (userId: string, name: string, en: string) =>
  [
    directoryKey(userId),
    {
      userId,
      displayName: { ar: name, en },
      avatarFileId: null,
      jobTitle: null,
      department: null,
      branch: null,
      active: true,
      workEmail: null,
    },
  ] as const;
/** The keeper and the manager as the platform's directory answers for them. */
const PEOPLE = [
  profile('u-keeper', 'سامي ناصر', 'Samy Nasser'),
  profile('u-manager', 'كريم فؤاد', 'Karim Fouad'),
];

const render = (
  stockReturn: Detail | null = stockReturnPosted(),
  keys: string[] = [VIEW],
  {
    failure,
    rereading = false,
  }: {
    /** What the last read of the record met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    rereading?: boolean;
  } = {},
): string => {
  state.asked = false;
  page.buttons = [];
  const key = stockReturnKey('rt-1');
  return renderScreen({
    element: <StockReturnDetailPage />,
    route: '/administration/stock-returns/:id',
    path: '/administration/stock-returns/rt-1',
    keys,
    seed: [...(stockReturn === null ? [] : [[key, stockReturn] as const]), ...PEOPLE],
    fetching: rereading ? [key] : [],
    failing: stockReturn === null || failure !== undefined ? [key] : [],
    failure: failure ?? new Error('boom'),
  });
};

const press = (by: string, value: string): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

/** The `<dd>` under the `<dt>` that says `label`, as markup. */
const factMarkup = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[1] ?? '';
};
const fact = (html: string, label: string): string => text(factMarkup(html, label));
/** How it ended, as label and value. */
const stamps = (html: string): [string, string][] =>
  [
    ...(html.split('data-stock-return-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const actsIn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-stock-return-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
/** The reasons said in words, in order. */
const reasonsIn = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
/** What is said in amber above its cards: which note, its words, and what it opens. */
const notesIn = (html: string): { of: string; words: string; opens: string | null }[] =>
  [
    ...html.matchAll(/<p role="note" data-stock-return-note="([a-zA-Z]+)"[^>]*>([\s\S]*?)<\/p>/gu),
  ].map(([, of = '', inner = '']) => ({
    of,
    words: text(inner),
    opens: /href="([^"]*)"/u.exec(inner)?.[1] ?? null,
  }));
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const s = (key: string): string => ar(`${STOCK}.fields.${key}`);
const f = (key: string): string => ar(`${P}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the return’s record', () => {
  it('is titled with its number, under the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('RTN-2027-000001');
    for (const to of ['/administration', '/administration/stock-returns'])
      expect(html, to).toContain(`href="${to}"`);
    expect(title(render(stockReturnDraft()))).toBe(ar(`${STOCK}.unnumbered`));
    expect(title(render(stockReturnCancelled()))).toBe(ar(`${STOCK}.noNumber`));
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(headerOf(render(stockReturnPosted({ status }))), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
            label={ar(`administration.postingStatus.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each return, and stays within a phone', () => {
    expect(SOURCE).toContain('return <StockReturnRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(returnsApi.getStockReturn);
    read.mockResolvedValue(stockReturnPosted());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('rt-1'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(stockReturnPosted(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(returnsApi.getStockReturn);
    reread.mockResolvedValue(stockReturnPosted());
    const html = render(stockReturnPosted(), [VIEW], {
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    });
    expect(title(html)).toBe('RTN-2027-000001');
    expect(html).toMatch(/<div role="alert" data-stock-return-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('rt-1'));
    // Pressed, it shows that it is reading until that answers.
    for (const rereading of [false, true]) {
      render(stockReturnPosted(), [VIEW], { failure: new Error('boom'), rereading });
      expect(page.buttons.find((one) => one.children === ar('common.retry'))?.loading).toBe(
        rereading,
      );
    }
    expect(render()).not.toContain('data-stock-return-unread');
  });
});

describe('its acts', () => {
  it('are what the server listed and the page has a button for, and none on one that ended', () => {
    expect(actsIn(render(stockReturnDraft(), [VIEW, CREATE]))).toEqual([
      'edit:on',
      'post:on',
      'cancel:on',
    ]);
    for (const [key, variant] of [
      ['edit', 'secondary'],
      ['post', 'primary'],
      ['cancel', 'secondary'],
    ] as const) {
      expect(page.buttons.find((props) => props['data-stock-return-act'] === key)).toMatchObject({
        variant,
        children: ar(`${P}.acts.${key}`),
      });
    }
    // The server's list decides, whatever the reader's keys and the status say.
    for (const ended of [
      stockReturnPosted(),
      stockReturnCancelled(),
      stockReturnDraft({ availableActions: [] }),
    ])
      expect(actsIn(render(ended, [VIEW, CREATE])), ended.status).toEqual([]);
  });

  it('say in words, once, why the server holds one, and none that is free', () => {
    const why = ar(`${P}.reasons.outOfReach`);
    const both = ['post', 'cancel'].map((key) => act(key, CREATE, 'outOfReach'));
    const held = render(stockReturnDraft({ availableActions: both }), [VIEW, CREATE]);
    expect(actsIn(held)).toEqual(['post:off', 'cancel:off']);
    expect(reasonsIn(headerOf(held))).toEqual([why]);
    expect(held).toContain(`title="${why}"`);
    expect(reasonsIn(render(stockReturnDraft(), [VIEW, CREATE]))).toEqual([]);
  });

  it('open the draft’s editor by the edit, and no dialog (P6.W4b)', () => {
    render(stockReturnDraft(), [VIEW, CREATE]);
    press('data-stock-return-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-returns/rt-1/edit',
    );
    expect(state.open).toBeNull();
    expect(render(stockReturnDraft(), [VIEW, CREATE])).not.toContain('role="dialog"');
  });

  it('open each its own dialog over the live record, and close only the one that was answered', () => {
    const stockReturn = stockReturnDraft({ version: 7 });
    for (const [key, dialog, other] of [
      ['post', PostStockReturnDialog, CancelStockReturnDialog],
      ['cancel', CancelStockReturnDialog, PostStockReturnDialog],
    ] as const) {
      state.open = null;
      render(stockReturn, [VIEW, CREATE]);
      expect(vi.mocked(dialog).mock.lastCall?.[0], key).toMatchObject({ open: false, stockReturn });
      press('data-stock-return-act', key);
      expect(state.open).toBe(key);
      expect(render(stockReturn, [VIEW, CREATE]), key).toContain('role="dialog"');
      expect(vi.mocked(dialog).mock.lastCall?.[0], key).toMatchObject({ open: true, stockReturn });
      expect(vi.mocked(other).mock.lastCall?.[0].open, key).toBe(false);
      const close = vi.mocked(dialog).mock.lastCall?.[0].onClose;
      close?.();
      expect(state.open, key).toBeNull();
      // An answer that comes once it was closed leaves alone the one opened since.
      state.open = 'another';
      close?.();
      expect(state.open, key).toBe('another');
    }
  });

  it('are told how the record was last read: failed, being read, or waiting for the connection', () => {
    const told = (): unknown[] =>
      [PostStockReturnDialog, CancelStockReturnDialog].map((dialog) => {
        const { unread, rereading } = vi.mocked(dialog).mock.lastCall?.[0] ?? {};
        return { unread, rereading };
      });
    const both = (unread: boolean, rereading: boolean): unknown[] => [
      { unread, rereading },
      { unread, rereading },
    ];
    render(stockReturnDraft());
    expect(told()).toEqual(both(false, false));
    render(stockReturnDraft(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(both(true, false));
    render(stockReturnDraft(), [VIEW], { rereading: true });
    expect(told()).toEqual(both(false, true));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useStockReturn).mockReturnValueOnce({
      data: stockReturnDraft(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useStockReturn>);
    render(stockReturnDraft());
    expect(told()).toEqual(both(false, true));
  });
});

describe('what a posted one says of damaged goods', () => {
  const said = { of: 'damaged', words: ar(`${P}.damagedOnHand`), opens: null };

  it('is that they stand on the balance, above its cards, and leads to a write-off whoever may write one', () => {
    const html = render(stockReturnPosted());
    expect(notesIn(html)).toEqual([said]);
    expect(html.indexOf('data-stock-return-note')).toBeLessThan(html.indexOf('<h3'));
    // The page it opens asks both keys: with one of them the link would lead to a refusal.
    for (const key of WRITES_OFF)
      expect(notesIn(render(stockReturnPosted(), [VIEW, key])), key).toEqual([said]);
    expect(notesIn(render(stockReturnPosted(), [VIEW, ...WRITES_OFF]))).toEqual([
      {
        ...said,
        words: `${said.words} ${ar(`${STOCK}.create`)}`,
        opens: '/administration/stock-adjustments/new',
      },
    ]);
  });

  it('is not said where none came back damaged, nor of one that moved nothing', () => {
    for (const other of [
      stockReturnPosted({ hasDamaged: false }),
      stockReturnDraft(),
      stockReturnCancelled(),
    ])
      expect(notesIn(render(other, [VIEW, ...WRITES_OFF])), other.status).toEqual([]);
  });
});

describe('what it says of the return', () => {
  const department = ar('administration.stockIssues.fields.department');

  it('is its issue, who had asked, its store, who brought the goods back, who wrote it and the notes', () => {
    const html = render();
    expect(fact(html, f('issue'))).toBe('ISS-2027-000001');
    // The department whose consumption it was, and the returner's own, each named as such.
    expect(fact(html, department)).toBe('خدمة العملاء');
    expect(fact(html, f('returnedByDepartment'))).toBe('الحسابات');
    expect(fact(html, s('warehouse'))).toBe('مخزن القاهرة الرئيسي');
    expect(html).toContain('<span dir="ltr">CAI-01</span>');
    expect(fact(html, s('branch'))).toBe('فرع القاهرة');
    expect(factMarkup(html, f('returnedBy'))).toBe('<span dir="auto">سمير عادل</span>');
    expect(fact(html, ar(`${ANY}.fields.employeeCode`))).toBe('9910052');
    expect(fact(html, ar(`${ANY}.fields.jobTitle`))).toBe('أخصائي خدمة عملاء');
    expect(fact(html, ar('administration.goodsReceipts.fields.writtenBy'))).toBe('سامي ناصر');
    expect(fact(html, s('createdAt'))).toBe(formatDate('2027-01-11T08:00:00.000Z', 'ar'));
    expect(fact(html, s('notes'))).toBe('أُعيدت بعد الجرد');
  });

  it('is a dash for each thing it does not know', () => {
    const bare = render(
      stockReturnDraft({
        departmentName: null,
        notes: null,
        createdByUserId: 'u-gone',
        returnedBy: {
          employeeCode: '9910052',
          jobTitle: null,
          departmentId: null,
          departmentName: null,
        },
      }),
    );
    for (const label of [
      department,
      f('returnedByDepartment'),
      ar(`${ANY}.fields.jobTitle`),
      ar('administration.goodsReceipts.fields.writtenBy'),
      s('notes'),
    ])
      expect(fact(bare, label), label).toBe('—');
  });

  it('opens the issue for whoever may read issues, and names it to everyone else', () => {
    expect(factMarkup(render(stockReturnDraft(), [VIEW, ISSUES]), f('issue'))).toContain(
      'href="/administration/stock-issues/si-1"',
    );
    const named = factMarkup(render(stockReturnDraft(), [VIEW, CREATE]), f('issue'));
    expect(named).not.toContain('<a');
    expect(text(named)).toBe('ISS-2027-000001');
  });

  it('is how it ended, by whom, and nothing of an end it has not reached', () => {
    expect(stamps(render())).toEqual([
      [s('postedAt'), formatDate(stockReturnPosted().postedAt ?? '', 'ar')],
      [ar('administration.openingBalances.fields.postedBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(stockReturnCancelled()))).toEqual([
      [s('cancelledAt'), formatDate('2027-01-13T10:00:00.000Z', 'ar')],
      [ar(`${ANY}.fields.cancelledBy`), 'كريم فؤاد'],
    ]);
    expect(stamps(render(stockReturnCancelled({ cancelledByUserId: 'u-gone' })))[1]?.[1]).toBe('—');
    expect(render(stockReturnDraft())).not.toContain('data-stock-return-stamps');
  });
});

describe('its files', () => {
  const ADD = 'data-stock-return-files-add';
  const handed = () => {
    const props = vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    if (props === undefined) throw new Error('no files card');
    return props;
  };

  it('stand on every record, and change only while the draft may be edited', () => {
    expect(render(stockReturnDraft(), [VIEW, CREATE])).toContain(ADD);
    for (const stockReturn of [
      stockReturnPosted(),
      stockReturnCancelled(),
      stockReturnDraft({ availableActions: [act('post', CREATE), act('cancel', CREATE)] }),
    ]) {
      const html = render(stockReturn, [VIEW, CREATE]);
      expect(html, stockReturn.status).toContain('صورة التلف');
      expect(html, stockReturn.status).not.toContain(ADD);
    }
    expect(render(stockReturnPosted({ attachments: [] }))).toContain(ar(`${P}.attachments.none`));
  });

  it('are the return’s own: its words, what a file may be, and its calls', async () => {
    render(stockReturnDraft(), [VIEW, CREATE]);
    const { of, name, takes, words, add, remove, load, needs } = handed();
    expect(of).toBe('stock-return');
    // A draft has no number: a refusal told once the dialog is gone goes by its issue's.
    expect(name).toBe(isolatedLabel('ISS-2027-000001'));
    expect(takes).toEqual({
      mimes: ADMINISTRATION_EVIDENCE_MIMES,
      maxMb: ADMINISTRATION_EVIDENCE_MAX_MB,
    });
    // No file is asked before a posting.
    expect(needs).toBeUndefined();
    const said = (of: string, keys: string[]) =>
      Object.fromEntries(keys.map((key) => [key, ar(`${of}.${key}`)]));
    expect(words).toEqual({
      ...said(`${P}.attachments`, ['none', 'full', 'labelHint', 'removeBody']),
      ...said(`${STOCK}.attachments`, ['title', 'unconfirmed']),
      ...said(`${P}.refusals`, ['stale', 'staleUnread', 'moved']),
    });
    const file = new File(['x'], 'damage.pdf', { type: 'application/pdf' });
    const added = { id: 'rt-1', file, label: 'صورة التلف', version: 2 };
    await add.mutateAsync(added);
    expect(returnsApi.addStockReturnAttachment).toHaveBeenCalledExactlyOnceWith(added);
    const removed = { id: 'rt-1', attachmentId: 'f-1', version: 2 };
    await remove.mutateAsync(removed);
    expect(returnsApi.removeStockReturnAttachment).toHaveBeenCalledExactlyOnceWith(removed);
    await load('f-1');
    expect(returnsApi.fetchStockReturnAttachment).toHaveBeenCalledExactlyOnceWith('rt-1', 'f-1');
  });

  it('say their outcome with whatever came back, a return out of the reader’s sight too', () => {
    const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    render(stockReturnDraft(), [VIEW, CREATE]);
    handed().say('أُرفق الملف', stockReturnDraft());
    expect(said).toHaveBeenLastCalledWith('أُرفق الملف');
    handed().say('أُرفق الملف', undefined);
    expect(said).toHaveBeenLastCalledWith('أُرفق الملف', ar(`${P}.outcomes.gone`));
    said.mockRestore();
  });

  it('read the record again when one is still being scanned', async () => {
    const read = vi.mocked(returnsApi.getStockReturn);
    read.mockResolvedValue(stockReturnDraft());
    render(stockReturnDraft(), [VIEW, CREATE]);
    handed().onScanPending();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('rt-1'));
  });
});

describe('its lines', () => {
  const CAME = [
    ...['itemCode', 'item', 'unit'].map((key) => ar(`${STOCK}.lines.${key}`)),
    ar(`${BACK}.lines.qty`),
    ar(`${P}.lines.condition`),
    ar(`${BACK}.lines.reasonCode`),
  ];
  const LEFT = ar(`${BACK}.lines.returnable`);
  const NOTES = ar(`${STOCK}.lines.notes`);
  const n = (qty: number): string => formatNumber(qty, 'ar');
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);
  /** What is said under a line's figure, in amber. */
  const marksIn = (html: string): string[] =>
    [...html.matchAll(/<span role="note" data-stock-return-mark=""[^>]*>([^<]*)</gu)].map(
      (m) => m[1] ?? '',
    );

  it('say what came back of each, in which condition and why, and on a draft what still may', () => {
    const html = render(stockReturnDraft());
    expect(headings(html)).toEqual([...CAME, LEFT, NOTES]);
    expect(cells(html, 'ITM-00001')).toEqual([
      'ITM-00001',
      'ورق تصوير',
      'رزمة',
      n(2),
      ar(`${P}.conditions.good`),
      ar(`${P}.reasonCodes.surplus`),
      n(3),
      '—',
    ]);
    // The words of its writer stand under the reason, isolated inside the cell.
    expect(cells(html, 'ITM-00002').slice(3)).toEqual([
      n(1),
      ar(`${P}.conditions.damaged`),
      `${ar(`${P}.reasonCodes.other`)}جفّ الحبر`,
      n(2),
      'العلبة مفتوحة',
    ]);
    expect(html).toContain('<span dir="auto">جفّ الحبر</span>');
    for (const ended of [stockReturnPosted(), stockReturnCancelled()])
      expect(headings(render(ended)), ended.status).toEqual([...CAME, NOTES]);
    expect(render(stockReturnDraft({ lines: [] }))).toContain(ar(`${P}.noLines`));
  });

  it('name each reason in the return’s own words, and say a dash for what is not known', () => {
    for (const reasonCode of ADMINISTRATION_STOCK_RETURN_REASONS) {
      const html = render(stockReturnPosted({ lines: [stockReturnLine({ reasonCode })] }));
      expect(cells(html, 'ITM-00001')[5], reasonCode).toBe(ar(`${P}.reasonCodes.${reasonCode}`));
    }
    const unknown = [stockReturnLine({ unitName: null, returnableQty: null })];
    const bare = cells(render(stockReturnDraft({ lines: unknown })), 'ITM-00001');
    expect([bare[2], bare[6], bare[7]]).toEqual(['—', '—', '—']);
  });

  it('are marked with what its posting would be refused for, each under the figure that says it', () => {
    const lines = [
      stockReturnLine({ qty: 4, returnableQty: 3 }),
      stockReturnLine({ lineId: 'rt-l3', itemCode: 'ITM-3', qty: 1, returnableQty: 0 }),
      { ...stockReturnBox, reason: null },
    ];
    const html = render(stockReturnDraft({ lines }));
    const over = ar(`${BACK}.lines.overReturnable`, { qty: n(3) });
    const none = ar(`${BACK}.refusals.qtyNone`);
    expect(cells(html, 'ITM-00001')[6]).toBe(`${n(3)}${over}`);
    expect(cells(html, 'ITM-3')[6]).toBe(`${n(0)}${none}`);
    expect(marksIn(html)).toEqual([over, none, ar(`${BACK}.lines.reasonWordsMissing`)]);
    expect(marksIn(render(stockReturnDraft()))).toEqual([]);
    expect(marksIn(render(stockReturnPosted({ lines })))).toEqual([]);
  });

  it('say under its unit what an item is counted in since the issue was written', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = render(
      stockReturnDraft({
        lines: [
          stockReturnLine({ unitNow: now }),
          { ...stockReturnBox, unitNow: { ...now, unitName: null } },
        ],
      }),
    );
    expect(
      [...html.matchAll(/data-stock-return-unit="">([^<]*)</gu)].map(([, words]) => words),
    ).toEqual([
      ar(`${P}.lines.unitNow`, { unit: isolatedLabel('كرتونة') }),
      ar(`${P}.lines.unitChanged`),
    ]);
  });
});
