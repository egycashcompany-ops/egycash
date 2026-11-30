// Attendance areas (D13) — «مناطق الحضور»: where a phone punch is accepted.
//
// HR draws them on a map, and the punch tests every ACTIVE one (`listActiveSystem`). So what is
// saved here decides who may check in, and a shape the map would draw one way while the punch read
// it another must never be stored: an outline is held to the same `zoneGeometryIssues` the map's
// editor checks before it sends (at least three points, no doubled point, no side crossing another,
// not a slip of the mouse), and a circle to its radius range — the contracts' schemas already hold
// the range, so a request reaching this file carries one.
//
// A shape is chosen once. An outline does not become a circle by an edit (nor a circle an outline):
// an edit that names the other shape's fields is refused, so the stored row never carries both.
//
// Every write is audited. Removal is a soft delete — a refused attempt or an accepted punch keeps
// naming the area it was measured against.
import {
  zoneGeometryIssues,
  type ApiErrorDetail,
  type AttendanceAreaDto,
  type AttendanceAreaShape,
  type CreateAttendanceArea,
  type GeoPoint,
  type Locale,
  type UpdateAttendanceArea,
} from '@ecms/contracts';
import { ValidationError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { diffChanges } from '../../../../shared/utils/diff';
import { auditService } from '../../../../platform/audit';
import { punchRepository } from '../punches';
import { type AttendanceAreaDoc } from './attendance-area.model';
import { attendanceAreaRepository } from './attendance-area.repository';
import { userNamesOf } from './mobile-labels';

/** «Punches in the last 30 days» — how much an area is used, read before pausing or removing it. */
export const AREA_USAGE_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'attendanceArea', entityId: id });

/**
 * What the audit trail compares — the shape as numbers a reader can check against the map, the
 * way the ATM zones record theirs.
 */
const snapshot = (doc: AttendanceAreaDoc) => ({
  name: doc.name,
  shape: doc.shape,
  points: doc.shape === 'polygon' ? doc.points.map((p) => [p.lat, p.lng]) : null,
  center: doc.center === null ? null : [doc.center.lat, doc.center.lng],
  radiusMeters: doc.radiusMeters,
  isActive: doc.isActive,
  note: doc.note,
});

const outlineIssues = (points: readonly GeoPoint[]): ApiErrorDetail[] =>
  zoneGeometryIssues(points).map((code) => ({
    field: 'body.points',
    code,
    message: 'The outline is not a usable area',
  }));

/**
 * Everything wrong with what a write says about the shape, or `[]`. Pure: `shape` is the area's
 * own (stored, or the one being created), `input` what the request sends.
 */
export const areaShapeIssues = (
  shape: AttendanceAreaShape,
  input: {
    points?: readonly GeoPoint[] | undefined;
    center?: GeoPoint | undefined;
    radiusMeters?: number | undefined;
  },
): ApiErrorDetail[] => {
  if (shape === 'polygon') {
    const foreign: ApiErrorDetail[] = [
      ...(input.center === undefined ? [] : ['body.center']),
      ...(input.radiusMeters === undefined ? [] : ['body.radiusMeters']),
    ].map((field) => ({
      field,
      code: 'NOT_A_CIRCLE',
      message: 'This area is an outline; it has no centre or radius',
    }));
    return [...foreign, ...(input.points === undefined ? [] : outlineIssues(input.points))];
  }
  return input.points === undefined
    ? []
    : [
        {
          field: 'body.points',
          code: 'NOT_A_POLYGON',
          message: 'This area is a circle; it has no outline',
        },
      ];
};

export const toAttendanceAreaDto = (
  doc: AttendanceAreaDoc,
  extra: { punchesLast30Days: number; updatedByName: string | null },
): AttendanceAreaDto => ({
  id: String(doc._id),
  name: doc.name,
  shape: doc.shape,
  points: doc.shape === 'polygon' ? doc.points.map((p) => ({ lat: p.lat, lng: p.lng })) : [],
  center:
    doc.shape === 'circle' && doc.center !== null
      ? { lat: doc.center.lat, lng: doc.center.lng }
      : null,
  radiusMeters: doc.shape === 'circle' ? doc.radiusMeters : null,
  isActive: doc.isActive,
  note: doc.note,
  punchesLast30Days: extra.punchesLast30Days,
  updatedAt: doc.updatedAt.toISOString(),
  updatedByName: extra.updatedByName,
});

