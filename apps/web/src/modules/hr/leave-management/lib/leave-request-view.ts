// What the leave request page shows of a request's approval (leave design §16.2 item 7, PXQ-1):
// pure, so a spec proves each condition without a browser.
//
//   • THE DECISION is the server's answer (`viewer.mayDecide`): the page asks for no rule of its own,
//     and once it is taken, says where the request went next.
//   • THE MANAGER AND HR CARD is drawn on a request with no trail, and beside the trail once HR's
//     step exists, waiting or decided. A request on the chain, or one that left it with no HR step,
//     shows the chain alone.
//   • HANDING IT TO THE MANAGER (leave design §18) is HR's, on a request no manager has seen. The page
//     names who would receive it, and says when there is nobody.
//   • THE SUBSTITUTE («البديل», leave design §17) opens the request to answer, and sees neither the
//     decision nor the approvals: they are between the employee and whoever decides.
//   • ITS HEADING AND LINE say "HR step" and why on a handed-over request, so the card and the
//     chain panel beside it never share the title "Approval chain".
import { type LeaveRequestDto, type Locale } from '@ecms/contracts';
import { readsAsSubstitute } from './leave-substitute';

/** The toast after a decision: what was done, and where the request went when somebody else is next. */
export const decidedToast = (
  status: LeaveRequestDto['status'],
): { title: string; detail: string | null } => {
  if (status === 'rejected') return { title: 'leave.decided.rejected', detail: null };
  if (status === 'pendingHr') {
    return { title: 'leave.decided.passedOn', detail: 'leave.decided.toHr' };
  }
  if (status === 'pendingApproval') {
    return { title: 'leave.decided.passedOn', detail: 'leave.decided.toNextStep' };
  }
  return { title: 'leave.decided.approved', detail: null };
};

/** Whether the manager and HR card is drawn: with no trail, and beside the trail once HR's step exists. */
export const showsDeskCard = (request: LeaveRequestDto): boolean =>
  !readsAsSubstitute(request) &&
  (request.approvalTrail === null || request.approvals.length > 0 || request.pendingStep !== null);

/** Whether the card is a handed-over request's HR step: its own heading and the line that says why. */
export const showsHandedToHr = (request: LeaveRequestDto): boolean =>
  request.approvalTrail !== null && showsDeskCard(request);

/** Who HR would hand the request to, as the dialog names them; null when it offers no such thing. */
export const handOverNames = (request: LeaveRequestDto, locale: Locale): string | null => {
  const names = request.viewer?.handsTo ?? [];
  return names.length === 0
    ? null
    : names.map((name) => name[locale] || name.ar || name.en).join(locale === 'ar' ? '، ' : ', ');
};

/** Whether to say that nobody is the employee's manager: to whoever would hand it over otherwise. */
export const showsNoManager = (request: LeaveRequestDto): boolean =>
  request.viewer?.handsTo?.length === 0;
