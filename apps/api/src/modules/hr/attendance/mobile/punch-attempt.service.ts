// HR's review of refused phone punches (D13) — «محاولات الحضور المرفوضة».
//
// Read-only: an attempt is written by the punch that was refused and removed by nothing but its
// retention. Reach follows the person (the employee's branch), newest first. What the page shows
// of the phone's report is bounded on purpose: the position, the closest area and how far outside
// it was, the phone's label and the address it came from — the key id and the full user-agent stay
// in the row as evidence, not on a list.
import {
  type ListRefusedPunchAttemptsQuery,
  type Locale,
  type MobileDeviceEmployeeRef,
  type Paginated,
  type RefusedPunchAttemptDto,
} from '@ecms/contracts';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { employeeRefsOf, unknownEmployeeRef } from './mobile-labels';
import { type PunchAttemptDoc } from './punch-attempt.model';
import { punchAttemptRepository } from './punch-attempt.repository';

export const toRefusedPunchAttemptDto = (
  doc: PunchAttemptDoc,
  employee: MobileDeviceEmployeeRef,
): RefusedPunchAttemptDto => ({
  id: String(doc._id),
  at: doc.at.toISOString(),
  employee,
  kind: doc.kind,
  reason: doc.reason,
  position:
    doc.position === null
      ? null
      : {
          lat: doc.position.lat,
          lng: doc.position.lng,
          accuracyMeters: doc.position.accuracyMeters,
        },
  nearestArea:
    doc.nearestArea === null
      ? null
      : {
          id: String(doc.nearestArea.id),
          name: doc.nearestArea.name,
          distanceMeters: doc.nearestArea.distanceMeters,
        },
  deviceLabel: doc.deviceLabel,
  ip: doc.ip,
});

class PunchAttemptService {
  private async decorate(
    docs: readonly PunchAttemptDoc[],
    locale: Locale,
  ): Promise<RefusedPunchAttemptDto[]> {
    const employees = await employeeRefsOf(
      docs.map((doc) => String(doc.employeeId)),
      locale,
    );
    return docs.map((doc) =>
      toRefusedPunchAttemptDto(
        doc,
        employees.get(String(doc.employeeId)) ?? unknownEmployeeRef(String(doc.employeeId)),
      ),
    );
  }

  async list(
    ctx: AuthContext,
    query: ListRefusedPunchAttemptsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<RefusedPunchAttemptDto>> {
    const page = await punchAttemptRepository.listFiltered(query, scope);
    return { items: await this.decorate(page.items, ctx.locale), meta: page.meta };
  }
}

export const punchAttemptService = new PunchAttemptService();
