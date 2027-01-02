// What the integrity report asks of the material requests (P5 plan §7.15; P6 plan §7.11): what each says was
// issued of it, which of the approved have nothing left to issue, and which of those are approved still, as a
// transaction sees them. Which rows a query finds is the integration suite's.
import { Types, type ClientSession } from 'mongoose';
import { afterEach, expect, it, vi } from 'vitest';
import {
  approvedMaterialRequests,
  issuedCounters,
  materialRequestsLeftOpen,
} from './material-request-reports';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const session = {} as ClientSession;
const APPROVED = { status: { $in: ['approved'] } };

/** A request by its number, and its lines as [asked for, issued, cancelled]. */
const request = (
  n: number,
  ...lines: [qty: number, issuedQty: number, cancelledQty: number][]
) => ({
  _id: id(n),
  number: `MR-2027-00000${String(n)}`,
  lines: lines.map(([qty, issuedQty, cancelledQty], at) => ({
    ...{ _id: id(n * 10 + at), itemId: id(90 + at) },
    ...{ qty, issuedQty, cancelledQty },
  })),
});
const answers = (...requests: ReturnType<typeof request>[]) =>
  vi.spyOn(repository, 'forReport').mockResolvedValue(requests);

afterEach(() => {
  vi.restoreAllMocks();
});

it('what was issued is asked of every request, whatever its status', async () => {
  const forReport = answers(request(1, [5, 5, 0], [4, 1, 3]));
  const [found] = await issuedCounters({ after: null });
  expect(found).toMatchObject({ id: String(id(1)), number: 'MR-2027-000001' });
  expect(found?.lines.map(({ counted }) => counted)).toEqual([5, 1]);
  expect(forReport.mock.calls).toEqual([[{ after: null }]]);
});

it('an approved one has nothing left once each line is issued or cut, and one cut whole has not either', async () => {
  const forReport = answers(
    request(1, [5, 5, 0], [4, 1, 3]),
    request(2, [5, 5, 0], [4, 1, 2]),
    request(3, [8, 0, 8]),
    request(4, [8, 0, 0]),
  );
  expect(await approvedMaterialRequests({ after: null })).toEqual([
    { id: String(id(1)), served: true },
    { id: String(id(2)), served: false },
    { id: String(id(3)), served: true },
    { id: String(id(4)), served: false },
  ]);
  expect(forReport.mock.calls).toEqual([[{ after: null }, APPROVED]]);
});

it('one with nothing left should have closed, as the transaction that reads it again sees it', async () => {
  // Of the second, more was asked for since.
  const forReport = answers(request(1, [5, 5, 0]), request(2, [5, 4, 0]));
  const ids = [1, 2, 3].map((n) => String(id(n)));
  expect(await materialRequestsLeftOpen(ids, session)).toEqual([
    { id: ids[0], number: 'MR-2027-000001' },
  ]);
  expect(forReport.mock.calls).toEqual([[{ ids, session }, APPROVED]]);
});
