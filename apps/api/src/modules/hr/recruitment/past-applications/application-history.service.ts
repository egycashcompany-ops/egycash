// «قدّم من قبل» — every other application by the person behind one applicant.
//
// Two places are read: ECMS's own applicants, and the old sheet. Nothing is stored on the
// applicant, so one registered before the sheet was uploaded is told about it the moment it is, and
// one rejected in ECMS today is seen on whoever applies tomorrow.
//
// WHAT COUNTS AS THE SAME PERSON. The same national ID: certain. The same phone when one of the two
// carries no national ID: possible — with both present and different they are two people who share
// a phone, and nothing is said. The same name on the old sheet: possible, until HR confirms it, and
// a confirmation holds for every later application carrying that applicant's national ID. «Not the
// same person» takes the row off that person's history.
//
// Not narrowed by branch, on purpose: the reader already opened THIS applicant, and «rejected in
// another branch» is the answer they are looking for. The other file is linked only when their own
// scope opens it.
import { Types, type QueryFilter } from 'mongoose';
import {
  type AppliedBeforeFilter,
  type ApplicationHistoryDto,
  type ApplicationHistorySummaryDto,
  type DecidePastApplication,
  type ImportedApplicationDto,
  type SystemApplicationDto,
} from '@ecms/contracts';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { applicantRepository } from '../applicants/applicant.repository';
import { ApplicantModel, type ApplicantDoc } from '../applicants/applicant.model';
import { applicationEndings } from './application-stage';
import { matchNames, nameLookupKey } from './name-key';
import { type PastApplicationDoc } from './past-application.model';
import { toPastApplicationDto } from './past-application.mapper';
import { pastApplicationRepository } from './past-application.repository';

type Person = Pick<
  ApplicantDoc,
  | '_id'
  | 'code'
  | 'status'
  | 'fullNameAr'
  | 'nationalId'
  | 'contact'
  | 'createdAt'
  | 'placementLabel'
>;

const PERSON_FIELDS = {
  code: 1,
  status: 1,
  fullNameAr: 1,
  nationalId: 1,
  'contact.primaryPhone': 1,
  createdAt: 1,
  placementLabel: 1,
} as const;

interface SystemMatch {
  other: Person;
  matchedBy: 'nationalId' | 'phone';
}
type ImportedMatch = { record: PastApplicationDoc } & Pick<
  ImportedApplicationDto,
  'matchedBy' | 'certain'
>;
interface PersonHistory {
  system: SystemMatch[];
  imported: ImportedMatch[];
}

const present = (value: string | null | undefined): value is string =>
  value !== null && value !== undefined && value !== '';

const matchPeople = (a: Person, b: Person): SystemMatch['matchedBy'] | null => {
  if (present(a.nationalId) && present(b.nationalId)) {
    return a.nationalId === b.nationalId ? 'nationalId' : null;
  }
  const phone = a.contact.primaryPhone;
  return present(phone) && phone === b.contact.primaryPhone ? 'phone' : null;
};

const isEarlier = (other: Person, than: Person): boolean =>
  other.createdAt.getTime() < than.createdAt.getTime();

/** The mark on one row: what came before, and how sure. Null when nothing did. */
const summarize = (person: Person, history: PersonHistory): ApplicationHistorySummaryDto | null => {
  const earlier = history.system.filter((m) => isEarlier(m.other, person));
  const all = [
    ...earlier.map((m) => ({
      certain: m.matchedBy === 'nationalId',
      rejected: m.other.status === 'rejected',
    })),
    ...history.imported.map((m) => ({
      certain: m.certain,
      rejected: m.record.outcome === 'rejected',
    })),
  ];
  if (all.length === 0) return null;
  const rejections = all.filter((m) => m.rejected);
  return {
    applicantId: String(person._id),
    count: all.length,
    certain: all.some((m) => m.certain),
    rejected:
      rejections.length === 0 ? null : rejections.some((m) => m.certain) ? 'certain' : 'possible',
  };
};

const FITS: Record<AppliedBeforeFilter, (mark: ApplicationHistorySummaryDto) => boolean> = {
  any: () => true,
  rejected: (mark) => mark.rejected !== null,
  possible: (mark) => !mark.certain,
};

