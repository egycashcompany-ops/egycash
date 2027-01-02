// Administrative Affairs' material requests over real HTTP, real grants and a real database (P6 plan §4.1
// to §4.4, §7.2, §12.2; P6.1): a draft that a department's requester writes on a store of their own branch,
// changes, files papers with, and cancels or withdraws; its register and its record, by who reads it; and
// what its form offers. A status that a case is not about is planted here, in a past year's series: how a
// request reaches it is `administration-material-request-decisions.spec.ts`'s (P6.2).
//
// What a mocked spec cannot see: the requester and the department read from HR; the department and the
// branch each key really reaches; a store of another branch refused before its retirement is told; a writer
// who may not read, answered with no body; a cancel that meets an edit or another cancel; the platform's
// own file routes asking this document's rule; an item's unit and a store's retirement held by a request.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  type AdministrationCatalogItemDto,
  type AdministrationItemDto,
  type AdministrationMaterialRequestDto,
  type AdministrationRequestableWarehouseDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { hasFileEntityAuthorizer } from '../../src/platform/files/file-authorizers';
import { FileModel } from '../../src/platform/files/file.model';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { AdministrationMaterialRequestModel } from '../../src/modules/administration/warehouses/material-requests/material-request.model';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import {
  administrationApi,
  stopAdministration,
  type AdministrationWorld,
  type WarehouseWorld,
} from './helpers/administration-fixtures';
import {
  actsOf,
  answered,
  as,
  change,
  heldAfterEach,
  item,
  person,
  refused,
  store,
  type Answer,
  type Person,
} from './helpers/stock-adjustment-world';
import {
  BASE,
  BLOCKED,
  CANCEL,
  CREATE,
  EDIT,
  NOT_IN_STATUS,
  RETIRED,
  VIEW,
  at,
  attach,
  bootRequests,
  cancel,
  draft,
  edit,
  line,
  listed,
  plant,
  plantNumbered,
  record,
  requester,
  stored,
  trail,
  withRole,
  write,
  type Detail,
  type Requester,
} from './helpers/material-request-world';

let world: AdministrationWorld;
let wh: WarehouseWorld;
let piece: AdministrationCatalogItemDto;
let box: AdministrationCatalogItemDto;
let asker: Requester;
let colleague: Requester;
let neighbour: Requester;
let away: Requester;
let keeper: Person;
let reader: Person;
let departmentA2Id: string;
/** One store that no case changes, and one of the other branch. */
let cairo: AdministrationWarehouseDto;
let giza: AdministrationWarehouseDto;

const nowhere = () => ({ id: String(new Types.ObjectId()) });

