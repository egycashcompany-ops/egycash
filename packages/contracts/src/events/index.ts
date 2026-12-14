// Event name constants + versioned payload schemas (ADR-008, Review R22).
// Every envelope carries `schemaVersion`; consumers are tolerant readers — payload schemas
// are parsed NON-strict (unknown fields ignored), unlike API input which is `.strict()`.
// Breaking payload changes require a new version constant and a deprecation window.
import { z } from 'zod';
import { integer, zod3Number, zod3Record } from '../common/zod-compat.js';
import { objectId, DataScopeSchema } from '../common/index.js';

export const EventEnvelopeSchema = z.object({
  /** Unique event id — consumers dedup on it (idempotency, ADR-008). */
  id: z.string().min(1),
  name: z.string().min(1),
  schemaVersion: zod3Number().check(integer()).min(1),
  occurredAt: z.coerce.date(),
  requestId: z.string().optional(),
  actorId: z.string().optional(),
  // Optional: zod 3 let an `unknown` key be absent; zod 4 requires it unless optional.
  payload: z.unknown().optional(),
});
export type EventEnvelope = z.infer<typeof EventEnvelopeSchema>;

/** `<module>.<entity>.<pastTenseEvent>`; platform events use the `platform.` prefix. */
export const PlatformEvents = {
  UserCreated: 'platform.user.created',
  UserUpdated: 'platform.user.updated',
  UserStatusChanged: 'platform.user.statusChanged',
  /**
   * The account is gone (soft-deleted), as against merely archived or suspended.
   *
   * Separate from `UserStatusChanged` on purpose: archiving is NOT a revocation — an archived
   * account keeps its links and its grants — while a delete leaves every back-reference to it
   * pointing at a row no read will ever return. A listener that unpicked those on `archived`
   * would be unpicking a link the archive deliberately kept.
   */
  UserDeleted: 'platform.user.deleted',

  AuthLoggedIn: 'platform.auth.loggedIn',
  AuthLoginFailed: 'platform.auth.loginFailed',
  AuthSessionRevoked: 'platform.auth.sessionRevoked',
  AuthRefreshReuseDetected: 'platform.auth.refreshReuseDetected',

  RoleChanged: 'platform.role.changed',
  RoleAssignmentChanged: 'platform.roleAssignment.changed',

  OrganizationUpdated: 'platform.organization.updated',
  OrgUnitChanged: 'platform.orgUnit.changed',

  SettingsChanged: 'platform.settings.changed',

  FileUploaded: 'platform.file.uploaded',
  FileDeleted: 'platform.file.deleted',
  FileArchived: 'platform.file.archived',
  FileRestored: 'platform.file.restored',
  ThumbnailCreated: 'platform.file.thumbnailCreated',
  OcrCompleted: 'platform.file.ocrCompleted',
  VirusScanCompleted: 'platform.file.virusScanCompleted',

  AuditAlertRaised: 'platform.audit.alertRaised',

  NotificationCreated: 'platform.notification.created',
  NotificationDeliveryFailed: 'platform.notification.deliveryFailed',
} as const;
export type PlatformEventName = (typeof PlatformEvents)[keyof typeof PlatformEvents];

// ── Payload schemas, v1 ─────────────────────────────────────────────────────

export const UserEventPayloadV1 = z.object({
  userId: objectId(),
  email: z.string(),
  status: z.string(),
});

/**
 * A deleted account, named for the modules that hold a back-reference to it.
 *
 * `email` is deliberately absent — it is nullable on the record, and an account with none is
 * exactly the auto-provisioned employee login this event matters most for. Nothing a listener
 * does with this needs it.
 */
export const UserDeletedPayloadV1 = z.object({
  userId: objectId(),
});

export const AuthEventPayloadV1 = z.object({
  userId: objectId().optional(),
  email: z.string().optional(),
  sessionId: z.string().optional(),
  reason: z.string().optional(),
});

/** `platform.role.changed` — the ROLE itself, not who holds it. */
export const RoleChangedPayloadV1 = z.object({
  roleId: objectId(),
  change: z.enum(['created', 'updated', 'deleted']),
});

