// «رفع المتقدمين السابقين» — the old applicants' sheet, checked and then filed.
//
// The preview writes nothing: it says what the file holds, what is already here from an earlier
// upload, and WHO IN IT IS ALREADY AN ECMS APPLICANT, with the stage they stand at. The upload reads
// the file again and writes; run twice, it writes nothing the second time. Names never reach a log
// or the audit trail — the audit row carries the counts.
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import {
  PAST_APPLICATIONS_PREVIEW_MATCHES,
  PAST_APPLICATION_OUTCOMES,
  PAST_APPLICATION_PHASES,
  type ApplicantStatus,
  type PastApplicationOutcome,
  type PastApplicationPhase,
  type PastApplicationsImportPreviewDto,
  type PastApplicationsImportResultDto,
} from '@ecms/contracts';
import { ValidationError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { branchRepository } from '../../../../platform/organization';
import { normalizeArabic } from '../../shared/arabic';
import { applicantRepository } from '../applicants/applicant.repository';
import { ApplicantModel } from '../applicants/applicant.model';
import { applicationEndings } from './application-stage';
import { matchNames, nameLookupKey } from './name-key';
import { buildRecords, type PastApplicationRecord } from './past-application-rows';
import { pastApplicationRepository } from './past-application.repository';
import { readPastSheet } from './read-past-sheet';

export interface PastSheetUpload {
  fileName: string;
  buffer: Buffer;
  /** The day the sheet's people were examined, typed beside the file; null when not given. */
  examinedOn: string | null;
}

/** What a stored row is compared by: the line itself and the day typed for it. */
const stamp = (contentHash: string, examinedOn: string | null): string =>
  examinedOn === null
    ? contentHash
    : createHash('sha256').update(`${contentHash}|${examinedOn}`).digest('hex');

interface KnownApplicant {
  _id: Types.ObjectId;
  code: string;
  fullNameAr: string;
  status: ApplicantStatus;
  createdAt: Date;
}

const siteKey = (text: string): string => normalizeArabic(text).replace(/^فرع\s+/u, '');

const zeros = <K extends string>(keys: readonly K[]): Record<K, number> =>
  Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;

const countOf = (items: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
};

class PastApplicationImportService {
  private async read(upload: PastSheetUpload) {
    const sheet = await readPastSheet(upload.buffer);
    const rows = buildRecords(sheet.lines);
    if (rows.records.length === 0) {
      throw new ValidationError([
        { field: 'file', code: 'EMPTY', message: 'the sheet names nobody' },
      ]);
    }
    const records = rows.records.map((r) => ({
      ...r,
      contentHash: stamp(r.contentHash, upload.examinedOn),
    }));
    const known = await pastApplicationRepository.contentHashes(records.map((r) => r.id));
    const added = records.filter((r) => !known.has(r.id));
    const updated = records.filter((r) => known.has(r.id) && known.get(r.id) !== r.contentHash);
    return { ...rows, records, sheetName: sheet.sheetName, added, updated };
  }

  private async branchesBySite(): Promise<Map<string, Types.ObjectId>> {
    const branches = await branchRepository.listAll();
    return new Map(
      branches.flatMap((b) =>
        [b.name.ar, b.name.en].map((name) => [siteKey(name), b._id] as const),
      ),
    );
  }

  /** Everybody in the file whose name is an ECMS applicant's, in the file's own order. */
  private async matches(records: readonly PastApplicationRecord[]) {
    const applicants = await ApplicantModel.find(
      { isDeleted: false },
      { code: 1, fullNameAr: 1, status: 1, createdAt: 1 },
    )
      .lean<KnownApplicant[]>()
      .exec();
    const byKey = new Map<string, KnownApplicant[]>();
    for (const applicant of applicants) {
      const key = nameLookupKey(applicant.fullNameAr);
      byKey.set(key, [...(byKey.get(key) ?? []), applicant]);
    }
    return records.flatMap((record) =>
      (byKey.get(record.nameLookupKey) ?? []).flatMap((applicant) => {
        const matchedBy = matchNames(record.fullName, applicant.fullNameAr);
        return matchedBy === null ? [] : [{ record, applicant, matchedBy }];
      }),
    );
  }

  async preview(
    upload: PastSheetUpload,
    applicantScope: ScopeSelector,
  ): Promise<PastApplicationsImportPreviewDto> {
    const { records, added, updated, ...sheet } = await this.read(upload);
    const [branches, found] = await Promise.all([this.branchesBySite(), this.matches(records)]);
    const shown = found.slice(0, PAST_APPLICATIONS_PREVIEW_MATCHES);
    const [endings, readable] = await Promise.all([
      applicationEndings(shown.map((m) => m.applicant)),
      applicantRepository.readableIds(
        shown.map((m) => m.applicant._id),
        applicantScope,
      ),
    ]);

    const outcomes = zeros<PastApplicationOutcome>(PAST_APPLICATION_OUTCOMES);
    const rejectedAt = zeros<PastApplicationPhase>(PAST_APPLICATION_PHASES);
    for (const record of records) {
      outcomes[record.outcome] += 1;
      if (record.rejectedAt !== null) rejectedAt[record.rejectedAt] += 1;
    }
    const unknownResults = PAST_APPLICATION_PHASES.flatMap((phase) => {
      const texts = records.flatMap((r) =>
        r.phases.filter((p) => p.phase === phase && p.result === 'other').map((p) => p.text),
      );
      return [...countOf(texts)].map(([text, count]) => ({ phase, text, count }));
    });
    const strangeSites = records.flatMap((r) =>
      r.site === null || branches.has(siteKey(r.site)) ? [] : [r.site],
    );

    return {
      fileName: upload.fileName,
      sheetName: sheet.sheetName,
      people: records.length,
      repeatedLines: sheet.repeatedLines,
      namelessLines: sheet.namelessLines,
      added: added.length,
      updated: updated.length,
      unchanged: records.length - added.length - updated.length,
      outcomes,
      rejectedAt,
      unknownResults,
      unknownSites: [...countOf(strangeSites)].map(([site, count]) => ({ site, count })),
      matchesTotal: found.length,
      matches: shown.map(({ record, applicant, matchedBy }) => {
        const id = String(applicant._id);
        return {
          row: record.row,
          fullName: record.fullName,
          outcome: record.outcome,
          rejectedAt: record.rejectedAt,
          matchedBy,
          applicant: {
            id: readable.has(id) ? id : null,
            code: applicant.code,
            fullName: applicant.fullNameAr,
            status: applicant.status,
            stage: endings.get(id)?.stage ?? null,
            appliedAt: applicant.createdAt.toISOString(),
          },
        };
      }),
    };
  }

  async apply(ctx: AuthContext, upload: PastSheetUpload): Promise<PastApplicationsImportResultDto> {
    const { records, added, updated } = await this.read(upload);
    const branches = await this.branchesBySite();
    const changed = [...added, ...updated];
    await pastApplicationRepository.upsertAll(
      changed.map((record) => ({
        ...record,
        branchId: record.site === null ? null : (branches.get(siteKey(record.site)) ?? null),
        examinedOn: upload.examinedOn,
      })),
      upload.fileName,
      ctx.userId,
    );
    const result = {
      people: records.length,
      added: added.length,
      updated: updated.length,
      unchanged: records.length - changed.length,
    };
    await auditService.record({
      entityRef: {
        moduleId: 'hr',
        entityType: 'pastApplication',
        entityId: String(new Types.ObjectId()),
      },
      action: 'create',
      changes: [
        { field: 'fileName', old: null, new: upload.fileName },
        { field: 'examinedOn', old: null, new: upload.examinedOn },
        { field: 'added', old: null, new: result.added },
        { field: 'updated', old: null, new: result.updated },
        { field: 'unchanged', old: null, new: result.unchanged },
      ],
    });
    return result;
  }
}

export const pastApplicationImportService = new PastApplicationImportService();
