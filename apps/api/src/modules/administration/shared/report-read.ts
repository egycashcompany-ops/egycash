// How the integrity report reads the module's documents (P5 plan §7.15): each collection whole, a batch at a
// time, so that no more than a batch of its lines is in memory; then the few whose figures differ, once
// more, in the transaction that reads the other side of them. Each document's feature answers for its own,
// and the report alone sets one beside another. NO SCOPE: the report is the whole company's.
import { type AdministrationStockMovementKind } from '@ecms/contracts';
import { Types, type ClientSession, type Model, type QueryFilter } from 'mongoose';
import { statusesWhere } from './lifecycle';
import { WHOLE_READ } from './whole-read';

/** How many documents a batch of a walk has. */
export const REPORT_BATCH = 500;

/** The batch that follows `after` in a walk over all of them; or those that `ids` name. */
export type ReportRead =
  { after: string | null } | { ids: readonly string[]; session: ClientSession | null };

/** What a posted document should have moved in its store, line by line: 0 where a line moves nothing. */
export interface PostedDocument {
  id: string;
  number: string | null;
  warehouseId: string;
  lines: {
    lineId: string;
    itemId: string;
    kind: AdministrationStockMovementKind;
    qty: number;
  }[];
}

/** A document's lines, each with the counter that other documents move on it. */
export interface CountedDocument {
  id: string;
  number: string | null;
  lines: { lineId: string; itemId: string; counted: number }[];
}

interface ReportedLine {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
}
interface ReportedRow<Line> {
  _id: Types.ObjectId;
  number: string | null;
  lines: readonly Line[];
}

/** The documents that `filter` finds and `read` asks for, by their ids, with `fields` alone. */
export async function readForReport<TDoc, TRow>(
  model: Model<TDoc>,
  filter: QueryFilter<TDoc>,
  read: ReportRead,
  fields: readonly string[],
): Promise<TRow[]> {
  const again = 'ids' in read;
  const asked = again
    ? { _id: { $in: read.ids.map((id) => new Types.ObjectId(id)) } }
    : read.after === null
      ? {}
      : { _id: { $gt: new Types.ObjectId(read.after) } };
  return (
    model
      .find({ $and: [filter, asked] } as QueryFilter<TDoc>)
      .select([...fields])
      .sort({ _id: 1 })
      // 0 is no limit.
      .limit(again ? 0 : REPORT_BATCH)
      .session(again ? read.session : null)
      .setOptions(WHOLE_READ)
      .lean<TRow[]>()
      .exec()
  );
}

/** The sums of a lines' quantity over the documents that `filter` finds, by the id that `by` holds. */
export async function sumOfLines<TDoc>(
  model: Model<TDoc>,
  filter: QueryFilter<TDoc>,
  { by, qty }: { by: string; qty: string },
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> {
  const rows = await model
    .aggregate<{ _id: Types.ObjectId; qty: number }>([
      { $match: filter },
      { $unwind: '$lines' },
      { $group: { _id: `$lines.${by}`, qty: { $sum: `$lines.${qty}` } } },
    ])
    .option(WHOLE_READ)
    .session(session)
    .exec();
  return new Map(rows.map((row) => [String(row._id), row.qty]));
}

/** What finds the documents whose status `posted` says yes of, in every store or in one. */
export const postedIn = <Status extends string>(
  posted: Record<Status, boolean>,
  warehouseId?: string,
): { status: { $in: Status[] }; warehouseId?: Types.ObjectId } => ({
  status: { $in: statusesWhere(posted) },
  ...(warehouseId === undefined ? {} : { warehouseId: new Types.ObjectId(warehouseId) }),
});

/** The rows as posted documents, `moved` saying what a line of theirs should have. */
export const asPosted = <Line extends ReportedLine>(
  rows: readonly (ReportedRow<Line> & { warehouseId: Types.ObjectId })[],
  moved: (line: Line) => { kind: AdministrationStockMovementKind; qty: number },
): PostedDocument[] =>
  rows.map(({ _id, number, warehouseId, lines }) => ({
    id: String(_id),
    number,
    warehouseId: String(warehouseId),
    lines: lines.map((line) => ({
      lineId: String(line._id),
      itemId: String(line.itemId),
      ...moved(line),
    })),
  }));

/** The rows as documents of counted lines, `counted` saying which counter. */
export const asCounted = <Line extends ReportedLine>(
  rows: readonly ReportedRow<Line>[],
  counted: (line: Line) => number,
): CountedDocument[] =>
  rows.map(({ _id, number, lines }) => ({
    id: String(_id),
    number,
    lines: lines.map((line) => ({
      lineId: String(line._id),
      itemId: String(line.itemId),
      counted: counted(line),
    })),
  }));
