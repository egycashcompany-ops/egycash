// The writes of a document on an approval chain (design §5.1.3, A): a decision's append and a return's
// archive. They live in `platform/approval-hosts`, where Marketing's contracts use them too.
export {
  ApprovalHostRepository,
  type ApprovalHostDoc,
  type ChainRead,
} from '../../../platform/approval-hosts';