class AttendanceAreaService {
  /** The page's answer for these rows: how much each is used, and who last edited it. */
  private async decorate(
    docs: readonly AttendanceAreaDoc[],
    locale: Locale,
    now: Date,
  ): Promise<AttendanceAreaDto[]> {
    const [usage, names] = await Promise.all([
      punchRepository.countMobileByArea(new Date(now.getTime() - AREA_USAGE_WINDOW_DAYS * DAY_MS)),
      userNamesOf(
        docs.map((doc) => (doc.updatedBy === null ? null : String(doc.updatedBy))),
        locale,
      ),
    ]);
    return docs.map((doc) =>
      toAttendanceAreaDto(doc, {
        punchesLast30Days: usage.get(String(doc._id)) ?? 0,
        updatedByName: doc.updatedBy === null ? null : (names.get(String(doc.updatedBy)) ?? null),
      }),
    );
  }

  private async one(doc: AttendanceAreaDoc, locale: Locale): Promise<AttendanceAreaDto> {
    const [dto] = await this.decorate([doc], locale, new Date());
    if (dto === undefined) throw new Error('attendance area decorate returned nothing');
    return dto;
  }

  /** Every live area, active and paused, by name — the page draws them all on one map. */
  async list(ctx: AuthContext): Promise<AttendanceAreaDto[]> {
    return this.decorate(await attendanceAreaRepository.listLive(), ctx.locale, new Date());
  }

  async create(ctx: AuthContext, input: CreateAttendanceArea): Promise<AttendanceAreaDto> {
    const issues =
      input.shape === 'polygon' ? areaShapeIssues('polygon', { points: input.points }) : [];
    if (issues.length > 0) throw new ValidationError(issues);
    const doc = await attendanceAreaRepository.create(
      {
        name: input.name,
        shape: input.shape,
        points: input.shape === 'polygon' ? input.points : [],
        center: input.shape === 'circle' ? input.center : null,
        radiusMeters: input.shape === 'circle' ? input.radiusMeters : null,
        isActive: true,
        note: input.note ?? null,
      },
      { by: ctx.userId },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    return this.one(doc, ctx.locale);
  }

  /**
   * An edit: the name, the note, the active flag, or the shape's own geometry. Written against the
   * version just read, so two editors saving at once cannot silently overwrite each other — the
   * second is told the area changed (409) and reloads it.
   */
  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateAttendanceArea,
  ): Promise<AttendanceAreaDto> {
    const before = await attendanceAreaRepository.getById(id);
    const issues = areaShapeIssues(before.shape, input);
    if (issues.length > 0) throw new ValidationError(issues);
    const updated = await attendanceAreaRepository.updateById(
      id,
      {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.note === undefined ? {} : { note: input.note }),
        ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
        ...(input.points === undefined ? {} : { points: input.points }),
        ...(input.center === undefined ? {} : { center: input.center }),
        ...(input.radiusMeters === undefined ? {} : { radiusMeters: input.radiusMeters }),
      },
      { by: ctx.userId, version: before.__v },
    );
    const changes = diffChanges(snapshot(before), snapshot(updated));
    if (changes.length > 0) {
      await auditService.record({
        entityRef: entityRef(id),
        // Pausing or resuming an area alone is a status change; anything else is an edit.
        action: changes.every((c) => c.field === 'isActive') ? 'statusChange' : 'update',
        changes,
      });
    }
    return this.one(updated, ctx.locale);
  }

  /** Removed from the map and from every later punch; the rows that name it keep its name. */
  async remove(ctx: AuthContext, id: string): Promise<void> {
    const before = await attendanceAreaRepository.getById(id);
    await attendanceAreaRepository.softDeleteById(id, { by: ctx.userId });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: [{ field: 'name', old: before.name, new: null }],
    });
  }
}

export const attendanceAreaService = new AttendanceAreaService();
