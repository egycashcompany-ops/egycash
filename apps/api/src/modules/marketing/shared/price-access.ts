// "May this reader see these prices?" (design §8) — asked in one place by whatever shows one: the
// contract's page, its papers, the platform's own file links and the price table.
//
// `marketingPrice.view` opens them all. Nobody can approve what they cannot see, so from a document's
// first submission on, whatever became of it since, its prices are open to whoever holds one of the two
// approving keys, or may decide in an approver's place. Every key counts for the whole company only.
import { APPROVAL_OVERRIDE_KEY } from '../../../platform/approvals';
import { ForbiddenError } from '../../../shared/errors';
import { scopeOf, type AuthContext } from '../../../shared/types';

export const holdsForCompany = (ctx: AuthContext, key: string): boolean =>
  scopeOf(ctx, key) === 'organization';

/** `document` null: one that is not there yet, or that was never put to anybody. */
export const seesPrices = (
  ctx: AuthContext,
  document: { submittedAt: Date | null } | null,
): boolean =>
  holdsForCompany(ctx, 'marketingPrice.view') ||
  (document !== null &&
    document.submittedAt !== null &&
    ['marketingContract.approve', 'marketingContract.approveFinal', APPROVAL_OVERRIDE_KEY].some(
      (key) => holdsForCompany(ctx, key),
    ));

export const assertSeesPrices = (
  ctx: AuthContext,
  document: { submittedAt: Date | null } | null,
): void => {
  if (!seesPrices(ctx, document))
    throw new ForbiddenError('the prices are not shown to this reader');
};

/** A text that may state an amount is not written by somebody it is withheld from. */
export const assertMayWriteWithheld = (
  ctx: AuthContext,
  document: { submittedAt: Date | null } | null,
  sent: boolean,
): void => {
  if (sent) assertSeesPrices(ctx, document);
};
