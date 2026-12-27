// What the two suites of the races around a goods receipt's posting share (P5 plan §12.2): requests that
// are approved and awarded before any case, how an answer is told where a race may end either way, and what
// is done while an act stands before its transaction.
import { type AdministrationItemDto, type ApiErrorDetail } from '@ecms/contracts';
import {
  setAdministrationHookForTests,
  type AdministrationHookPoint,
} from '../../../src/modules/administration/shared/test-hooks';
import { refusal } from './administration-fixtures';
import {
  NOT_IN_STATUS,
  awarded,
  need,
  ordered,
  type Answer,
  type Award,
  type Bought,
  type Need,
  type Order,
} from './order-closing-world';

/** How many times over each race is run that is left to itself. */
export const TIMES = 2;

let needs: Need[] = [];
let award: Award;
/** So many requests of 8 of an item, and one award for them and whatever else: the slow part of an order. */
export const poolOf = async (
  item: AdministrationItemDto,
  n: number,
  also: readonly Bought[] = [],
): Promise<Award> => {
  needs = [];
  for (let i = 0; i < n; i += 1) needs.push(await need([[item, 8]]));
  award = await awarded([{ for: needs.map((pr) => [pr, 8] as const) }, ...also]);
  return award;
};
/** So many of the requests, which no other case has had. */
export const requests = (n: number): Need[] => {
  const some = needs.splice(0, n);
  if (some.length < n) throw new Error('there is a request for each case');
  return some;
};
/** An issued order for some of them, to one store: the first one's, unless one is named. */
export const orderFor = (
  of: readonly (readonly [pr: Need, qty: number])[],
  to: Pick<Bought, 'store'> = {},
): Promise<Order> => ordered([{ for: of, ...to }], 'issued', award);

/** What `refused` is told of a refusal. */
export type Refusal = [status: number, code: string, details?: string[]];
export const IS_POSTED: Refusal = [422, NOT_IN_STATUS, ['status:posted']];
export const IS_CANCELLED: Refusal = [422, NOT_IN_STATUS, ['status:cancelled']];
export const statuses = (all: readonly Answer[]): number[] =>
  all.map(({ status }) => status).sort();
/** A refusal as its status and what it names, or its code where it names nothing; '' of what landed. */
export const told = (res: Answer): string => {
  if (res.status < 300) return '';
  const { code, details = [] } = refusal(res) as { code: string; details?: ApiErrorDetail[] };
  const named = details.map((one) => `${one.field}:${one.code}`);
  return [res.status, ...(named.length === 0 ? [code] : named)].join(' ');
};

/** What is done while the next act of a kind, a posting unless one is named, stands before its write. */
export const meanwhile = (
  act: () => Promise<unknown>,
  point: AdministrationHookPoint = 'goodsReceipt.post.beforeWrite',
): void => {
  setAdministrationHookForTests(point, async () => {
    await act();
  });
};
