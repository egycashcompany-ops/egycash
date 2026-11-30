// HR's side of the registered phones (D13) — «موبايلات الحضور».
//
// NO APPROVAL (owner, 2026-11-30: «موضوع اعتماد الموبايل دا مش فعال قوي.. الغيه .. هو يسجل
// بالموبايل واحنا نسجل موبايله وخلاص»). A phone is the person's the moment they register it, so
// this page has exactly two jobs: to show which phone each person punches from, and to REMOVE one
// — a new phone, a lost one — after which the employee registers the next phone from that phone.
//
// Reach follows the person: the repository scopes on the employee's branch, the way punches are
// read. A search (`q`) is resolved against the employee registry to ids first; the phones carry no
// copy of anybody's name.
import {
  type ListMobileDevicesQuery,
  type Locale,
  type MobileAttendanceDeviceDto,
  type MobileDeviceEmployeeRef,
  type Paginated,
  type RevokeMobileDevice,
} from '@ecms/contracts';
import { ConflictError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { employeeRepository } from '../../employee-management/employees';
import { type MobileDeviceDoc } from './mobile-device.model';
import { mobileDeviceRepository } from './mobile-device.repository';
import { employeeRefsOf, unknownEmployeeRef, userNamesOf } from './mobile-labels';

export const toMobileDeviceDto = (
  doc: MobileDeviceDoc,
  labels: { employee: MobileDeviceEmployeeRef; revokedByName: string | null },
): MobileAttendanceDeviceDto => ({
  id: String(doc._id),
  employee: labels.employee,
  status: doc.status,
  label: doc.label,
  platform: doc.platform,
  registeredAt: doc.registeredAt.toISOString(),
  lastPunchAt: doc.lastPunchAt === null ? null : doc.lastPunchAt.toISOString(),
  revokedAt: doc.revokedAt === null ? null : doc.revokedAt.toISOString(),
  revokedByName: labels.revokedByName,
  reason: doc.reason,
});

class MobileDeviceService {
  /** The people and the HR users a page of phones names, read once for the page. */
  private async decorate(
    docs: readonly MobileDeviceDoc[],
    locale: Locale,
  ): Promise<MobileAttendanceDeviceDto[]> {
    const [employees, users] = await Promise.all([
      employeeRefsOf(
        docs.map((doc) => String(doc.employeeId)),
        locale,
      ),
      userNamesOf(
        docs.map((doc) => (doc.revokedBy === null ? null : String(doc.revokedBy))),
        locale,
      ),
    ]);
    return docs.map((doc) =>
      toMobileDeviceDto(doc, {
        employee:
          employees.get(String(doc.employeeId)) ?? unknownEmployeeRef(String(doc.employeeId)),
        revokedByName: doc.revokedBy === null ? null : (users.get(String(doc.revokedBy)) ?? null),
      }),
    );
  }

  /** One status tab, a person, or a search — newest registration first, within the reader's reach. */
  async list(
    ctx: AuthContext,
    query: ListMobileDevicesQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<MobileAttendanceDeviceDto>> {
    const q = query.q?.trim() ?? '';
    const page = await mobileDeviceRepository.listFiltered(
      {
        status: query.status,
        employeeId: query.employeeId,
        ...(q === '' ? {} : { employeeIds: await employeeRepository.idsMatchingSearchSystem(q) }),
      },
      { page: query.page, pageSize: query.pageSize },
      scope,
    );
    return { items: await this.decorate(page.items, ctx.locale), meta: page.meta };
  }

  /**
   * «حذف الموبايل»: the phone stops being the person's, with HR's reason. The one-active rule then
   * no longer holds the person, so they register the new phone from it the way they registered the
   * first. A phone already removed is not removed twice: the second click is told so (409).
   */
  async revoke(
    ctx: AuthContext,
    id: string,
    input: RevokeMobileDevice,
    scope: ScopeSelector,
  ): Promise<MobileAttendanceDeviceDto> {
    const before = await mobileDeviceRepository.getById(id, scope);
    if (before.status !== 'active') {
      throw new ConflictError('This phone was already removed');
    }
    const revoked = await mobileDeviceRepository.revoke(id, {
      by: ctx.userId,
      reason: input.reason,
      at: new Date(),
    });
    if (revoked === null) throw new ConflictError('This phone was already removed');
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'attendanceMobileDevice', entityId: id },
      action: 'statusChange',
      changes: [
        { field: 'status', old: before.status, new: revoked.status },
        { field: 'reason', old: before.reason, new: revoked.reason },
      ],
    });
    const [dto] = await this.decorate([revoked], ctx.locale);
    if (dto === undefined) throw new Error('mobile device decorate returned nothing');
    return dto;
  }
}

export const mobileDeviceService = new MobileDeviceService();
