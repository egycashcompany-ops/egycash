// Public surface of the Leave Requests feature (ADR-003 barrel).
export { leaveRequestService, type LeaveCallerFlags } from './leave-request.service';
export { leaveCallerFlags } from './leave-request.caller';
export { leaveRequestRepository, type LeaveSpanTaken } from './leave-request.repository';
export { toLeaveRequestDto } from './leave-request.mapper';
export { buildLeaveCalendarRouter, buildLeaveRequestsRouter } from './leave-request.routes';
export { ensureLeaveAttachmentsCategory } from './leave-request.files';
export { registerLeaveRequestDesk } from './leave-request.desk';
export { leaveRequestFileAuthorizer } from './leave-request.file-access';
export { LeaveRequestModel, type LeaveRequestDoc } from './leave-request.model';
export { officerLeaveTypeProblem, type OfficerLeaveTypeProblem } from './officer-leave-types';
export { loadLeaveDeciders, setLeaveCoverage, type LeaveCoverage } from './leave-deciders';