beforeAll(async () => {
  ({ world, wh, piece, box, asker, colleague, neighbour, away, keeper, reader, departmentA2Id } =
    await bootRequests('material-requests'));
  cairo = await store();
  giza = await store({ branchId: world.branchBId });
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** A request moves no stock, whatever a case was about. */
afterEach(heldAfterEach);

it('the seed leaves its series and its files’ rule in place, and its indexes are built', async () => {
  expect(await AdministrationCounterModel.countDocuments({ key: /^materialRequest:/ })).toBe(1);
  expect(hasFileEntityAuthorizer('administration', 'materialRequest')).toBe(true);
  const built = (await AdministrationMaterialRequestModel.collection.indexes()).map(({ name }) =>
    String(name),
  );
  expect(built).toEqual(
    expect.arrayContaining([
      'ux_number',
      'ix_branch_status_created',
      'ix_department_status',
      'ix_requester_created',
      'ix_warehouse_issue',
      'ix_status_issue',
    ]),
  );
});

describe('a draft', () => {
  it('is filed in its requester’s department, on a store of their branch, its copies the server’s', async () => {
    const [pen, paper] = [await item(), await item()];
    const created = await draft(
      cairo,
      [line(pen, 3, { notes: 'للمكتب الأمامي' }), line(paper, 12), line(pen, 1)],
      asker,
      { notes: 'احتياج الشهر' },
    );
    expect(created).toEqual({
      id: expect.any(String) as string,
      ...{ number: null, businessDate: null, submittedAt: null },
      ...{ status: 'draft', issueStatus: 'notIssued' },
      warehouse: {
        warehouseId: cairo.id,
        code: cairo.code,
        name: cairo.name,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      branchId: world.branchAId,
      branchName: { ar: 'فرع أ', en: 'Branch A' },
      departmentId: wh.departmentAId,
      departmentName: { ar: 'المخازن والمشتريات', en: 'Stores and purchasing' },
      requesterUserId: asker.id,
      requesterName: 'موظف asker',
      requester: {
        employeeCode: expect.stringMatching(/^MRQ-/) as string,
        // A planted employee's job title names no row, so the copy has none.
        jobTitle: null,
        departmentId: wh.departmentAId,
        departmentName: { ar: 'المخازن والمشتريات', en: 'Stores and purchasing' },
      },
      notes: 'احتياج الشهر',
      lineCount: 3,
      lines: [
        [pen, 3, 'للمكتب الأمامي'] as const,
        [paper, 12, null] as const,
        // An item may stand on two lines: two needs of it.
        [pen, 1, null] as const,
      ].map(([{ id, code, name }, qty, notes]) => ({
        lineId: expect.any(String) as string,
        ...{ itemId: id, itemCode: code, itemName: name, unitId: piece.id, unitName: piece.name },
        ...{ qty, issuedQty: 0, cancelledQty: 0, notes, unitNow: null, itemInactive: false },
      })),
      attachments: [],
      ...{ approvalTrail: null, approvalRounds: [], submittedBy: null },
      ...{ approvedAt: null, approvedByUserId: null, rejectedAt: null, rejectedByUserId: null },
      ...{ returnedAt: null, returnedByUserId: null, returnReason: null },
      ...{ cancelledAt: null, cancelledByUserId: null, cancelReason: null, closedAt: null },
      ...{ remainderCancelledAt: null, remainderCancelledByUserId: null },
      ...{ remainderCancelReason: null, remainderCancelledAs: null },
      createdAt: expect.any(String) as string,
      version: 0,
      availableActions: [
        { key: 'edit', permission: EDIT, enabled: true, reason: null },
        { key: 'submit', permission: CREATE, enabled: true, reason: null },
        { key: 'withdraw', permission: VIEW, enabled: true, reason: null },
      ],
    });
    expect(new Set(created.lines.map(({ lineId }) => lineId)).size).toBe(3);
    expect(await record(created)).toEqual(created);
    expect(await trail(created)).toMatchObject([
      {
        action: 'create',
        changes: expect.arrayContaining([
          { field: 'warehouse', old: null, new: cairo.code },
          {
            field: 'lines',
            old: null,
            new: [
              { itemCode: pen.code, unitId: piece.id, qty: 3, notes: 'للمكتب الأمامي' },
              { itemCode: paper.code, unitId: piece.id, qty: 12, notes: null },
              { itemCode: pen.code, unitId: piece.id, qty: 1, notes: null },
            ],
          },
        ]) as unknown,
      },
    ]);
  });

  it('is refused where its caller has no place, before the store is looked at', async () => {
    const inA = { branchId: world.branchAId, departmentId: wh.departmentAId };
    const nobody = await requester('nobody', inA, { employee: null });
    refused(await write(nobody, nowhere()), 422, BLOCKED, ['requester:noEmployee']);
    const unplaced = await requester('unplaced', inA);
    await EmployeeModel.collection.updateOne(
      { _id: new Types.ObjectId(unplaced.employeeId) },
      { $set: { departmentId: null, 'employment.departmentId': null } },
    );
    refused(await write(unplaced, nowhere()), 422, BLOCKED, ['requester:unplaced']);
    const astray = await requester('astray', inA, {
      employee: { ...inA, branchId: world.branchBId },
    });
    refused(await write(astray, nowhere()), 422, BLOCKED, ['requester:placementMismatch']);
    const leaver = await requester('leaver', inA, { employee: { ...inA, status: 'exited' } });
    refused(await write(leaver, nowhere()), 422, 'ADMINISTRATION_EMPLOYEE_EXITED', [
      'requester:exited',
    ]);
  });

  it('is refused outside what the key covers and the top bar chose, then for its store: unknown, another branch’s, retired', async () => {
    const inA = { branchId: world.branchAId, departmentId: wh.departmentAId };
    // Whose key is one department's, and who works in the other.
    const moved = await requester('moved', inA, {
      employee: { branchId: world.branchAId, departmentId: departmentA2Id },
    });
    refused(await write(moved, nowhere()), 403, 'FORBIDDEN');
    refused(await write(keeper, cairo), 403, 'FORBIDDEN');
    const wide = await requester('wide', inA, { scope: 'organization' });
    refused(await write(wide, nowhere(), [], {}, world.branchBId), 400, 'VALIDATION_FAILED', [
      'branchId:OUT_OF_REACH',
    ]);
    answered(await write(wide, cairo, [], {}, world.branchAId), 201);

    refused(await write(asker, nowhere()), 404, 'NOT_FOUND');
    const unknown = [line({ ...nowhere(), unitId: piece.id })];
    refused(await write(asker, giza, unknown), 422, BLOCKED, ['warehouseId:otherBranch']);
    // Even the company's, for the store serves its own branch; and even one that has retired there.
    refused(await write(wide, giza), 422, BLOCKED, ['warehouseId:otherBranch']);
    const [shut, shutThere] = [await store(), await store({ branchId: world.branchBId })];
    for (const one of [shut, shutThere]) await change('/warehouses', one, { isActive: false });
    refused(await write(asker, shutThere), 422, BLOCKED, ['warehouseId:otherBranch']);
    refused(await write(asker, shut, unknown), 422, RETIRED, ['warehouseId:inactive']);
  });

  it('names stock items in use, each in the unit its writer was shown', async () => {
    const [pen, paper] = [await item(), await item()];
    const service = await item({ stockTracked: false });
    const gone = await change('/items', await item(), { isActive: false });
    const ask = (...lines: Record<string, unknown>[]) => write(asker, cairo, lines);
    refused(await ask(line({ ...pen, ...nowhere() }), line(service)), 404, 'NOT_FOUND');
    refused(await ask(line(pen), line(service), line(gone), line(service)), 422, BLOCKED, [
      'lines.1.itemId:notStocked',
      'lines.3.itemId:notStocked',
    ]);
    refused(await ask(line(gone), line(pen, 1, { unitId: box.id })), 422, RETIRED, [
      'lines.0.itemId:inactive',
    ]);
    await change('/items', pen, { unitId: box.id });
    // First saved by a form that was open before the change: three pieces do not become three boxes.
    refused(await ask(line(paper), line(pen)), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
      'lines.1.itemId:unitChanged',
    ]);
    expect((await draft(cairo, [line({ ...pen, unitId: box.id })])).lines).toMatchObject([
      { unitId: box.id, unitName: box.name },
    ]);
  });
});

describe('an edit', () => {
  it('keeps what it does not send, its items’ names refreshed, and replaces the lines it does', async () => {
    const [pen, paper, other] = [await item(), await item(), await store()];
    const created = await draft(cairo, [line(pen), line(paper)], asker, { notes: 'أولى' });
    const [first, second] = created.lines;
    const renamed = { ar: 'قلم جاف أحمر', en: 'Red pen' };
    await change('/items', pen, { name: renamed });
    // The line holds its item's unit (below): what a change of the two at one moment would leave.
    await AdministrationItemModel.updateOne(
      { _id: pen.id },
      { $set: { unitId: new Types.ObjectId(box.id) } },
    ).exec();

    const noted = answered<Detail>(await edit(asker, created, { notes: 'ثانية' }));
    expect(noted).toMatchObject({ version: 1, notes: 'ثانية', warehouse: { code: cairo.code } });
    // Its quantity was of pieces, and the record says what the item is counted in now.
    expect(noted.lines).toMatchObject([
      {
        ...{ lineId: first?.lineId, itemName: renamed, unitId: piece.id },
        unitNow: { unitId: box.id, unitName: box.name },
      },
      { lineId: second?.lineId, unitId: piece.id, unitNow: null },
    ]);

    // One kept by its id, one gone, one new; and another store of the branch.
    const edited = answered<Detail>(
      await edit(asker, noted, {
        warehouseId: other.id,
        // A client may write an id in capitals.
        lines: [
          line({ ...pen, id: pen.id.toUpperCase() }, 5, { lineId: first?.lineId.toUpperCase() }),
          line(paper, 1),
        ],
      }),
    );
    expect(edited.warehouse).toMatchObject({ warehouseId: other.id, code: other.code });
    expect(edited.lines).toMatchObject([
      { lineId: first?.lineId, qty: 5, unitId: piece.id },
      { qty: 1, unitId: piece.id },
    ]);
    expect(edited.lines[1]?.lineId).not.toBe(second?.lineId);
    // Counted again in the new unit, by its requester; and the note cleared.
    const counted = answered<Detail>(
      await edit(asker, edited, {
        notes: null,
        lines: [line({ ...pen, unitId: box.id }, 5, { lineId: first?.lineId })],
      }),
    );
    expect(counted).toMatchObject({
      notes: null,
      lines: [{ lineId: first?.lineId, unitId: box.id, unitNow: null }],
    });
    // A save that changed no fact says nothing.
    answered(await edit(asker, counted, {}));
    expect(
      (await trail(created)).slice(1).map(({ changes }) => changes.map(({ field }) => field)),
    ).toEqual([['notes'], ['warehouse', 'lines'], ['notes', 'lines']]);
  });

  it('takes its requester’s name, its store’s and its branch’s as they are now, and no row says so', async () => {
    const renamed = await requester('renamed', {
      branchId: world.branchAId,
      departmentId: wh.departmentAId,
    });
    const other = await store();
    const created = await draft(other, [], renamed);
    await EmployeeModel.collection.updateOne(
      { _id: new Types.ObjectId(renamed.employeeId) },
      { $set: { 'personal.fullNameAr': 'اسم جديد للموظف' } },
    );
    const name = { ar: 'المخزن بعد تسميته', en: 'The store, renamed' };
    await change('/warehouses', other, { name });
    await plant(created, { 'branch.name': { ar: 'اسم قديم', en: 'An old name' } });
    expect(answered<Detail>(await edit(renamed, created, {}))).toMatchObject({
      requesterName: 'اسم جديد للموظف',
      warehouse: { code: other.code, name },
      branchName: { ar: 'فرع أ', en: 'Branch A' },
    });
    expect((await trail(created)).map(({ action }) => action)).toEqual(['create']);
  });

  it('is its requester’s alone: a colleague’s is a 403, and out of the department it is a 404', async () => {
    const created = await draft(cairo, [line(await item())]);
    refused(await edit(colleague, created, { notes: 'x' }), 403, 'FORBIDDEN');
    for (const who of [neighbour, away]) {
      refused(await edit(who, created, { notes: 'x' }), 404, 'NOT_FOUND');
    }
    refused(await edit(keeper, created, { notes: 'x' }), 403, 'FORBIDDEN');
    // A colleague's own says nothing of the version, nor of the status: whose draft it is comes first.
    await plantNumbered(created, { status: 'rejected' });
    refused(await edit(colleague, { ...created, version: 9 }, {}), 403, 'FORBIDDEN');
    expect(await stored(created)).toMatchObject({ __v: 0, notes: null });
  });

  it('answers its status, its version, its store, then its lines', async () => {
    const [pen, shut] = [await item(), await store()];
    const created = await draft(shut, [line(pen)]);
    const [kept] = created.lines;
    const unknown = { lines: [line({ ...nowhere(), unitId: piece.id })] };
    refused(await edit(asker, { ...created, version: 7 }, unknown), 409, 'STALE_DOCUMENT');
    refused(
      await edit(asker, created, { ...unknown, warehouseId: nowhere().id }),
      404,
      'NOT_FOUND',
    );
    refused(await edit(asker, created, { ...unknown, warehouseId: giza.id }), 422, BLOCKED, [
      'warehouseId:otherBranch',
    ]);
    refused(
      await edit(asker, created, {
        lines: [
          line(pen, 1, { lineId: kept?.lineId }),
          line(pen, 1, { lineId: kept?.lineId }),
          line(pen, 1, { lineId: nowhere().id }),
        ],
      }),
      422,
      BLOCKED,
      ['lines.1.lineId:duplicateLine', 'lines.2.lineId:unknownLine'],
    );
    // A store does not retire while a request stands on it (below): what a race of the two would leave.
    const inUse = (isActive: boolean) =>
      AdministrationWarehouseModel.updateOne({ _id: shut.id }, { $set: { isActive } }).exec();
    await inUse(false);
    refused(await edit(asker, created, { notes: 'x' }), 422, RETIRED, ['warehouseId:inactive']);
    await inUse(true);
    await plantNumbered(created, { status: 'pendingApproval' });
    // The status before the version: a retry with a fresh one cannot help.
    refused(await edit(asker, { ...created, version: 7 }, unknown), 422, NOT_IN_STATUS, [
      'status:pendingApproval',
    ]);
  });

  it('keeps a line of an item that has retired since, says so, and takes no new line of it', async () => {
    const [pen, paper] = [await item(), await item()];
    const created = await draft(cairo, [line(pen), line(paper)]);
    await change('/items', pen, { isActive: false });
    const shown = await record(created);
    expect(shown.lines.map(({ itemInactive }) => itemInactive)).toEqual([true, false]);
    const fewer = answered<Detail>(
      await edit(asker, shown, { lines: [line(pen, 1, { lineId: shown.lines[0]?.lineId })] }),
    );
    expect(fewer.lines).toMatchObject([{ qty: 1, itemInactive: true }]);
    // Nor a kept one that is moved to it.
    const moved = answered<Detail>(
      await edit(asker, fewer, { lines: [line(paper, 1, { lineId: fewer.lines[0]?.lineId })] }),
    );
    for (const lineId of [undefined, moved.lines[0]?.lineId]) {
      const again = line(pen, 1, lineId === undefined ? {} : { lineId });
      refused(await edit(asker, moved, { lines: [again] }), 422, RETIRED, [
        'lines.0.itemId:inactive',
      ]);
    }
    // Nothing is asked of a request that left draft: what its items became is not its matter any more.
    await plantNumbered(created, { status: 'rejected' });
    expect((await record(created)).lines).toMatchObject([{ unitNow: null, itemInactive: false }]);
  });
});

describe('a cancel, or its requester’s own withdrawal', () => {
  it('ends a draft that never took a number without a reason, for good', async () => {
    const [mine, asked] = [await draft(cairo), await draft(cairo)];
    for (const [who, doc] of [
      [asker, mine],
      [keeper, asked],
    ] as const) {
      const ended = answered<Detail>(await cancel(who, doc));
      expect(ended).toMatchObject({
        ...{ status: 'cancelled', number: null, version: 1, availableActions: [] },
        ...{ cancelledByUserId: who.id, cancelReason: null },
      });
      expect(ended.cancelledAt).not.toBeNull();
      expect((await trail(doc)).at(-1)).toMatchObject({
        action: 'cancel',
        changes: [{ field: 'status', old: 'draft', new: 'cancelled' }],
      });
      refused(await cancel(who, ended), 422, NOT_IN_STATUS, ['status:cancelled']);
    }
  });

  it('asks its reason once it took a number: a draft that came back from its chain', async () => {
    const created = await draft(cairo);
    const number = await plantNumbered(created, {});
    refused(await cancel(asker, created), 422, 'ADMINISTRATION_REASON_REQUIRED', [
      'reason:required',
    ]);
    // The version comes before the reason.
    refused(await cancel(asker, { ...created, version: 4 }), 409, 'STALE_DOCUMENT');
    expect(answered<Detail>(await cancel(asker, created, ' لم نعد نحتاجه '))).toMatchObject({
      ...{ status: 'cancelled', number, cancelReason: 'لم نعد نحتاجه' },
    });
    expect((await trail(created)).at(-1)?.changes).toContainEqual({
      field: 'reason',
      old: null,
      new: 'لم نعد نحتاجه',
    });
  });

  it('is neither a colleague’s nor another department’s, and ends nothing that has ended', async () => {
    const created = await draft(cairo);
    refused(await cancel(colleague, created), 403, 'FORBIDDEN');
    refused(await cancel(reader, created), 403, 'FORBIDDEN');
    for (const who of [neighbour, away]) refused(await cancel(who, created), 404, 'NOT_FOUND');
    // Nor of one who reads the whole branch and cancels another of its departments'.
    const narrow = await withRole(
      await person('request-narrow', [CANCEL], 'department', {
        branchId: world.branchAId,
        departmentId: departmentA2Id,
      }),
      [VIEW],
      'branch',
    );
    expect(actsOf(await record(created, narrow))).toEqual(['cancel:outOfReach']);
    refused(await cancel(narrow, created), 403, 'FORBIDDEN');
    expect(await stored(created)).toMatchObject({ status: 'draft', __v: 0 });
    for (const status of ['rejected', 'closed'] as const) {
      await plantNumbered(created, { status });
      refused(await cancel(keeper, created, 'x'), 422, NOT_IN_STATUS, [`status:${status}`]);
    }
  });

  it('that meets another cancel says what the request is now; one that meets an edit is stale', async () => {
    const first = await draft(cairo);
    setAdministrationHookForTests('materialRequest.cancel.beforeWrite', async () => {
      answered(await cancel(keeper, first));
    });
    refused(await cancel(asker, first), 422, NOT_IN_STATUS, ['status:cancelled']);
    expect(String((await stored(first)).cancelledByUserId)).toBe(keeper.id);

    const second = await draft(cairo);
    setAdministrationHookForTests('materialRequest.cancel.beforeWrite', async () => {
      answered(await edit(asker, second, { notes: 'x' }));
    });
    refused(await cancel(keeper, second), 409, 'STALE_DOCUMENT');
    expect(await stored(second)).toMatchObject({ status: 'draft', notes: 'x' });
  });
});

describe('who reads it', () => {
  it('its department, its branch and the company; their own alone by who asked; the top bar narrows', async () => {
    const ours = await draft(cairo);
    const theirs = await draft(cairo, [], neighbour);
    const there = await draft(giza, [], away);
    const own = await requester(
      'own',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { scope: 'own', keys: [VIEW] },
    );
    await plant(theirs, { requesterUserId: new Types.ObjectId(own.id) });
    const among = [there.id, theirs.id, ours.id];
    const sees = async (who: Person, query: Record<string, string> = {}, branch?: string) =>
      (await listed(who, query, branch)).filter((id) => among.includes(id));
    expect(await sees(reader), 'newest first').toEqual(among);
    expect(await sees(reader, {}, world.branchBId)).toEqual([there.id]);
    expect(await sees(keeper)).toEqual([theirs.id, ours.id]);
    expect(await sees(asker)).toEqual([ours.id]);
    expect(await sees(colleague)).toEqual([ours.id]);
    expect(await sees(neighbour)).toEqual([theirs.id]);
    expect(await sees(away)).toEqual([there.id]);
    expect(await sees(own), 'what the holder asked for').toEqual([theirs.id]);
    for (const [who, doc] of [
      [asker, theirs],
      [keeper, there],
      [away, ours],
      [own, ours],
    ] as const) {
      refused(await as(who).get(at(doc)), 404, 'NOT_FOUND');
    }
    refused(await as(reader, world.branchBId).get(at(ours)), 404, 'NOT_FOUND');
    const stranger = await person('request-stranger', ['administrationStock.view'], 'organization');
    refused(await as(stranger).get(BASE), 403, 'FORBIDDEN');
  });

  it('finds them by status, by how much was issued, store, department, asker, day and number', async () => {
    const other = await store();
    const [old, late] = [await draft(other, [line(await item())]), await draft(other)];
    const theirs = await draft(other, [line(await item())], neighbour);
    const number = await plantNumbered(old, {
      ...{ status: 'approved', issueStatus: 'partiallyIssued' },
      submittedAt: new Date('2024-05-01T09:00:00.000Z'),
      // A minute before a Cairo day began.
      createdAt: new Date(cairoDayStart('2024-05-02').getTime() - 60_000),
    });
    await plant(late, { createdAt: cairoDayStart('2024-05-02') });
    const found = (query: Record<string, string>, who: Person = reader) =>
      listed(who, { warehouseId: other.id, ...query });
    expect(await found({})).toEqual([theirs.id, late.id, old.id]);
    expect(await found({ status: 'approved,rejected' })).toEqual([old.id]);
    expect(await found({ issueStatus: 'partiallyIssued,fullyIssued' })).toEqual([old.id]);
    // By how much was issued, only those that say it: a draft is kept as not issued, and is not found so.
    expect(await found({ issueStatus: 'notIssued' })).toEqual([]);
    expect(await found({ issueStatus: 'partiallyIssued', status: 'draft,closed' })).toEqual([]);
    expect(await found({ issueStatus: 'partiallyIssued', status: 'draft,approved' })).toEqual([
      old.id,
    ]);
    await plant(theirs, { status: 'approved' });
    expect(await found({ issueStatus: 'notIssued' })).toEqual([theirs.id]);
    await plant(theirs, { status: 'draft' });
    expect(await found({ departmentIds: departmentA2Id })).toEqual([theirs.id]);
    // A company's department is its copies, several at once, and a request of no other is among them.
    const elsewhere = String(new Types.ObjectId());
    expect(await found({ departmentIds: `${departmentA2Id},${elsewhere}` })).toEqual([theirs.id]);
    expect(await found({ departmentIds: `${departmentA2Id},${wh.departmentAId}` })).toEqual([
      theirs.id,
      late.id,
      old.id,
    ]);
    expect(await found({ mine: 'true' }, neighbour)).toEqual([theirs.id]);
    expect(await found({ mine: 'true' }, keeper)).toEqual([]);
    expect(await found({ from: '2024-05-01', to: '2024-05-01' })).toEqual([old.id]);
    expect(await found({ from: '2024-05-02', to: '2024-05-02' })).toEqual([late.id]);
    // The start of the number, in any case; a draft that never took one is found by none.
    expect(await found({ search: number.toLowerCase().slice(0, -1) })).toEqual([old.id]);
    expect(await found({ search: number.slice(3) })).toEqual([]);
    const [, , row] = answered<AdministrationMaterialRequestDto[]>(
      await as(reader).get(`${BASE}?warehouseId=${other.id}`),
    );
    expect(row).toMatchObject({
      ...{ id: old.id, number, status: 'approved', issueStatus: 'partiallyIssued' },
      ...{ requesterName: 'موظف asker', lineCount: 1, submittedAt: '2024-05-01T09:00:00.000Z' },
      departmentName: { ar: 'المخازن والمشتريات', en: 'Stores and purchasing' },
    });
    expect(await record(old)).toMatchObject({ ...row, businessDate: '2024-05-01' });
    expect(row).not.toHaveProperty('lines');
    expect(row).not.toHaveProperty('requester');
  });

  it('offers each reader what they may do with it, and why not', async () => {
    const created = await draft(cairo);
    const acts = async (who: Person) => actsOf(await record(created, who));
    expect(await acts(asker)).toEqual(['edit:on', 'submit:on', 'withdraw:on']);
    expect(await acts(colleague)).toEqual(['edit:notRequester', 'submit:notRequester']);
    expect(await acts(keeper)).toEqual(['cancel:on']);
    expect(await acts(reader)).toEqual([]);
    // A branch's reader whose other keys are one department's: its acts are out of their reach.
    const broad = await withRole(
      await requester('both', { branchId: world.branchAId, departmentId: departmentA2Id }),
      [VIEW, CANCEL],
      'branch',
    );
    expect(actsOf(await record(created, broad))).toEqual([
      'edit:outOfReach',
      'submit:outOfReach',
      'cancel:on',
    ]);
    await plantNumbered(created, { status: 'closed' });
    for (const who of [asker, keeper]) expect(await acts(who)).toEqual([]);
  });

  it('lists an edit as out of reach while the top bar stands on another branch, as the edit itself answers', async () => {
    const wide = await withRole(
      await requester(
        'org-editor',
        { branchId: world.branchAId, departmentId: wh.departmentAId },
        { keys: [VIEW] },
      ),
      [CREATE, EDIT],
      'organization',
    );
    const created = await draft(cairo, [], wide);
    expect(actsOf(await record(created, wide))).toEqual(['edit:on', 'submit:on', 'withdraw:on']);
    // A grant of their own department still reads it there; one of the company reads the branch chosen.
    expect(actsOf(await record(created, wide, world.branchBId))).toEqual([
      'edit:outOfReach',
      'submit:outOfReach',
      'withdraw:on',
    ]);
    refused(await edit(wide, created, { notes: 'x' }, world.branchBId), 404, 'NOT_FOUND');
    answered(await edit(wide, created, { notes: 'x' }));
  });

  it('a requester who may not read is answered with no body, and reads nothing', async () => {
    const blind = await requester(
      'blind',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { keys: [CREATE, EDIT] },
    );
    const other = await store();
    const written = (res: Answer) => {
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(res.text).toBe('');
    };
    written(await write(blind, other, [line(await item())]));
    const row = await AdministrationMaterialRequestModel.findOne({ warehouseId: other.id }).lean();
    const doc = { id: String(row?._id), version: 0 };
    refused(await as(blind).get(at(doc)), 403, 'FORBIDDEN');
    refused(await as(blind).get(BASE), 403, 'FORBIDDEN');
    written(await edit(blind, doc, { notes: 'x' }));
    written(await attach(blind, { ...doc, version: 1 }));
    // A withdrawal is found under the key that reads, which they have not.
    refused(await cancel(blind, { ...doc, version: 2 }), 403, 'FORBIDDEN');
    expect(await stored(doc)).toMatchObject({ notes: 'x', attachments: [{}] });
  });
});

describe('its files (P6 plan §4.3; OD-76 A)', () => {
  const path = (doc: { id: string }, attachmentId: string) =>
    `${at(doc)}/attachments/${attachmentId}`;

  it('are its requester’s to add and take off while it is a draft, and its readers’ to open', async () => {
    const created = await draft(cairo);
    const linked = answered<Detail>(await attach(asker, created), 201);
    expect(linked).toMatchObject({
      version: 1,
      attachments: [
        {
          ...{ categoryKey: 'administration-request-attachments', label: 'صورة التلف' },
          ...{ fileName: 'صورة التلف.pdf', mime: 'application/pdf', addedByUserId: asker.id },
        },
      ],
    });
    const attachmentId = linked.attachments[0]?.attachmentId ?? '';
    for (const who of [asker, colleague, keeper, reader]) {
      const read = await as(who).get(path(created, attachmentId)).buffer(true);
      expect(read.status).toBe(200);
      expect(read.headers['cache-control']).toBe('private, no-store');
    }
    for (const who of [neighbour, away]) {
      refused(await as(who).get(path(created, attachmentId)), 404, 'NOT_FOUND');
      refused(await attach(who, linked), 404, 'NOT_FOUND');
    }
    refused(await attach(colleague, linked), 403, 'FORBIDDEN');
    refused(await attach(keeper, linked), 403, 'FORBIDDEN');
    refused(await attach(asker, created), 409, 'STALE_DOCUMENT');
    refused(
      await attach(asker, linked, 'ملف', {
        buffer: Buffer.from('PK'),
        filename: 'x.zip',
        contentType: 'application/zip',
      }),
      422,
      'FILE_TYPE_NOT_ALLOWED',
    );
    const without = answered<Detail>(
      await as(asker).delete(`${path(created, attachmentId)}?version=1`),
    );
    expect(without).toMatchObject({ version: 2, attachments: [] });
    const said = 'administration-request-attachments:صورة التلف';
    expect((await trail(created)).slice(1).map(({ changes }) => changes)).toEqual([
      [{ field: 'attachment', old: null, new: said }],
      [{ field: 'attachment', old: said, new: null }],
    ]);
  });

  it('stand as its approvers read them: once it has left draft no route changes one, the platform’s own among them', async () => {
    const created = await draft(cairo);
    const linked = answered<Detail>(await attach(asker, created), 201);
    const attachmentId = linked.attachments[0]?.attachmentId ?? '';
    const fileId = String((await stored(created)).attachments[0]?.fileId);
    expect((await FileModel.findById(fileId).lean().exec())?.entityRef).toEqual({
      ...{ moduleId: 'administration', entityType: 'materialRequest', entityId: created.id },
    });
    const signed = (req: request.Test) => req.set('Authorization', `Bearer ${asker.token}`);
    const files = `/api/v1/platform/files/${fileId}`;
    const replace = () =>
      signed(request(world.app).post(`${files}/replace`)).attach(
        'file',
        Buffer.from('%PDF-1.4 another'),
        { filename: 'another.pdf', contentType: 'application/pdf' },
      );
    for (const status of ['pendingApproval', 'approved', 'rejected', 'cancelled'] as const) {
      await plantNumbered(created, { status });
      const ended = [`status:${status}`];
      refused(await attach(asker, linked), 422, NOT_IN_STATUS, ended);
      refused(
        await as(asker).delete(`${path(created, attachmentId)}?version=1`),
        422,
        NOT_IN_STATUS,
        ended,
      );
      refused(await replace(), 403, 'FORBIDDEN');
      refused(await signed(request(world.app).delete(files)), 403, 'FORBIDDEN');
      expect((await record(created)).attachments, status).toHaveLength(1);
    }
    await plant(created, { status: 'draft' });
    expect((await replace()).status).toBe(201);
  });
});

describe('what its form offers', () => {
  const offered = async (who: Person, query = '') =>
    answered<AdministrationRequestableWarehouseDto[]>(
      await as(who).get(`${BASE}/warehouses${query}`),
    );

  it('the stores in use of the branch its requester works in, whoever keeps them, by code', async () => {
    // Made last, and first by its code; one that has retired; and one of another department.
    const shut = await change('/warehouses', await store(), { isActive: false });
    const theirs = await store({ departmentId: wh.departmentAId });
    const front = await store({ code: 'AA-0002' });
    const all = await offered(neighbour);
    const codes = all.map(({ code }) => code);
    expect(codes).toEqual([...codes].sort());
    expect(all[0]).toEqual({ warehouseId: front.id, code: front.code, name: front.name });
    const ids = all.map(({ warehouseId }) => warehouseId);
    expect(ids).toEqual(expect.arrayContaining([cairo.id, theirs.id, front.id]));
    for (const { id } of [shut, giza]) expect(ids).not.toContain(id);
    expect((await offered(away)).map(({ warehouseId }) => warehouseId)).toContain(giza.id);
    // It offers no more than a create takes: nobody's without a place, nor another branch's top bar.
    refused(await as(keeper).get(`${BASE}/warehouses`), 403, 'FORBIDDEN');
    const lost = await requester(
      'lost',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { employee: null },
    );
    refused(await as(lost).get(`${BASE}/warehouses`), 422, BLOCKED, ['requester:noEmployee']);
    const chosen = await requester(
      'chosen',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { scope: 'organization' },
    );
    refused(await as(chosen, world.branchBId).get(`${BASE}/warehouses`), 400, 'VALIDATION_FAILED', [
      'branchId:OUT_OF_REACH',
    ]);
  });

  it('for a draft, the stores of the branch it was filed in, though its requester has moved', async () => {
    const mover = await requester('mover', {
      branchId: world.branchAId,
      departmentId: wh.departmentAId,
    });
    const created = await draft(cairo, [], mover);
    const inB = {
      branchId: new Types.ObjectId(world.branchBId),
      departmentId: new Types.ObjectId(wh.departmentBId),
    };
    await EmployeeModel.collection.updateOne(
      { _id: new Types.ObjectId(mover.employeeId) },
      {
        $set: {
          ...inB,
          'employment.branchId': inB.branchId,
          'employment.departmentId': inB.departmentId,
        },
      },
    );
    const ids = (await offered(mover, `?materialRequestId=${created.id}`)).map(
      ({ warehouseId }) => warehouseId,
    );
    expect(ids).toContain(cairo.id);
    expect(ids).not.toContain(giza.id);
    // And it stays filed where it was made.
    const noted = answered<Detail>(await edit(mover, created, { notes: 'x' }));
    expect(noted).toMatchObject({
      ...{ branchId: world.branchAId, departmentId: wh.departmentAId },
      requester: { departmentId: wh.departmentAId },
    });
    refused(
      await as(away).get(`${BASE}/warehouses?materialRequestId=${created.id}`),
      404,
      'NOT_FOUND',
    );
    // It is the key that edits which asks for a draft, even of its own.
    const filer = await requester(
      'filer',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { keys: [VIEW, CREATE] },
    );
    const filed = await draft(cairo, [], filer);
    refused(
      await as(filer).get(`${BASE}/warehouses?materialRequestId=${filed.id}`),
      403,
      'FORBIDDEN',
    );
    const editor = await requester(
      'editor',
      { branchId: world.branchAId, departmentId: wh.departmentAId },
      { keys: [VIEW, EDIT] },
    );
    expect(
      (await offered(editor, `?materialRequestId=${filed.id}`)).map(({ code }) => code),
    ).toContain(cairo.code);
  });

  it('the items, by its requester’s own key and no key to the items', async () => {
    const pen = await item();
    const found = answered<AdministrationItemDto[]>(
      await as(asker).get(`/items?isActive=true&stockTracked=true&search=${pen.code}`),
    );
    expect(found.map(({ id }) => id)).toEqual([pen.id]);
    refused(await as(keeper).get('/items'), 403, 'FORBIDDEN');
  });
});

describe('what it holds', () => {
  const admin = () => administrationApi(world.app, world.adminToken);

  it('the unit of an item it names, until it ends with no number', async () => {
    const [pen, paper] = [await item(), await item()];
    const unitOf = ({ id, version }: AdministrationItemDto) =>
      admin().patch(`/items/${id}`, { version, unitId: box.id });
    const created = await draft(cairo, [line(pen)]);
    refused(await unitOf(pen), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
      'unitId:materialRequestLine',
    ]);
    answered(await cancel(asker, created));
    answered(await unitOf(pen));
    await plantNumbered(await draft(cairo, [line(paper)]), { status: 'cancelled' });
    refused(await unitOf(paper), 422, 'ADMINISTRATION_ITEM_UNIT_LOCKED', [
      'unitId:materialRequestLine',
    ]);
  });

  it('its store from retiring, until it ends (OD-70 B)', async () => {
    const shut = await store();
    const retire = () => admin().patch(`/warehouses/${shut.id}`, { version: 0, isActive: false });
    const created = await draft(shut);
    for (const status of ['draft', 'pendingApproval', 'approved'] as const) {
      await plant(created, { status });
      refused(await retire(), 422, 'ADMINISTRATION_DEACTIVATION_BLOCKED', [
        'isActive:openDocument',
      ]);
    }
    await plant(created, { status: 'closed' });
    answered(await retire());
  });
});