export const RoleAssignmentChangedPayloadV1 = z.object({
  userId: objectId(),
  roleId: objectId(),
  scope: DataScopeSchema.optional(),
  change: z.enum(['granted', 'revoked', 'updated']),
});

export const OrganizationUpdatedPayloadV1 = z.object({
  organizationId: objectId(),
});

export const OrgUnitChangedPayloadV1 = z.object({
  unitType: z.enum([
    'branch',
    'department',
    'section',
    'jobTitle',
    'departmentCatalog',
    'sectionCatalog',
  ]),
  unitId: objectId(),
  change: z.enum(['created', 'updated', 'deleted']),
});

export const FileEventPayloadV1 = z.object({
  fileId: objectId(),
  groupId: objectId(),
  fileVersion: zod3Number().check(integer()).min(1),
  entityRef: z.object({
    moduleId: z.string(),
    entityType: z.string(),
    entityId: z.string(),
  }),
  categoryId: objectId().optional(),
  mime: z.string().optional(),
  size: zod3Number().check(integer()).optional(),
});

export const FileProcessorEventPayloadV1 = z.object({
  fileId: objectId(),
  groupId: objectId(),
  processor: z.string(),
  result: z.enum(['ok', 'failed', 'blocked']),
  /** Processor-specific summary (thumbnail file id, extraction job id, scan verdict). */
  detail: zod3Record(z.string(), z.unknown()).optional(),
});

export const SettingsChangedPayloadV1 = z.object({
  key: z.string(),
  scope: z.enum(['organization', 'branch', 'user']),
  scopeRef: z.string().nullable(),
});

export const AuditAlertRaisedPayloadV1 = z.object({
  /** Detector id, e.g. `repeatedDenied`, `lockoutCluster`, `exportSpike`, `refreshReuse`. */
  signal: z.string(),
  userId: objectId().optional(),
  count: zod3Number().check(integer()).min(1),
  windowMinutes: zod3Number().check(integer()).min(1),
  details: zod3Record(z.string(), z.unknown()).optional(),
});

export const NotificationCreatedPayloadV1 = z.object({
  notificationId: objectId(),
  recipientUserId: objectId(),
  templateKey: z.string(),
});

export const NotificationDeliveryFailedPayloadV1 = z.object({
  notificationId: objectId(),
  recipientUserId: objectId(),
  channel: z.string(),
  templateKey: z.string(),
  error: z.string(),
});

/** Current schema version per event name — bumped only via a new versioned constant. */
export const EVENT_SCHEMA_VERSIONS: Record<PlatformEventName, number> = {
  [PlatformEvents.UserCreated]: 1,
  [PlatformEvents.UserUpdated]: 1,
  [PlatformEvents.UserStatusChanged]: 1,
  [PlatformEvents.UserDeleted]: 1,
  [PlatformEvents.AuthLoggedIn]: 1,
  [PlatformEvents.AuthLoginFailed]: 1,
  [PlatformEvents.AuthSessionRevoked]: 1,
  [PlatformEvents.AuthRefreshReuseDetected]: 1,
  [PlatformEvents.RoleChanged]: 1,
  [PlatformEvents.RoleAssignmentChanged]: 1,
  [PlatformEvents.OrganizationUpdated]: 1,
  [PlatformEvents.OrgUnitChanged]: 1,
  [PlatformEvents.SettingsChanged]: 1,
  [PlatformEvents.FileUploaded]: 1,
  [PlatformEvents.FileDeleted]: 1,
  [PlatformEvents.FileArchived]: 1,
  [PlatformEvents.FileRestored]: 1,
  [PlatformEvents.ThumbnailCreated]: 1,
  [PlatformEvents.OcrCompleted]: 1,
  [PlatformEvents.VirusScanCompleted]: 1,
  [PlatformEvents.AuditAlertRaised]: 1,
  [PlatformEvents.NotificationCreated]: 1,
  [PlatformEvents.NotificationDeliveryFailed]: 1,
};
