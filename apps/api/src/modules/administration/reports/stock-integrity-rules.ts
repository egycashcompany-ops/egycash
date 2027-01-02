// What the integrity report sets side by side (P5 plan §7.15), in quantities alone: a pair's movements and
// its balance, a posted document's lines and its movements, a line's counter and what the documents add up
// to. Each is asked from both sides, and one that stands on one side alone has 0 on the other. Pure: the
// reads are in `stock-integrity.ts`.
import {
  directionOf,
  type AdministrationStockDifferenceDto,
  type AdministrationStockDocumentKind,
} from '@ecms/contracts';
import type { CountedDocument, PostedDocument } from '../shared/report-read';
import type { MovedLeg, StockBooks } from '../warehouses/stock/index';

/** A difference before its store and its item are named. */
export interface StockDifference extends Omit<
  AdministrationStockDifferenceDto,
  'warehouse' | 'item'
> {
  warehouseId: string | null;
  itemId: string | null;
}

export interface Compared {
  compared: number;
  differences: StockDifference[];
}

/** Each pair of either side: what its movements add up to and how many they are, then what its row says. */
export const compareBooks = (movements: StockBooks, balances: StockBooks): Compared => {
  const pairs = new Map([...movements, ...balances]);
  return {
    compared: pairs.size,
    differences: [...pairs].flatMap(([key, { warehouseId, itemId }]) =>
      (['onHandQty', 'moveSeq'] as const).flatMap((figure) => {
        const expected = movements.get(key)?.[figure] ?? 0;
        const actual = balances.get(key)?.[figure] ?? 0;
        return expected === actual
          ? []
          : [{ figure, warehouseId, itemId, document: null, expected, actual }];
      }),
    ),
  };
};

/**
 * Each line of these documents, all of them posted, and the movements that cite any of them or another: what
 * the line should have moved, then what was moved. Both are summed under the line, the store, the item, the
 * kind and the direction, so a line that moved in another store is two differences, and a movement whose
 * document is not posted, or has no such line, is one.
 */
export const compareDocuments = (
  kind: AdministrationStockDocumentKind,
  documents: readonly PostedDocument[],
  legs: readonly MovedLeg[],
): Compared => {
  const sides = new Map<string, StockDifference & { expected: number; actual: number }>();
  const sideOf = (
    { id, number }: { id: string; number: string | null },
    leg: Pick<MovedLeg, 'lineId' | 'warehouseId' | 'itemId' | 'kind' | 'direction'>,
  ): { expected: number; actual: number } => {
    const { lineId, warehouseId, itemId } = leg;
    const key = [id, lineId, warehouseId, itemId, leg.kind, leg.direction].join(':');
    const side = sides.get(key) ?? {
      figure: 'movedQty',
      warehouseId,
      itemId,
      document: { kind, id, number },
      expected: 0,
      actual: 0,
    };
    sides.set(key, side);
    return side;
  };
  for (const { warehouseId, lines, ...document } of documents) {
    for (const { qty, ...line } of lines) {
      const direction = directionOf(line.kind, 'onHand');
      sideOf(document, { ...line, warehouseId, direction }).expected += qty;
    }
  }
  const numbers = new Map(documents.map(({ id, number }) => [id, number]));
  for (const leg of legs) {
    const number = numbers.get(leg.docId) ?? leg.docNumber;
    sideOf({ id: leg.docId, number }, leg).actual += leg.qty;
  }
  return {
    compared: sides.size,
    differences: [...sides.values()].filter(({ expected, actual }) => expected !== actual),
  };
};

/** Each line of these documents: what `added` says other documents did to it, then its own counter. */
export const compareCounters = (
  of: {
    kind: 'purchaseOrder' | 'purchaseRequest' | 'goodsReceipt' | 'materialRequest' | 'stockIssue';
    figure: 'receivedQty' | 'orderedQty' | 'returnedQty' | 'issuedQty';
  },
  documents: readonly CountedDocument[],
  added: ReadonlyMap<string, number>,
): Compared => ({
  compared: documents.reduce((sum, { lines }) => sum + lines.length, 0),
  differences: documents.flatMap(({ id, number, lines }) =>
    lines.flatMap(({ lineId, itemId, counted }) => {
      const expected = added.get(lineId) ?? 0;
      return expected === counted
        ? []
        : [
            {
              figure: of.figure,
              warehouseId: null,
              itemId,
              document: { kind: of.kind, id, number },
              expected,
              actual: counted,
            },
          ];
    }),
  ),
});

/** What a request of either kind is, once it is approved and should have closed. */
export const leftOpen =
  (kind: 'purchaseRequest' | 'materialRequest') =>
  ({ id, number }: { id: string; number: string | null }): StockDifference => ({
    figure: 'status',
    warehouseId: null,
    itemId: null,
    document: { kind, id, number },
    expected: 'closed',
    actual: 'approved',
  });

const placeOf = ({ document, warehouse, item }: AdministrationStockDifferenceDto): string =>
  [document?.number, document?.id, warehouse?.code, item?.code]
    .map((key) => key ?? '')
    .join('\u0000');

/** By the document's number, or by the store's code and the item's where there is no document. */
export const inReportOrder = (
  a: AdministrationStockDifferenceDto,
  b: AdministrationStockDifferenceDto,
): number => {
  const [mine, other] = [placeOf(a), placeOf(b)];
  return mine === other ? 0 : mine < other ? -1 : 1;
};
