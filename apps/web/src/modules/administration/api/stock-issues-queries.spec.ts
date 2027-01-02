// How the stock issues' hooks read and write (P6 plan §4.1, §9.4; P6.W3a to P6.W5a): the register asked for as
// the page hands it; the record, a request's issues, what is left of it, and what may still come back of an
// issue, by their ids, once, and again on the return to the tab, for no signal says what a store holds; and
// each write handing the API what the screen handed it. What each re-reads after its answer is in
// `administration-keys.spec.ts` and `act-rereads.spec.ts`.
// The specs have no DOM, so each hook is called for the options it hands the query or the mutation, over an api
// client that is watched.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { get, getPage, patch, post } from '../../../shared/lib/api-client';
import { pageOf } from '../screen-fixtures';
import { issuableLines, issueCancelled, issueDraft, issueRow } from '../stock-issue-fixtures';
import { comesBack } from '../stock-return-fixtures';
import {
  issuableLinesKey,
  issueReturnableLinesKey,
  requestStockIssuesKey,
  stockIssueKey,
  stockIssueListKey,
} from './administration-keys';
import {
  useCancelStockIssue,
  useCreateStockIssue,
  useIssuableLines,
  useIssueReturnableLines,
  usePostStockIssue,
  useRequestStockIssues,
  useRereadStockIssue,
  useStockIssue,
  useStockIssues,
  useUpdateStockIssue,
} from './stock-issues-queries';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: unknown) => options,
  useMutation: (options: unknown) => options,
  // The re-read is proved over a real client in `administration-keys.spec.ts`; here, what it asks for.
  useQueryClient: () => ({ fetchQuery: ({ queryFn }: ReadOptions) => queryFn() }),
}));
vi.mock('../../../shared/lib/api-client', async (original) => ({
  ...(await original<typeof clientModule>()),
  get: vi.fn(),
  getPage: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
}));

interface ReadOptions {
  queryKey: readonly unknown[];
  queryFn: () => Promise<unknown>;
  enabled?: boolean;
  placeholderData?: (prev: unknown) => unknown;
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;

beforeEach(() => {
  for (const call of [get, getPage, patch, post]) vi.mocked(call).mockReset();
});

describe('the reads', () => {
  it('ask for the register by what the page hands them, and keep the last page meanwhile', async () => {
    const params = { page: 2, pageSize: 25, status: 'draft', materialRequestId: 'mr-1' };
    const read = optionsOf(useStockIssues(params));
    expect(read.queryKey).toEqual(stockIssueListKey(params));
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([issueRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([issueRow()]));
    expect(getPage).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-issues?page=2&pageSize=25&status=draft&materialRequestId=mr-1',
    );
  });

  it.each([
    [
      'a record',
      useStockIssue('si-1'),
      stockIssueKey('si-1'),
      '/administration/stock-issues/si-1',
      issueDraft(),
    ],
    [
      'a request’s issues',
      useRequestStockIssues('mr-1', true),
      requestStockIssuesKey('mr-1'),
      '/administration/stock-issues/of-request/mr-1',
      [],
    ],
    [
      'what is left to issue of a request',
      useIssuableLines('mr-1', true),
      issuableLinesKey('mr-1'),
      '/administration/stock-issues/issuable-lines?materialRequestId=mr-1',
      issuableLines(),
    ],
    [
      'what may still come back of an issue',
      useIssueReturnableLines('si-1', true),
      issueReturnableLinesKey('si-1'),
      '/administration/stock-issues/returnable-lines?stockIssueId=si-1',
      comesBack(),
    ],
  ])(
    'ask for %s once by the id, and again on the return to the tab',
    async (_what, hook, queryKey, path, answer) => {
      const read = optionsOf(hook);
      expect(read).toMatchObject({
        queryKey,
        enabled: true,
        retry: false,
        refetchOnWindowFocus: true,
      });
      // The one before would stand here as this one.
      expect(read.placeholderData).toBeUndefined();
      vi.mocked(get).mockResolvedValue(answer);
      await expect(read.queryFn()).resolves.toEqual(answer);
      expect(get).toHaveBeenCalledExactlyOnceWith(path);
    },
  );

  it('ask at once for what is left, whatever an earlier visit read: a new issue is filled from it once', () => {
    // The client's own default would hand back a reading half a minute old, and no signal says it is.
    expect(optionsOf(useIssuableLines('mr-1', true))).toMatchObject({ staleTime: 0 });
    // A posted return says so to whoever reads returns, which re-reads what may still come back.
    for (const hook of [useStockIssue('si-1'), useIssueReturnableLines('si-1', true)])
      expect(optionsOf(hook)).not.toHaveProperty('staleTime');
  });

  it('ask for none without an id, nor while the page asks for none', () => {
    for (const hook of [
      useStockIssue(''),
      useRequestStockIssues('mr-1', false),
      useIssuableLines('mr-1', false),
      useIssueReturnableLines('si-1', false),
    ]) {
      expect(optionsOf(hook).enabled).toBe(false);
    }
  });

  it('ask for the record by its id once more after a stale save, for its form to be laid over', async () => {
    vi.mocked(get).mockResolvedValueOnce(issueDraft({ version: 3 }));
    await expect(useRereadStockIssue()('si-1')).resolves.toEqual(issueDraft({ version: 3 }));
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/stock-issues/si-1');
  });
});

describe('a write hands the API what the screen handed it', () => {
  const press = (hook: () => unknown, input: unknown): Promise<unknown> =>
    (hook() as { mutationFn: (input: unknown) => Promise<unknown> }).mutationFn(input);

  it('a new draft: its request, who takes it and what is given, and `undefined` to whoever may not read it', async () => {
    const body = {
      materialRequestId: 'mr-1',
      recipientEmployeeId: 'e-1',
      lines: [{ mrLineId: 'ml-1', qty: 5 }],
    };
    vi.mocked(post).mockResolvedValueOnce(issueDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useCreateStockIssue, body)).resolves.toEqual(issueDraft());
    expect(post).toHaveBeenCalledExactlyOnceWith('/administration/stock-issues', body);
    await expect(press(useCreateStockIssue, body)).resolves.toBeUndefined();
  });

  it('a draft’s edit: what changed and the version it was read at, and `undefined` as the create', async () => {
    const body = { notes: null, version: 2 };
    vi.mocked(patch).mockResolvedValueOnce(issueDraft()).mockResolvedValueOnce(undefined);
    await expect(press(useUpdateStockIssue, { id: 'si-1', body })).resolves.toEqual(issueDraft());
    expect(patch).toHaveBeenCalledExactlyOnceWith('/administration/stock-issues/si-1', body);
    await expect(press(useUpdateStockIssue, { id: 'si-1', body })).resolves.toBeUndefined();
  });

  it.each([
    ['posting', usePostStockIssue, 'post'],
    ['cancel', useCancelStockIssue, 'cancel'],
  ] as const)(
    'a draft’s %s: the version it was read at, and `undefined` as the two before',
    async (_act, hook, path) => {
      const body = { version: 2 };
      vi.mocked(post).mockResolvedValueOnce(issueCancelled()).mockResolvedValueOnce(undefined);
      await expect(press(hook, { id: 'si-1', body })).resolves.toEqual(issueCancelled());
      expect(post).toHaveBeenCalledExactlyOnceWith(
        `/administration/stock-issues/si-1/${path}`,
        body,
      );
      await expect(press(hook, { id: 'si-1', body })).resolves.toBeUndefined();
    },
  );
});
