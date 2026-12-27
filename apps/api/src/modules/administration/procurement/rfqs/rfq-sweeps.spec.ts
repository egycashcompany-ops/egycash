// The RFQs' daily sweep (P3 plan §11, §12.2; P3.8): its declaration as the manifest writes it; an RFQ
// due from the Cairo day after its response day, whatever the hour, in winter and in summer; its
// issuer told under one key whatever day the run is; an RFQ that moved on between its page's read and
// its send telling nobody; the `_id` cursor across pages; one RFQ's failure passed over, and the run
// failed once the rest are swept; one line of what a run did; and nothing written.
//
// The platform barrels are mocked, as the isolation spec admits only barrel paths, and the module's
// own notices and loop run for real on them. What the notification service then does with a key it
// has seen, and with one two runs send at once, is the integration suite's.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RFQ_CONTENT_EDITABLE } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { statusesWhere } from '../../shared/lifecycle';
import type { AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  findById: vi.fn(),
  writes: {
    create: vi.fn(),
    updateById: vi.fn(),
    moveStatus: vi.fn(),
    linkSignedCopy: vi.fn(),
    touch: vi.fn(),
  },
  notify: vi.fn(),
  record: vi.fn(),
  publish: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
}));

vi.mock('./rfq.repository', () => ({
  ISSUED_RFQ_PAGE: 100,
  administrationRfqRepository: {
    issuedAfter: mocks.after,
    findById: mocks.findById,
    ...mocks.writes,
  },
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
// The close's notice reads who holds a key, the RFQ's quotations and their files; a reminder reads
// none of them.
vi.mock('../../../../platform/rbac', () => ({ rbacService: {} }));
vi.mock('../../../../platform/files', () => ({ fileService: {} }));
vi.mock('../quotations/index', () => ({ administrationQuotationService: {}, isExpired: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
vi.mock('../../../../infrastructure/logging/logger', () => ({
  logger: { warn: mocks.warn, info: mocks.info, error: vi.fn(), debug: vi.fn() },
}));

const { responseDayOver, rfqSweeps } = await import('./rfq-sweeps');
const { RFQ_TRANSITIONS } = await import('./rfq-lifecycle');

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (relative: string): string => readFileSync(join(HERE, relative), 'utf8');

const ISSUER = '64a0000000000000000000a1';
const OTHER = '64a0000000000000000000a2';
const BIDDING_DUE = 'administration.rfq.biddingDue';
/** 08:00 in Cairo on 2026-11-29 (UTC+2 in November): the run's one instant. */
const NOW = new Date('2026-11-29T06:00:00.000Z');
/** The last instant of the day before, in Cairo, and the first of the day itself. */
const YESTERDAY = new Date('2026-11-28T21:59:59.999Z');
const TODAY = new Date('2026-11-28T22:00:00.000Z');

let serial = 0;
/** An issued RFQ, its response day over unless a case gives another. */
const issued = (over: Partial<AdministrationRfqDoc> = {}): AdministrationRfqDoc => {
  serial += 1;
  return {
    _id: new Types.ObjectId((0x2000 + serial).toString(16).padStart(24, '0')),
    number: `RFQ-2026-${String(serial).padStart(6, '0')}`,
    status: 'issued',
    responseDueAt: YESTERDAY,
    issuedByUserId: new Types.ObjectId(ISSUER),
    ...over,
  } as unknown as AdministrationRfqDoc;
};

/** The store both reads answer from: a page of the issued after `lastId`, and one RFQ by its id. */
const storeOf = (store: AdministrationRfqDoc[]): void => {
  mocks.after.mockImplementation((lastId: Types.ObjectId | null) =>
    // A sweep that never moved its cursor would read the first page for ever: fail it instead.
    mocks.after.mock.calls.length > 10
      ? Promise.reject(new Error('the sweep keeps reading pages'))
      : Promise.resolve(
          store
            .filter((doc) => doc.status === 'issued')
            .filter((doc) => lastId === null || String(doc._id) > String(lastId))
            .slice(0, 100)
            // As the page held it: what an act changes later is not in it.
            .map((doc) => ({ ...doc })),
        ),
  );
  mocks.findById.mockImplementation((id: string) =>
    Promise.resolve(store.find((doc) => String(doc._id) === id) ?? null),
  );
};

/** Every notice sent: its template, whom it tells, the RFQ it opens and its key. */
const sent = () =>
  mocks.notify.mock.calls.map((call) => {
    const [input, options] = call as [
      { template: string; to: { userId: string }; entityRef: { entityId: string } },
      { idempotencyKey?: string } | undefined,
    ];
    return {
      template: input.template,
      to: input.to.userId,
      rfq: input.entityRef.entityId,
      key: options?.idempotencyKey,
    };
  });
const reminderOf = (doc: AdministrationRfqDoc, to = ISSUER) => ({
  template: BIDDING_DUE,
  to,
  rfq: String(doc._id),
  key: `${BIDDING_DUE}:${String(doc._id)}`,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.notify.mockResolvedValue([]);
});

describe('the declaration (P3 plan §11)', () => {
  it('is a task of its own between the purchase requests’ and the documents’ after them, at their hour, retried by default', () => {
    const manifest = read('../../administration.module.ts');
    const tasks = manifest.slice(manifest.indexOf('scheduledTasks: ['));
    const entries = tasks.slice(0, tasks.indexOf('\n  ],')).split('\n    {\n').slice(1);
    expect(entries).toHaveLength(4);
    const [, declaration = ''] = entries;
    expect(declaration).toContain("key: 'administration.rfqBiddingDue'");
    expect(declaration).toContain("cron: '0 6 * * *'");
    expect(declaration).toContain("ownerService: 'administration'");
    expect(declaration).toContain('await rfqSweeps.run();');
    expect(declaration).not.toContain('retry');
  });
});

describe('when an RFQ is due (P3 plan §11)', () => {
  it.each([
    // The day turns at Cairo's midnight: 22:00 UTC in winter, 21:00 in summer.
    ['2026-11-28T21:59:59.999Z', '2026-11-29', true],
    ['2026-11-28T22:00:00.000Z', '2026-11-29', false],
    ['2026-07-15T20:59:59.999Z', '2026-07-16', true],
    ['2026-07-15T21:00:00.000Z', '2026-07-16', false],
    // The night the clocks go back, 2026-10-29, is an hour longer.
    ['2026-10-29T21:30:00.000Z', '2026-10-30', true],
    ['2026-10-29T22:00:00.000Z', '2026-10-30', false],
    // On the day itself its hour may have passed, and it is not due; days later it still is.
    ['2026-11-29T05:00:00.000Z', '2026-11-29', false],
    ['2026-11-20T08:00:00.000Z', '2026-11-29', true],
    ['2026-11-30T08:00:00.000Z', '2026-11-29', false],
  ])('one answered by %s is due on %s: %s', (at, today, due) => {
    expect(responseDayOver({ responseDueAt: new Date(at) }, today)).toBe(due);
  });

  it('one with no response time, which no issued RFQ is, never is', () => {
    expect(responseDayOver({ responseDueAt: null }, '2026-11-29')).toBe(false);
  });

  it('a response time cannot move once sent, so one key per RFQ is enough', () => {
    // Only a draft's content is edited, and nothing goes back to a draft.
    expect(statusesWhere(RFQ_CONTENT_EDITABLE)).toEqual(['draft']);
    expect(RFQ_TRANSITIONS.filter((row) => row.to === 'draft').map((row) => row.from)).toEqual([
      null,
    ]);
  });
});

describe('a run (P3 plan §11)', () => {
  it('tells each due RFQ’s issuer, and nobody of one that is not due yet', async () => {
    const mine = issued();
    const today = issued({ responseDueAt: TODAY });
    const theirs = issued({ issuedByUserId: new Types.ObjectId(OTHER) });
    storeOf([mine, today, theirs]);
    await rfqSweeps.run(NOW);
    expect(sent()).toEqual([reminderOf(mine), reminderOf(theirs, OTHER)]);
    // Only a due one is read a second time.
    expect(mocks.findById.mock.calls).toEqual([[String(mine._id)], [String(theirs._id)]]);
    expect(mocks.info).toHaveBeenCalledWith(
      { module: 'administration', swept: 3, due: 2, notDue: 1, movedOn: 0, failed: 0 },
      'the RFQ sweep is done',
    );
  });

  it('sends under the same key whatever day it runs, so a rerun, a later morning and a missed one all come to one notice', async () => {
    const doc = issued();
    storeOf([doc]);
    // That morning, again that day, the next, and the first run after a week with none.
    for (const at of [NOW, '2026-11-29T21:59:00Z', '2026-11-30T06:00:00Z', '2026-12-07T06:00:00Z'])
      await rfqSweeps.run(new Date(at));
    expect(sent()).toEqual(Array.from({ length: 4 }, () => reminderOf(doc)));
  });

  it.each(['evaluating', 'cancelled', 'awarded'] as const)(
    'one that became %s after its page was read tells nobody, and the rest are told',
    async (status) => {
      const moved = issued();
      const open = issued();
      storeOf([moved, open]);
      mocks.findById.mockImplementationOnce(() => {
        moved.status = status;
        return Promise.resolve(moved);
      });
      await rfqSweeps.run(NOW);
      expect(sent()).toEqual([reminderOf(open)]);
      expect(mocks.info).toHaveBeenCalledWith(
        expect.objectContaining({ swept: 2, due: 1, movedOn: 1, failed: 0 }),
        'the RFQ sweep is done',
      );
    },
  );

  it('one no longer on file by then tells nobody either', async () => {
    storeOf([issued()]);
    mocks.findById.mockResolvedValueOnce(null);
    await rfqSweeps.run(NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('pages by `_id`: an RFQ closed mid-run skips none after it, and none is swept twice', async () => {
    const store = Array.from({ length: 205 }, () => issued());
    storeOf(store);
    const byId = mocks.findById.getMockImplementation() as (id: string) => Promise<unknown>;
    let asked = 0;
    mocks.findById.mockImplementation((id: string) => {
      asked += 1;
      // While the 50th is swept, one already told is closed and so is one of the next page: an
      // offset would then start that page one late and skip the 101st.
      if (asked === 50) {
        for (const doc of [store[29], store[119]]) if (doc !== undefined) doc.status = 'evaluating';
      }
      return byId(id);
    });
    await rfqSweeps.run(NOW);
    expect(sent().map((notice) => notice.rfq)).toEqual(
      store.filter((doc) => doc !== store[119]).map((doc) => String(doc._id)),
    );
    // Three pages: from the start, after the 100th, after the last of the second page.
    expect(
      mocks.after.mock.calls.map((call) => (call[0] === null ? null : String(call[0]))),
    ).toEqual([null, String(store[99]?._id), String(store[200]?._id)]);
  });

  it('one that cannot be read or told is logged and passed over; the rest are told, and then the run fails, for the scheduler to retry', async () => {
    const unread = issued();
    const unsent = issued();
    const told = issued();
    storeOf([unread, unsent, told]);
    mocks.findById.mockRejectedValueOnce(new Error('database unavailable'));
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    await expect(rfqSweeps.run(NOW)).rejects.toThrow('the RFQ sweep could not sweep 2 RFQ(s)');
    expect(sent()).toEqual([reminderOf(unsent), reminderOf(told)]);
    for (const doc of [unread, unsent]) {
      expect(mocks.warn).toHaveBeenCalledWith(
        { module: 'administration', rfqId: String(doc._id), err: expect.any(Error) },
        'the RFQ sweep could not sweep one RFQ',
      );
    }
    expect(mocks.info).toHaveBeenCalledWith(
      { module: 'administration', swept: 3, due: 1, notDue: 0, movedOn: 0, failed: 2 },
      'the RFQ sweep is done',
    );
  });

  it('writes nothing: no RFQ, no audit row, no signal — it only notifies', async () => {
    storeOf([issued()]);
    await rfqSweeps.run(NOW);
    expect(mocks.notify).toHaveBeenCalledOnce();
    for (const write of Object.values(mocks.writes)) expect(write).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
    // And by source: its two reads are all it asks of the repository.
    const source = read('rfq-sweeps.ts');
    expect([...source.matchAll(/repository\.(\w+)\(/g)].map((m) => m[1])).toEqual([
      'issuedAfter',
      'findById',
    ]);
    expect(source).not.toMatch(/rfq-audit|platform\/audit|unitOfWork/);
  });

  it('the page read is the repository’s: open bidding only, after the cursor, in `_id` order, 100 rows, unscoped', () => {
    const source = read('rfq.repository.ts');
    expect(source).toContain('export const ISSUED_RFQ_PAGE = 100;');
    const method = source.slice(source.indexOf('async issuedAfter('));
    const body = method.slice(0, method.indexOf('\n  }\n'));
    expect(body).toContain('this.baseFilter(undefined, {');
    expect(body).toContain('status: { $in: statusesWhere(RFQ_TAKES_QUOTATIONS) }');
    expect(body).toContain('_id: { $gt: lastId }');
    expect(body).toContain('.sort({ _id: 1 })');
    expect(body).toContain('.limit(ISSUED_RFQ_PAGE)');
    expect(body).not.toMatch(/\.skip\(/);
  });
});
