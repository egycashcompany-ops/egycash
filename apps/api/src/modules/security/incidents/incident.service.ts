// «المواقف الأمنية» — the security incident log (SEC-5b, design §3.5).
//
// WHAT IT RECORDS, and the one distinction the row is built on: `occurredAt` is WHEN IT HAPPENED
// and `createdAt` is when somebody typed it up. The report counts incidents over a period, so a
// break-in at three in the morning written up at nine belongs to the night it happened — and a log
// that could only say when the paperwork was done would answer the wrong question every time
// somebody filed late.
//
// THREE STATES AND A REOPEN. `open` is «nobody has looked», `underReview` is «somebody is on it»,
// `closed` needs a resolution. Reopening goes back to `underReview` and never to `open`, because
// somebody HAS looked — losing that is losing the only thing the middle state exists to say.
//
// THE EVENTS ARE RELIABLE, unlike the gate logs' three. A theft filed at three in the morning that
// nobody is notified of is the failure this log exists to prevent, so the publish is not swallowed:
// if the bus is down the write fails and the clerk is told, rather than the incident being filed
// into silence.
import {
  cairoYmd,
  mayMoveIncidentTo,
  SecurityIncidentEvents,
  type ListSecurityIncidentsQuery,
  type MoveSecurityIncident,
  type OpenSecurityIncident,
  type Paginated,
  type SecurityIncidentDto,
  type UpdateSecurityIncident,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { auditService } from '../../../platform/audit';
import { getDirectoryEmployees, getSelfDirectoryEmployee } from '../../../platform/directory';
import { emit } from '../../../platform/kernel/event-bus';
import { branchRepository } from '../../../platform/organization';
import { publishAuditedChange } from '../../../platform/realtime';
import { BusinessRuleError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { scopeSelector, type AuthContext } from '../../../shared/types';
import { mayActForBranch } from '../shared/branch-scope';
import { nextSerial } from '../shared/serial';
import { securityIncidentRepository } from './incident.repository';
import { type SecurityIncidentDoc } from './incident.model';

const INCIDENT_VIEW = 'securityIncident.view';
const INCIDENT_CREATE = 'securityIncident.create';
const INCIDENT_EDIT = 'securityIncident.edit';

const entityRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'securityIncident',
  entityId: id,
});

const oid = (id: string | null | undefined): Types.ObjectId | null =>
  id === null || id === undefined ? null : new Types.ObjectId(id);

/** A branch's log is a branch's — the writer's grant must reach the one the row lands in. */
const branchFor = (ctx: AuthContext, grant: string, asked: string | undefined): string | null => {
  const branchId = asked ?? ctx.branchId ?? null;
  if (!mayActForBranch(ctx, grant, branchId)) {
    throw new ForbiddenError(`${grant} does not reach this branch`);
  }
  return branchId;
};

/** Who filed it, when the form did not say — the writer's own employee record, through the seam. */
const reporterOf = async (
  ctx: AuthContext,
  asked: string | undefined,
): Promise<Types.ObjectId | null> => {
  if (asked !== undefined) return new Types.ObjectId(asked);
  const self = await getSelfDirectoryEmployee(ctx.userId);
  return self === null ? null : new Types.ObjectId(self.employeeId);
};

/**
 * What the register prints for the person who filed a report: the name HR answers with, and the
 * code it keys on. Both are read through the seam per page and neither is stored — a name is not
 * an identity, and the code is the only thing on the row a reader can check against the roster.
 */
type Person = { nameAr: string; code: string };

const namesOf = async (
  docs: readonly SecurityIncidentDoc[],
): Promise<{ people: Map<string, Person>; branches: Map<string, string> }> => {
  const ids = [
    ...new Set(
      docs
        .map((doc) => doc.reportedByEmployeeId)
        .filter((id) => id !== null)
        .map(String),
    ),
  ];
  const branchIds = [
    ...new Set(
      docs
        .map((doc) => doc.branchId)
        .filter((id) => id !== null)
        .map(String),
    ),
  ];
  const [people, branches] = await Promise.all([
    ids.length === 0 ? new Map() : getDirectoryEmployees(ids),
    branchIds.length === 0 ? [] : branchRepository.findByIdsSystem(branchIds),
  ]);
  return {
    people: new Map(
      [...people].map(([id, person]) => [id, { nameAr: person.fullNameAr, code: person.code }]),
    ),
    branches: new Map(branches.map((row) => [String(row._id), row.name.ar])),
  };
};

const toDto = (
  doc: SecurityIncidentDoc,
  people: Map<string, Person>,
  branches: Map<string, string>,
): SecurityIncidentDto => ({
  id: String(doc._id),
  serial: doc.serial,
  occurredAt: doc.occurredAt.toISOString(),
  kind: doc.kind,
  description: doc.description,
  status: doc.status,
  resolution: doc.resolution,
  branchId: doc.branchId === null ? null : String(doc.branchId),
  branchName: doc.branchId === null ? null : (branches.get(String(doc.branchId)) ?? null),
  reportedByEmployeeId: doc.reportedByEmployeeId === null ? null : String(doc.reportedByEmployeeId),
  reportedByName:
    doc.reportedByEmployeeId === null
      ? null
      : (people.get(String(doc.reportedByEmployeeId))?.nameAr ?? null),
  reportedByCode:
    doc.reportedByEmployeeId === null
      ? null
      : (people.get(String(doc.reportedByEmployeeId))?.code ?? null),
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
  version: doc.__v ?? 0,
});

