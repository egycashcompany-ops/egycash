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
} from './self-activation-identities';
export { registerExternalSubjectLabel } from './identity-seams';
export { userSnapshotKey } from './user-snapshot-cache';
export { ACTIVE_BRANCH_HEADER } from './active-branch';
export { allowPasskeysFor } from './passkey-audience';
export { passkeyStore } from './passkey.store';
