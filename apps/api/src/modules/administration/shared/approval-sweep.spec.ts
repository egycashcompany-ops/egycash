// The daily sweep every document on a chain shares (P5 plan §11.2; P5.11a), over a document that is none
// of the module's: whom it waits on reminded, once its wait has crossed a Cairo day; one that nobody can
// decide reported, whatever day its wait began; one that is not due, and one whose department left its
// branch, telling nobody, the second said in the log by the document's own field; every notice of a run
// under one Cairo day; and one that fails holding back none after it, and failing the run at its end.
// Who is told, and what of, are each document's own: their sweeps' specs.
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn() }));
vi.mock('../../../infrastructure/logging/logger', () => ({
  logger: { warn: mocks.warn, info: mocks.info, error: vi.fn(), debug: vi.fn() },
}));
// What the sweep reads of a document is pure; the shared files it is read by reach the platform as they load.
vi.mock('../../../platform/approvals', () => ({ registerApprovalRequestType: vi.fn() }));
vi.mock('../../../platform/organization', () => ({ departmentRepository: {} }));
vi.mock('../../../platform/rbac', () => ({ rbacService: {} }));

const { sweepApprovals } = await import('./approval-sweep');

/** 08:00 in Cairo on 2026-12-24 (UTC+2 in December). */
const NOW = new Date('2026-12-24T06:00:00.000Z');
const TODAY = '2026-12-24';
const APPROVERS = ['u1', 'u2'];

let serial = 0;
/** A document that waits on its chain since the 20th, unless a case says when. */
const waiting = (over: { submittedAt?: Date | null; settled?: string[] } = {}) => {
  serial += 1;
  return {
    _id: new Types.ObjectId(serial.toString(16).padStart(24, '0')),
    submittedAt:
      over.submittedAt === undefined ? new Date('2026-12-20T08:00:00.000Z') : over.submittedAt,
    approvalSteps: (over.settled ?? []).map((at, stepIndex) => ({
      stepIndex,
      decidedAt: new Date(at),
    })),
  };
};
type Waiting = ReturnType<typeof waiting>;

const pageAfter = vi.fn<(lastId: Types.ObjectId | null) => Promise<Waiting[]>>();
const approversOf = vi.fn<(doc: Waiting) => Promise<string[] | null>>();
const remind = vi.fn();
const stuck = vi.fn();
const sweep = (now = NOW): Promise<void> =>
  sweepApprovals<Waiting>(
    {
      name: 'the paper sweep',
      noun: 'paper',
      idField: 'paperId',
      pageAfter,
      approversOf,
      movedMessage: 'the paper left its branch',
      remind,
      stuck,
    },
    now,
  );
const pageOf = (...docs: Waiting[]) => pageAfter.mockResolvedValue(docs);

