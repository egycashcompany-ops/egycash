// Every screen of this module speaks for the whole company, so its keys count only at
// `organization` scope: a branch manager given `executiveOverview.view` for one branch must not
// read the other branches' figures through it. The gate is the platform's, which Marketing asks too.
export { companyWide } from '../../../platform/rbac';
