export { authService, registerAuthEventHandlers } from './auth.service';
export {
  authenticate,
  authenticateOptional,
  authContext,
  authContextOrNull,
} from './auth.middleware';
export { registerAuthSettings } from './auth.settings';
export { buildAuthRouter } from './auth.routes';
export {
  registerExternalSurface,
  registerExternalWriteSurface,
  externalMayReach,
} from './external-surfaces';
export { registerAuthContextRefiner, type AuthContextRefiner } from './context-refiners';
export { registerPortalIdentityResolver } from './portal-identities';
export {
  registerSelfActivationResolver,
  type SelfActivationQuery,
  type SelfActivationOutcome,
  type SelfActivationRefusal,
} from './self-activation-identities';
export { registerExternalSubjectLabel } from './identity-seams';
export { userSnapshotKey } from './user-snapshot-cache';
export { ACTIVE_BRANCH_HEADER } from './active-branch';
export { allowPasskeysFor } from './passkey-audience';
export { passkeyStore } from './passkey.store';
export {
  attendanceCredentials,
  type AttendanceCredentialAssertionResult,
  type AttendanceCredentialCreationOptions,
  type AttendanceCredentialOwner,
  type AttendanceCredentialRegistrationResult,
  type AttendanceCredentialRequestOptions,
  type StoredAttendanceCredential,
  type VerifiedAttendanceCredential,
} from './attendance-credential';