beforeEach(() => {
  vi.resetAllMocks();
  approversOf.mockResolvedValue(APPROVERS);
  remind.mockResolvedValue(undefined);
  stuck.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('one document', () => {
  it('comes to one of four ends, and the run says in one line how many came to each', async () => {
    const due = waiting();
    const nobodys = waiting();
    const fresh = waiting({ submittedAt: new Date('2026-12-24T05:00:00.000Z') });
    const moved = waiting();
    pageOf(due, nobodys, fresh, moved);
    approversOf.mockImplementation((doc) =>
      Promise.resolve(doc === moved ? null : doc === nobodys ? [] : APPROVERS),
    );

    await sweep();

    const stop = { firstUnsettled: 0, cairoDay: TODAY };
    expect(remind.mock.calls).toEqual([[due, APPROVERS, stop]]);
    expect(stuck.mock.calls).toEqual([[nobodys, stop]]);
    expect(mocks.info.mock.calls).toEqual([
      [
        {
          module: 'administration',
          swept: 4,
          reminded: 1,
          stuck: 1,
          notDue: 1,
          copyMoved: 1,
          failed: 0,
        },
        'the paper sweep is done',
      ],
    ]);
  });

  it.each([
    ['submitted in the last second of yesterday', { submittedAt: '2026-12-23T21:59:59.000Z' }, 0],
    ['submitted in the first of today', { submittedAt: '2026-12-23T22:00:00.000Z' }, null],
    ['moved on yesterday', { settled: ['2026-12-23T21:59:59.000Z'] }, 1],
    ['moved on today, whenever it was sent', { settled: ['2026-12-23T22:00:00.000Z'] }, null],
    [
      'two rungs settled, the last of them today',
      { settled: ['2026-12-21T08:00:00.000Z', '2026-12-24T05:00:00.000Z'] },
      null,
    ],
    ['never sent, so with no wait to count', { submittedAt: null }, null],
  ])(
    '%s',
    async (
      _,
      { submittedAt, settled }: { submittedAt?: string | null; settled?: string[] },
      rung,
    ) => {
      pageOf(
        waiting({
          ...(submittedAt === undefined
            ? {}
            : { submittedAt: submittedAt === null ? null : new Date(submittedAt) }),
          ...(settled === undefined ? {} : { settled }),
        }),
      );
      await sweep();
      // Reminded at the round's first unsettled rung, or not due.
      expect(remind.mock.calls.map(([, , stop]) => stop as unknown)).toEqual(
        rung === null ? [] : [{ firstUnsettled: rung, cairoDay: TODAY }],
      );
      expect(stuck).not.toHaveBeenCalled();
    },
  );

  it('is reported when nobody can decide it, on the day it stopped too: before its day is asked', async () => {
    const [sent, passed] = [
      waiting({ submittedAt: new Date('2026-12-24T05:00:00.000Z') }),
      waiting({ settled: ['2026-12-24T05:30:00.000Z'] }),
    ];
    pageOf(sent, passed);
    approversOf.mockResolvedValue([]);
    await sweep();
    expect(stuck.mock.calls).toEqual([
      [sent, { firstUnsettled: 0, cairoDay: TODAY }],
      [passed, { firstUnsettled: 1, cairoDay: TODAY }],
    ]);
    expect(remind).not.toHaveBeenCalled();
  });

  it('whose department left its branch is stuck to nobody: the log names it by the document’s own field', async () => {
    const moved = waiting();
    pageOf(moved);
    approversOf.mockResolvedValue(null);
    await sweep();
    expect(mocks.warn.mock.calls).toEqual([
      [{ module: 'administration', paperId: String(moved._id) }, 'the paper left its branch'],
    ]);
    expect(remind).not.toHaveBeenCalled();
    expect(stuck).not.toHaveBeenCalled();
  });
});

describe('a run', () => {
  it('is one instant: its last page, read after midnight, is told of under the day it began', async () => {
    // As the worker's clock stands when the run begins, a minute before midnight in Cairo.
    const began = new Date('2026-12-24T21:59:00.000Z');
    vi.useFakeTimers({ now: began, toFake: ['Date'] });
    const first = Array.from({ length: 100 }, () => waiting());
    const last = waiting();
    const sentThatDay = waiting({ submittedAt: new Date('2026-12-24T08:00:00.000Z') });
    pageAfter.mockImplementation((lastId) => {
      if (lastId === null) return Promise.resolve(first);
      vi.setSystemTime(new Date('2026-12-24T22:01:00.000Z'));
      return Promise.resolve([last, sentThatDay]);
    });

    await sweep(began);

    expect(
      new Set(remind.mock.calls.map(([, , stop]) => (stop as { cairoDay: string }).cairoDay)),
    ).toEqual(new Set([TODAY]));
    // The full page and the one after it, and not what was sent within the day the run began.
    expect(remind.mock.calls.map(([doc]) => doc as unknown)).toEqual([...first, last]);
    expect(pageAfter.mock.calls).toEqual([[null], [first.at(-1)?._id]]);
  });

  it('goes on past one that fails, whichever of its steps did, and then fails for the scheduler to retry', async () => {
    const [unread, unsent, unreported, told] = [waiting(), waiting(), waiting(), waiting()];
    pageOf(unread, unsent, unreported, told);
    approversOf.mockImplementation((doc) =>
      doc === unread
        ? Promise.reject(new Error('engine unavailable'))
        : Promise.resolve(doc === unreported ? [] : APPROVERS),
    );
    remind.mockRejectedValueOnce(new Error('notifications unavailable'));
    stuck.mockRejectedValueOnce(new Error('notifications unavailable'));

    await expect(sweep()).rejects.toThrow('the paper sweep could not sweep 3 paper(s)');

    expect(remind.mock.calls.map(([doc]) => doc as unknown)).toEqual([unsent, told]);
    expect(mocks.warn.mock.calls).toEqual(
      [unread, unsent, unreported].map(({ _id }) => [
        { module: 'administration', paperId: String(_id), err: expect.any(Error) as unknown },
        'the paper sweep could not sweep one paper',
      ]),
    );
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({ swept: 4, reminded: 1, stuck: 0, failed: 3 }),
      'the paper sweep is done',
    );
  });
});
