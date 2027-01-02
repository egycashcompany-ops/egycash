// What the return answers to its store and to its issue registers as this index loads, with the manifest.
import './stock-return-issue-answer';
import './stock-return-warehouse-hold';

export { stockReturnFileAuthorizer } from './stock-return-files';
// What the integrity report asks: what each posted return should have put back.
export { postedStockReturnLines } from './stock-return-reports';
export { buildAdministrationStockReturnsRouter } from './stock-return.routes';
export { ensureStockReturnNumberCounter } from './stock-return.service';