/**
 * HR's answer on whether this old record is the person behind these applicants. The newest stands
 * when two applications of one person were answered differently.
 */
export const answerFor = (
  record: Pick<PastApplicationDoc, 'decisions'>,
  applicantIds: ReadonlySet<string>,
): PastApplicationDoc['decisions'][number] | undefined =>
  record.decisions
    .filter((d) => applicantIds.has(String(d.applicantId)))
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];

/** People read at a time while a filter is worked out — three reads per batch, as for a page. */
const BATCH = 500;

class ApplicationHistoryService {
  /** Both halves for a page of applicants, in three reads whatever the size of the page. */
  private async collect(people: readonly Person[]): Promise<Map<string, PersonHistory>> {
    const nationalIds = people.map((p) => p.nationalId).filter(present);
    const phones = people.map((p) => p.contact.primaryPhone).filter(present);
    const either: QueryFilter<ApplicantDoc>[] = [
      ...(nationalIds.length === 0 ? [] : [{ nationalId: { $in: nationalIds } }]),
      ...(phones.length === 0 ? [] : [{ 'contact.primaryPhone': { $in: phones } }]),
    ];
    const others =
      either.length === 0
        ? []
        : await ApplicantModel.find({ isDeleted: false, $or: either }, PERSON_FIELDS)
            .sort({ createdAt: -1 })
            .lean<Person[]>()
            .exec();

    const system = new Map(
      people.map((person) => [
        String(person._id),
        others.flatMap((other): SystemMatch[] => {
          if (other._id.equals(person._id)) return [];
          const matchedBy = matchPeople(person, other);
          return matchedBy === null ? [] : [{ other, matchedBy }];
        }),
      ]),
    );
    // The applicants who are certainly this person: an answer given on one is an answer on all.
    const selves = (person: Person): Types.ObjectId[] => [
      person._id,
      ...(system.get(String(person._id)) ?? [])
        .filter((m) => m.matchedBy === 'nationalId')
        .map((m) => m.other._id),
    ];
    const [byName, confirmed] = await Promise.all([
      pastApplicationRepository.findByLookupKeys(people.map((p) => nameLookupKey(p.fullNameAr))),
      pastApplicationRepository.findConfirmedFor(people.flatMap(selves)),
    ]);
    const records = [...new Map([...byName, ...confirmed].map((r) => [String(r._id), r])).values()];

    return new Map(
      people.map((person) => {
        const ids = new Set(selves(person).map(String));
        const imported = records.flatMap((record): ImportedMatch[] => {
          const answer = answerFor(record, ids);
          if (answer?.samePerson === false) return [];
          if (answer !== undefined) return [{ record, matchedBy: 'confirmed', certain: true }];
          const matchedBy = matchNames(person.fullNameAr, record.fullName);
          return matchedBy === null ? [] : [{ record, matchedBy, certain: false }];
        });
        return [String(person._id), { system: system.get(String(person._id)) ?? [], imported }];
      }),
    );
  }

  async forApplicant(applicantId: string, scope: ScopeSelector): Promise<ApplicationHistoryDto> {
    const person = await applicantRepository.getById(applicantId, scope);
    const history = (await this.collect([person])).get(String(person._id));
    if (history === undefined) return { items: [] };
    const others = history.system.map((m) => m.other);
    const [endings, readable] = await Promise.all([
      applicationEndings(others),
      applicantRepository.readableIds(
        others.map((o) => o._id),
        scope,
      ),
    ]);
    const system = history.system.map(({ other, matchedBy }): SystemApplicationDto => {
      const id = String(other._id);
      const ending = endings.get(id);
      return {
        source: 'system',
        applicantId: readable.has(id) ? id : null,
        code: other.code,
        fullName: other.fullNameAr,
        matchedBy,
        certain: matchedBy === 'nationalId',
        earlier: isEarlier(other, person),
        status: other.status,
        stage: ending?.stage ?? null,
        reason: ending?.reason ?? null,
        decidedBy: ending?.decidedBy ?? null,
        appliedAt: other.createdAt.toISOString(),
        endedAt: ending?.endedAt?.toISOString() ?? null,
        position: other.placementLabel?.position ?? null,
        branch: other.placementLabel?.branch ?? null,
      };
    });
    const imported = history.imported.map(
      ({ record, matchedBy, certain }): ImportedApplicationDto => ({
        source: 'imported',
        matchedBy,
        certain,
        record: toPastApplicationDto(record),
      }),
    );
    return { items: [...system, ...imported] };
  }

