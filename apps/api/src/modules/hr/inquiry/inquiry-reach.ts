// What a reader may read here. `inquiry.view` opens the page and widens nothing: applicants and old
// records still need `applicant.view`, employees `employee.view`, and each group is narrowed by the
// scope of both keys.
import { type InquiryGroup } from '@ecms/contracts';
import { scopeSelector, type AuthContext, type ScopeSelector } from '../../../shared/types';
import { type Reach } from './inquiry.repository';

const PAGE_KEY = 'inquiry.view';
const GROUP_KEY: Record<InquiryGroup, string> = {
  applicants: 'applicant.view',
  employees: 'employee.view',
  past: 'applicant.view',
};

export const holds = (ctx: AuthContext, key: string): boolean => ctx.permissions[key] !== undefined;

export const reachOf = (ctx: AuthContext): Reach => {
  const through = (group: InquiryGroup): ScopeSelector[] | null =>
    holds(ctx, GROUP_KEY[group])
      ? [scopeSelector(ctx, PAGE_KEY), scopeSelector(ctx, GROUP_KEY[group])]
      : null;
  return {
    applicants: through('applicants'),
    employees: through('employees'),
    past: through('past'),
  };
};
