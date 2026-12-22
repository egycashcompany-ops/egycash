// What the RFQ answers to the features it reads registers as this index loads, with the manifest
// (design §3.6): the item's unit lock, and the purchase request's citations.
import './rfq-citations';
import './rfq-item-lock';

export { buildAdministrationRfqsRouter } from './rfq.routes';
export { ensureRfqNumberCounter } from './rfq.service';
// The seed ensures the quotations' category; the manifest registers the files' authorizer (P3.4).
export { ensureQuotationsCategory, rfqFileAuthorizer } from './rfq-files';
