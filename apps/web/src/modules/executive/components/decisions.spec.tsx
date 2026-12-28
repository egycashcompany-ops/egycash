// The decisions of senior management's page: which request each button and each dialog is about, and
// what a decision marks to be read again.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { type QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ExecutiveDecisionDto } from '@ecms/contracts';

const state = vi.hoisted(() => ({
  dialogs: [] as { title: string; description?: string; saveLabel: string }[],
  /** What each write was given: the options `useMutation` got, the newest last. */
  writes: [] as {
    onSettled: (done: undefined, error: null, input: unknown) => unknown;
    onError?: () => unknown;
  }[],
  reread: [] as unknown[],
}));

vi.mock('../../../platform/localization/useT', async () => {
  const { translate } = await import('../../../platform/localization/i18n');
  return {
    useT: () => (key: string, params?: Record<string, string>) => translate('en', key, params),
  };
});
vi.mock('../../../platform/rbac/Can', () => ({ useCan: () => () => true }));
vi.mock('../../../store', () => ({
  useAppSelector: (pick: (s: unknown) => unknown) => pick({ locale: { locale: 'en' } }),
}));
vi.mock('./ExecutiveDialogFrame', () => ({
  ExecutiveDialogFrame: (props: (typeof state.dialogs)[number]) => {
    state.dialogs.push(props);
    return null;
  },
}));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQueryClient: (): Pick<QueryClient, 'invalidateQueries'> => ({
    invalidateQueries: (filters) => {
      state.reread.push(filters?.queryKey);
      return Promise.resolve();
    },
  }),
  useMutation: (options: (typeof state.writes)[number]) => {
    state.writes.push(options);
    return { mutateAsync: vi.fn(), isPending: false };
  },
}));

const { DecideDialog, DecisionNoteDialog } = await import('./DecisionDialogs');
const { DecisionList } = await import('./DecisionList');

const order = (over: Partial<ExecutiveDecisionDto> = {}): ExecutiveDecisionDto => ({
  requestType: 'administration.purchaseOrder',
  id: 'o1',
  number: 'PO-9',
  requesterName: 'Sami',
  departmentName: null,
  branchId: 'cairo',
  detail: {
    kind: 'purchaseOrder',
    lineCount: 2,
    supplierName: { ar: 'النخيل للورق', en: 'Palm Paper' },
    finalTotal: 5700,
    currency: 'EGP',
  },
  waitingSince: '2026-12-20T09:00:00.000Z',
  path: '/administration/purchase-orders/o1',
  mayDecide: true,
  version: 3,
  notes: [],
  ...over,
});
const render = (element: JSX.Element): string =>
  renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>);

beforeEach(() => {
  state.dialogs = [];
  state.writes = [];
  state.reread = [];
});

describe('two orders of as many lines', () => {
  it('have buttons told apart by the order’s number', () => {
    const html = render(
      <DecisionList
        rows={[
          order(),
          order({ id: 'o2', number: 'PO-10' }),
          order({ id: 'o3', number: 'PO-11', mayDecide: false }),
        ]}
        branchName={() => null}
        onDecide={() => undefined}
        onNote={() => undefined}
      />,
    );
    const names = [...html.matchAll(/aria-label="([^"]*)"/g)].map((match) => match[1]);
    expect(names).toEqual([
      'Approve: Purchase order, lines: 2 · PO-9',
      'Reject: Purchase order, lines: 2 · PO-9',
      'Approve: Purchase order, lines: 2 · PO-10',
      'Reject: Purchase order, lines: 2 · PO-10',
      'Send a note to the decision-maker: Purchase order, lines: 2 · PO-11',
    ]);
  });
});

describe('the dialog that decides', () => {
  it.each([
    ['approved', 'Approve'],
    ['rejected', 'Reject'],
  ] as const)('says which order, from whom and for how much: %s', (decision, label) => {
    render(<DecideDialog pending={{ request: order(), decision }} onClose={() => undefined} />);
    const [dialog] = state.dialogs;
    // It calls no order a request.
    expect(dialog).toMatchObject({ title: label, saveLabel: label });
    expect(dialog?.description).toMatch(/^Purchase order, lines: 2 · PO-9 · Sami · Palm Paper · /);
    expect(dialog?.description).toContain('5,700');
  });

  it('says of a note too which order it is written beside', () => {
    render(<DecisionNoteDialog request={order()} onClose={() => undefined} />);
    expect(state.dialogs[0]?.description).toContain('PO-9');
  });

  it('says a refusal itself, so the shared toast says nothing beside it, and so does the note’s', () => {
    // The app's own toast is for a write with no `onError` (`shared/lib/query-client.ts`).
    render(<DecideDialog pending={null} onClose={() => undefined} />);
    render(<DecisionNoteDialog request={null} onClose={() => undefined} />);
    expect(state.writes.map(({ onError }) => typeof onError)).toEqual(['function', 'function']);
  });

  it('marks what the tab holds of the request’s own module to be read again, whether it landed or not', () => {
    render(<DecideDialog pending={null} onClose={() => undefined} />);
    void state.writes[0]?.onSettled(undefined, null, { ref: order() });
    expect(state.reread).toEqual([
      ['executive', 'decisions'],
      ['executive', 'figures'],
      ['administration'],
    ]);
  });
});
