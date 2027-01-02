// What the reports say of the goods that were given out and of those that came back, over real HTTP and a real
// database (P6 plan §7.11, §12.1; P6.5b): what the integrity report compares of a request and of an issue;
// whom an item's card names as the other side of each; and the movements' file, with its asking department.
// Each of the three is its own suite's for every other document: `administration-stock-integrity.spec.ts`,
// `-stock-reports.spec.ts` and `-stock-exports.spec.ts`.
import { Types, type Model } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AdministrationItemCardDto, LocalizedString } from '@ecms/contracts';
import { administrationStockIntegrity } from '../../src/modules/administration/reports';
import { AdministrationMaterialRequestModel } from '../../src/modules/administration/warehouses/material-requests/material-request.model';
import { AdministrationStockIssueModel } from '../../src/modules/administration/warehouses/stock-issues/stock-issue.model';
import {
  plantedStock,
  stockIntegrityHeld,
  stopAdministration,
  type KnownDifference,
} from './helpers/administration-fixtures';
import { sheetOf, tableOf } from './helpers/csv-sheet';
import { commandsOn } from './helpers/explain-plan';
import {
  cancelLeft,
  draft as draftRequest,
  line,
  plantNumbered,
  record as requestRecord,
} from './helpers/material-request-world';
import { answered, as, item, person, store, type Person } from './helpers/stock-adjustment-world';
import { RANGE } from './helpers/stock-export-world';
import {
  askedFor,
  begun as issueBegun,
  heldFor,
  issuesHeldAfterEach,
  posted as issuePosted,
  some,
} from './helpers/stock-issue-world';
import {
  back,
  begun,
  bootStockReturns,
  givenOut,
  posted,
  returnsHeldAfterEach,
  type Issue,
  type Return,
  type ReturnWorld,
} from './helpers/stock-return-world';

let here: ReturnWorld;
let reader: Person;
beforeAll(async () => {
  here = await bootStockReturns('issue-reports');
  reader = await person(
    'stock-reader',
    ['administrationStock.view', 'administrationStock.export'],
    'organization',
  );
}, 300_000);
afterEach(async () => {
  await issuesHeldAfterEach();
  await returnsHeldAfterEach();
});
afterAll(stopAdministration, 60_000);

