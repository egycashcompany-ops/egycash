// The register as a CSV file (design §9): what its screen shows, and no price.
import { type Response } from 'express';
import {
  cairoYmd,
  type ExportMarketingContractsQuery,
  type LocalizedString,
  type MarketingAgreementStatus,
  type MarketingContractDto,
  type MarketingRenewalMode,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { csvHeader, csvRow, type CsvColumn } from '../../../shared/utils/csv-cells';
import { isHeadRequest } from '../../../shared/utils/stream-rows';
import { type MarketingContractDoc } from './contract.model';
import { marketingContractService } from './contract.service';

const STATUS: Readonly<Record<MarketingAgreementStatus, LocalizedString>> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  underApproval: { ar: 'تحت الاعتماد', en: 'Under approval' },
  approved: { ar: 'معتمد بانتظار التوقيع', en: 'Approved, to be signed' },
  active: { ar: 'ساري', en: 'In force' },
  terminated: { ar: 'منتهي قبل موعده', en: 'Ended early' },
};
const RENEWAL: Readonly<Record<MarketingRenewalMode, LocalizedString>> = {
  automatic: { ar: 'تلقائي', en: 'Automatic' },
  byAgreement: { ar: 'باتفاق الطرفين', en: 'By agreement' },
  none: { ar: 'لا يجدد', en: 'None' },
};

type Row = { contract: MarketingContractDoc; dto: MarketingContractDto };

export const CONTRACT_EXPORT_COLUMNS: readonly CsvColumn<Row>[] = [
  { ar: 'كود العقد', en: 'Contract code', cell: ({ dto }) => dto.code },
  { ar: 'عنوان العقد', en: 'Title', typed: true, cell: ({ dto }) => dto.title },
  { ar: 'كود العميل', en: 'Client code', cell: ({ dto }) => dto.client.code },
  {
    ar: 'العميل',
    en: 'Client',
    typed: true,
    cell: ({ dto }, locale) => dto.client.name[locale],
  },
  {
    ar: 'رقم العقد عند العميل',
    en: 'Client’s reference',
    typed: true,
    cell: ({ dto }) => dto.clientReference ?? '',
  },
  {
    ar: 'الخدمات',
    en: 'Services',
    typed: true,
    cell: ({ dto }, locale) => dto.services.map(({ name }) => name[locale]).join(' - '),
  },
  { ar: 'الحالة', en: 'Status', cell: ({ dto }, locale) => STATUS[dto.status][locale] },
  { ar: 'تاريخ التوقيع', en: 'Signed on', cell: ({ contract }) => contract.signedOn ?? '' },
  { ar: 'بداية العقد', en: 'Starts on', cell: ({ dto }) => dto.startsOn },
  { ar: 'نهاية العقد', en: 'Ends on', cell: ({ dto }) => dto.annexEndsOn ?? dto.endsOn },
  { ar: 'نهاية المدة الحالية', en: 'Current term ends on', cell: ({ dto }) => dto.termEndsOn },
  { ar: 'آخر يوم بعد الإنهاء', en: 'Ended early on', cell: ({ dto }) => dto.terminatedOn ?? '' },
  { ar: 'التجديد', en: 'Renewal', cell: ({ dto }, locale) => RENEWAL[dto.renewalMode][locale] },
];

export const sendContractExport = async (
  res: Response,
  { locale, ...query }: ExportMarketingContractsQuery,
): Promise<void> => {
  // Read before a header is set, so that a read that fails is still answered as an error.
  const rows = isHeadRequest(res) ? null : await marketingContractService.matching(query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="contracts-${cairoYmd(new Date())}.csv"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  if (rows === null) {
    res.end();
    return;
  }
  await auditService.record({
    entityRef: { moduleId: 'marketing', entityType: 'contract', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'rowCount', old: null, new: rows.length },
      { field: 'filter', old: null, new: JSON.stringify(query) },
    ],
  });
  res.end(
    csvHeader(CONTRACT_EXPORT_COLUMNS, locale) +
      rows.map((row) => csvRow(CONTRACT_EXPORT_COLUMNS, row, locale)).join(''),
  );
};
