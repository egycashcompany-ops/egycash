// What the RFQ answers to the features it reads registers as this index loads, with the manifest
// (design §3.6): the item's unit lock, and the purchase request's citations.
import './rfq-citations';
import './rfq-item-lock';

export { buildAdministrationRfqsRouter } from './rfq.routes';
export { ensureRfqNumberCounter } from './rfq.service';
// The seed ensures the quotations' file category (P3.4); the manifest registers the files' authorizer.
export { ensureQuotationsCategory, rfqFileAuthorizer } from './rfq-files';
// What a purchase order reads of an award and writes on its RFQ (P4 plan §7.8, P4.4), the function
// that registers its answer to "which orders were written from it?", and the signal after its touch.
export {
  awardOf,
  rfqsReady,
  touchAwarded,
  type AwardedLine,
  type RfqAwardView,
  type WinningQuotation,
} from './rfq-award-reader';
export { registerRfqOrderReader, type RfqOrderReader } from './rfq-orders';
export { signalRfq } from './rfq-audit';
// The daily sweep the manifest schedules (P3 plan §11, P3.8).
export { rfqSweeps } from './rfq-sweeps';