  /** The marks for a page of a list. An applicant the reader may not open is left out of it. */
  async summaries(
    applicantIds: readonly string[],
    scope: ScopeSelector,
  ): Promise<ApplicationHistorySummaryDto[]> {
    const readable = await applicantRepository.readableIds(
      applicantIds.map((id) => new Types.ObjectId(id)),
      scope,
    );
    if (readable.size === 0) return [];
    const people = await ApplicantModel.find(
      { _id: { $in: [...readable].map((id) => new Types.ObjectId(id)) } },
      PERSON_FIELDS,
    )
      .lean<Person[]>()
      .exec();
    const histories = await this.collect(people);
    return people.flatMap((person): ApplicationHistorySummaryDto[] => {
      const history = histories.get(String(person._id));
      const mark = history === undefined ? null : summarize(person, history);
      return mark === null ? [] : [mark];
    });
  }

  /**
   * Every applicant whose mark fits `filter` — for the list's «قدّم من قبل» filter. Only those who
   * could match anything are read: a national ID or phone another applicant also carries, a name
   * the old sheets hold, or a row HR already tied to them. The list applies the reader's scope.
   */
  async matchingIds(filter: AppliedBeforeFilter): Promise<Types.ObjectId[]> {
    const shared = (field: string) =>
      ApplicantModel.aggregate<{ _id: string }>([
        { $match: { isDeleted: false, [field]: { $nin: [null, ''] } } },
        { $group: { _id: `$${field}`, n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
        { $project: { _id: 1 } },
      ]).exec();
    const [ids, phones, keys, confirmed, names] = await Promise.all([
      shared('nationalId'),
      shared('contact.primaryPhone'),
      pastApplicationRepository.lookupKeys(),
      pastApplicationRepository.confirmedApplicantIds(),
      ApplicantModel.find({ isDeleted: false }, { fullNameAr: 1 })
        .lean<Pick<ApplicantDoc, '_id' | 'fullNameAr'>[]>()
        .exec(),
    ]);
    const candidates = new Set<string>(confirmed.map(String));
    names.forEach((a) => {
      if (keys.has(nameLookupKey(a.fullNameAr))) candidates.add(String(a._id));
    });
    const sharing = await ApplicantModel.find(
      {
        isDeleted: false,
        $or: [
          { nationalId: { $in: ids.map((g) => g._id) } },
          { 'contact.primaryPhone': { $in: phones.map((g) => g._id) } },
        ],
      },
      { _id: 1 },
    )
      .lean<Pick<ApplicantDoc, '_id'>[]>()
      .exec();
    sharing.forEach((a) => candidates.add(String(a._id)));

    const all = [...candidates].map((id) => new Types.ObjectId(id));
    const fits: Types.ObjectId[] = [];
    for (let at = 0; at < all.length; at += BATCH) {
      const people = await ApplicantModel.find(
        { _id: { $in: all.slice(at, at + BATCH) }, isDeleted: false },
        PERSON_FIELDS,
      )
        .lean<Person[]>()
        .exec();
      const histories = await this.collect(people);
      people.forEach((person) => {
        const history = histories.get(String(person._id));
        const mark = history === undefined ? null : summarize(person, history);
        if (mark !== null && FITS[filter](mark)) fits.push(person._id);
      });
    }
    return fits;
  }

  async decide(
    ctx: AuthContext,
    recordId: string,
    input: DecidePastApplication,
    scope: ScopeSelector,
  ): Promise<ApplicationHistoryDto> {
    const person = await applicantRepository.getById(input.applicantId, scope);
    await pastApplicationRepository.getById(recordId);
    await pastApplicationRepository.setDecision(recordId, person._id, input.samePerson, ctx.userId);
    // On the applicant, whose file it changes; the record is named by id and never by name.
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'applicant', entityId: input.applicantId },
      action: 'update',
      changes: [{ field: `pastApplication.${recordId}`, old: null, new: input.samePerson }],
    });
    return this.forApplicant(input.applicantId, scope);
  }
}

export const applicationHistoryService = new ApplicationHistoryService();