describe('what the integrity report finds of them (P6 plan §7.11)', () => {
  /** What a hand did to one row, and what the report then finds beside what the world planted; put back after. */
  const byHand = async <T>(
    model: Model<T>,
    { id }: { id: string },
    set: Record<string, unknown>,
    found: readonly KnownDifference[],
    also: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> => {
    const _id = new Types.ObjectId(id) as never;
    const was = await model.collection.findOne({ _id });
    if (was === null) throw new Error('it is there');
    await model.collection.updateOne({ _id }, { $set: set } as never);
    try {
      await stockIntegrityHeld([...(await plantedStock()), ...found]);
      await also();
    } finally {
      await model.collection.replaceOne({ _id }, was as never);
    }
  };
  const counter = (
    figure: KnownDifference['figure'],
    documentId: string,
    itemId: string | undefined,
    expected: number,
    actual: number,
  ): KnownDifference => ({
    ...{ check: 'counters', figure, documentId, warehouseId: null, itemId: itemId ?? '' },
    ...{ expected, actual },
  });
  const differencesOf = async (check: string) =>
    (await administrationStockIntegrity({})).checks.find((one) => one.check === check)?.differences;

  it('what a request says was issued of each line, by its posted issues; and what came back changes none of it', async () => {
    const { giver } = here;
    const of = await askedFor([5, 4, 3]);
    for (const place of [0, 1]) await heldFor(of, place, 5);
    await issuePosted(await issueBegun(of, [some(of, 0, 2), some(of, 1, 1)]));
    const then = await issuePosted(await issueBegun(of, [some(of, 0, 1)]));
    await posted(await begun(then, [back(then, 0, 1)]));
    // A draft gives nothing out.
    await issueBegun(of, [some(of, 1, 1)], giver);
    const [pens, , cups] = of.lines;
    await byHand(
      AdministrationMaterialRequestModel,
      of,
      { 'lines.0.issuedQty': 4 },
      [counter('issuedQty', of.id, pens?.itemId, 3, 4)],
      async () => {
        expect(await differencesOf('counters')).toEqual([
          {
            ...{ figure: 'issuedQty', warehouse: null, expected: 3, actual: 4 },
            item: { id: pens?.itemId, code: pens?.itemCode, name: pens?.itemName },
            document: { kind: 'materialRequest', id: of.id, number: of.number },
          },
        ]);
      },
    );
    // And of a line that no issue gave anything of.
    await byHand(AdministrationMaterialRequestModel, of, { 'lines.2.issuedQty': 1 }, [
      counter('issuedQty', of.id, cups?.itemId, 0, 1),
    ]);
  });

  it('what an issue says came back of each line, by its posted returns', async () => {
    const issue = await givenOut([5, 4]);
    await posted(await begun(issue, [back(issue, 0, 2)]));
    await posted(await begun(issue, [back(issue, 0, 1, { condition: 'damaged' })]));
    await begun(issue, [back(issue, 1, 1)]);
    const [pens, paper] = issue.lines;
    await byHand(
      AdministrationStockIssueModel,
      issue,
      { 'lines.0.returnedQty': 2 },
      [counter('returnedQty', issue.id, pens?.itemId, 3, 2)],
      async () => {
        expect(await differencesOf('counters')).toMatchObject([
          { document: { kind: 'stockIssue', id: issue.id, number: issue.number } },
        ]);
      },
    );
    await byHand(AdministrationStockIssueModel, issue, { 'lines.1.returnedQty': 1 }, [
      counter('returnedQty', issue.id, paper?.itemId, 0, 1),
    ]);
  });

  it('a request that nothing is left to issue of, which should have closed: given out whole, or cut', async () => {
    const whole = (await givenOut([5])).materialRequestId;
    const of = await askedFor([5, 4]);
    await heldFor(of, 0, 5);
    await issuePosted(await issueBegun(of, [some(of, 0, 2)]));
    answered(await cancelLeft(here.keeper, await requestRecord(of)));
    for (const id of [whole, of.id]) {
      const left: KnownDifference = {
        ...{ check: 'requests', figure: 'status', documentId: id, warehouseId: null, itemId: null },
        ...{ expected: 'closed', actual: 'approved' },
      };
      await byHand(
        AdministrationMaterialRequestModel,
        { id },
        { status: 'approved' },
        [left],
        async () => {
          expect(await differencesOf('requests')).toMatchObject([
            { document: { kind: 'materialRequest', id, number: expect.any(String) as string } },
          ]);
        },
      );
    }
    // One that asks for more is as it should be, whatever was given of it.
    const open = await askedFor([5]);
    await heldFor(open, 0, 5);
    await issuePosted(await issueBegun(open, [some(open, 0, 2)]));
    await stockIntegrityHeld(await plantedStock());
  });
});

/** The department that asked, as the issue names it. */
const askedBy = ({ departmentName }: Issue): LocalizedString => {
  if (departmentName === null) throw new Error('it is named');
  return departmentName;
};

/** One item of a store that gave it out and took some of it back, beside what the store began with. */
const moved = async (): Promise<{ issue: Issue; doc: Return }> => {
  const issue = await givenOut([5]);
  const doc = await posted(
    await begun(issue, [back(issue, 0, 2, { reasonCode: 'other', reason: 'انتهى المشروع' })]),
  );
  return { issue, doc };
};

/** Of another department of the same branch, which asks for one item: approved past the routes, and given out. */
const ofMaintenance = async (): Promise<Issue> => {
  const { neighbour } = here;
  const drafted = await draftRequest(await store(), [line(await item(), 3)], neighbour);
  await plantNumbered(drafted, { status: 'approved', approvedAt: new Date() });
  const of = await requestRecord(drafted, neighbour);
  await heldFor(of, 0, 3);
  return issuePosted(await issueBegun(of, [some(of, 0, 3)]));
};

describe('the other side of it on an item’s card (P6 plan §1.3 item 13, §7.11)', () => {
  const query = ({ lines, warehouse }: Issue): string =>
    `itemId=${lines[0]?.itemId ?? ''}&warehouseId=${warehouse.warehouseId}`;

  it('is the department that asked, of an issue and of a return of one; nobody is named, and no reason in its place', async () => {
    const { issue, doc } = await moved();
    const card = answered<AdministrationItemCardDto>(
      await as(reader).get(`/reports/item-card?${query(issue)}`),
    );
    const department = askedBy(issue);
    expect(
      card.rows.map((row) => [row.kind, row.department, row.supplier, row.balanceAfter]),
    ).toEqual([
      ['adjustmentIn', null, null, 5],
      ['issue', department, null, 0],
      ['issueReturn', department, null, 2],
    ]);
    expect(card.rows[2]).toMatchObject({ reasonCode: 'other', reason: 'انتهى المشروع' });
    expect(JSON.stringify(card), 'whoever took the goods').not.toContain('موظف');

    const file = await tableOf(await as(reader).get(`/reports/item-card/export?${query(issue)}`));
    const at = `${issue.warehouse.code} | ${issue.warehouse.name.en}`;
    expect(file.slice(3, -1).map((row) => row.slice(1).join(' | '))).toEqual([
      `${String(issue.number)} | Issue | ${department.en} | ${at} |  | 5 | 0`,
      `${String(doc.number)} | Stock return | ${department.en} | ${at} | 2 |  | 2`,
    ]);
  });

  it('is asked of the issues and of the returns once each, and of neither where no row cites one', async () => {
    const { issue } = await moved();
    const readsOf = async (act: () => Promise<unknown>): Promise<number[]> => {
      let returns = 0;
      const issues = await commandsOn('administration_stock_issues', async () => {
        returns = (await commandsOn('administration_stock_returns', act)).length;
      });
      return [issues.length, returns];
    };
    const ask = (paged = '') => as(reader).get(`/reports/item-card?${query(issue)}${paged}`);
    expect(await readsOf(() => ask())).toEqual([1, 1]);
    expect(await readsOf(() => ask('&pageSize=1'))).toEqual([0, 0]);
    expect(await readsOf(() => ask('&pageSize=1&page=2'))).toEqual([1, 0]);
  });
});

describe('the movements’ file (P6 plan §7.11)', () => {
  it('names the asking department of what was given out and of what came back, and of nothing else', async () => {
    const { issue, doc } = await moved();
    const other = await ofMaintenance();
    // The goods went out on one day of 2024, and what came back did so today.
    const gone = `from=${issue.businessDate ?? ''}&to=${issue.businessDate ?? ''}`;
    const files = await Promise.all(
      [gone, RANGE].map((query) => as(reader).get(`/stock-movements/export?${query}`)),
    );
    for (const file of files) {
      expect((await tableOf(file))[0]?.slice(11, 15)).toEqual([
        'Reason',
        'Reason in words',
        'Asking department',
        'By',
      ]);
    }
    const rows = (await Promise.all(files.map(sheetOf))).flat();
    const said = (number: string | null) =>
      rows
        .filter((row) => row['Document number'] === String(number))
        .map((row) => [row.Movement, row['Reason in words'], row['Asking department']]);
    expect(said(issue.number)).toEqual([['Issue', '', askedBy(issue).en]]);
    expect(said(doc.number)).toEqual([['Stock return', 'انتهى المشروع', askedBy(issue).en]]);
    expect(said(other.number)).toEqual([['Issue', '', 'Maintenance']]);
    const others = rows.filter(
      ({ Movement }) => !['Issue', 'Stock return'].includes(String(Movement)),
    );
    expect(others.length).toBeGreaterThan(0);
    expect(others.map((row) => row['Asking department'])).toEqual(others.map(() => ''));
  });
});