const one = async (doc: SecurityIncidentDoc): Promise<SecurityIncidentDto> => {
  const { people, branches } = await namesOf([doc]);
  return toDto(doc, people, branches);
};

const signal = (doc: SecurityIncidentDoc): void => {
  publishAuditedChange({
    entityRef: entityRef(String(doc._id)),
    action: 'update',
    at: new Date().toISOString(),
    ...(doc.branchId === null ? {} : { branchId: String(doc.branchId) }),
  });
};

export const securityIncidentService = {
  async open(ctx: AuthContext, input: OpenSecurityIncident): Promise<SecurityIncidentDto> {
    const branchId = branchFor(ctx, INCIDENT_CREATE, input.branchId);
    const occurredAt = input.occurredAt === undefined ? new Date() : new Date(input.occurredAt);
    if (occurredAt.getTime() > Date.now() + 60_000) {
      // A minute of slack for a clock that is a little ahead; beyond that it is a typo, and an
      // incident dated next March would sit outside every period report for months.
      throw new BusinessRuleError('an incident cannot have happened in the future');
    }
    const serial = await nextSerial('incident', branchId, Number(cairoYmd(occurredAt).slice(0, 4)));
    const doc = await securityIncidentRepository.create(
      {
        serial,
        occurredAt,
        kind: input.kind,
        description: input.description,
        status: 'open',
        resolution: null,
        branchId: oid(branchId),
        reportedByEmployeeId: await reporterOf(ctx, input.reportedByEmployeeId),
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [{ field: 'incident', old: null, new: `#${String(serial)} ${input.kind}` }],
    });
    // NOT swallowed (see the header): somebody has to be told about an incident, and a filing that
    // nobody hears about is the failure this log exists to prevent.
    await emit(SecurityIncidentEvents.Filed, {
      incidentId: String(doc._id),
      kind: doc.kind,
      branchId,
      occurredAt: occurredAt.toISOString(),
    });
    signal(doc);
    return one(doc);
  },

  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateSecurityIncident,
  ): Promise<SecurityIncidentDto> {
    const scope = scopeSelector(ctx, INCIDENT_EDIT);
    const { version, ...rest } = input;
    const updated = await securityIncidentRepository.updateById(
      id,
      {
        ...(rest.occurredAt === undefined ? {} : { occurredAt: new Date(rest.occurredAt) }),
        ...(rest.kind === undefined ? {} : { kind: rest.kind }),
        ...(rest.description === undefined ? {} : { description: rest.description }),
        ...(rest.branchId === undefined ? {} : { branchId: oid(rest.branchId) }),
        ...(rest.reportedByEmployeeId === undefined
          ? {}
          : { reportedByEmployeeId: oid(rest.reportedByEmployeeId) }),
      },
      { by: ctx.userId, version, scope },
    );
    await auditService.record({ entityRef: entityRef(id), action: 'update', changes: [] });
    signal(updated);
    return one(updated);
  },

  /** One step along the three states — checked against the transition map (§3.5). */
  async move(
    ctx: AuthContext,
    id: string,
    input: MoveSecurityIncident,
  ): Promise<SecurityIncidentDto> {
    const scope = scopeSelector(ctx, INCIDENT_EDIT);
    const before = await securityIncidentRepository.getById(id, scope);
    if (before.status === input.status) {
      throw new BusinessRuleError(`this incident is already ${input.status}`);
    }
    if (!mayMoveIncidentTo(before.status, input.status)) {
      throw new BusinessRuleError(
        `an incident cannot move from ${before.status} to ${input.status}`,
      );
    }
    if (input.status === 'closed' && (input.resolution ?? '').trim() === '') {
      // 400 and not 422: the request is missing a field it needs, which is a shape problem rather
      // than a rule about the world — and the client can name the box to fill.
      throw new ValidationError([
        {
          field: 'resolution',
          code: 'REQUIRED',
          message: 'closing an incident needs a resolution',
        },
      ]);
    }
    const updated = await securityIncidentRepository.updateById(
      id,
      {
        status: input.status,
        // Reopening clears the resolution: what it says is how it ENDED, and it has not.
        resolution: input.status === 'closed' ? (input.resolution ?? null) : null,
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: before.status, new: input.status }],
    });
    if (input.status === 'closed') {
      await emit(SecurityIncidentEvents.Closed, {
        incidentId: id,
        kind: updated.kind,
        branchId: updated.branchId === null ? null : String(updated.branchId),
        occurredAt: updated.occurredAt.toISOString(),
      });
    }
    signal(updated);
    return one(updated);
  },

  async list(
    ctx: AuthContext,
    query: ListSecurityIncidentsQuery,
  ): Promise<Paginated<SecurityIncidentDto>> {
    const page = await securityIncidentRepository.listPage(
      query,
      scopeSelector(ctx, INCIDENT_VIEW),
    );
    const { people, branches } = await namesOf(page.items);
    return { items: page.items.map((doc) => toDto(doc, people, branches)), meta: page.meta };
  },

  async get(ctx: AuthContext, id: string): Promise<SecurityIncidentDto> {
    return one(await securityIncidentRepository.getById(id, scopeSelector(ctx, INCIDENT_VIEW)));
  },

  /** «إجمالى عدد المواقف الأمنية» over a period — the seventh report's number (§8). */
  async countOverPeriod(
    ctx: AuthContext,
    from: string | undefined,
    to: string | undefined,
  ): Promise<number> {
    return securityIncidentRepository.countOverPeriod(from, to, scopeSelector(ctx, INCIDENT_VIEW));
  },
};
