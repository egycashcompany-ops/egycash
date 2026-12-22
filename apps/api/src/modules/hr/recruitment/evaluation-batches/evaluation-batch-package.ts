// RW8b — the worker-side package job. Issuing a batch queues this; it builds these artifacts and
// stores them in the Files service:
//
//   1. the official PDF list  — the names table alone, rendered through the existing chromium seam
//   2. the cards PDF          — security check only: every member's National-ID front, ten to an
//                               A4 page (owner, 2026-12-16: «5 on the left and 5 on the right only
//                               id cards … dont put it on low quality»)
//   3. the manifest CSV       — the same rows in machine-readable form (kept on the batch)
//
// There is NO ZIP any more (owner, 2026-12-17: «remove the zip file i dont need it»).
//
// The same builders also serve «معاينة الكشف» (renderEvaluationBatchPreview): the preview is the
// issued PDF rendered from the data as it is now, never saved.
//
// SIZE. Photos go out at full size and quality, and each document is ONE PDF whatever the batch
// (owner, 2026-12-14). What keeps it small is that each photo goes in at its own size (card-image.ts
// says why it used to be four times that) and reaches Chromium on its own, not inside the HTML.
//
// With the PDF driver disabled (no CHROMIUM_PATH — dev/CI) the batch still issues and the package
// reports the reason. The job is retryable from the UI.
import {
  DRIVING_TEST_GRADES,
  HrEvaluationBatchEvents,
  nationalIdCardTag,
} from '@ecms/contracts';
import { applicantService } from '../applicants';
import { logger } from '../../../../infrastructure/logging/logger';
import { type AuthContext } from '../../../../shared/types';
import { emit } from '../../../../platform/kernel/event-bus';
import { fileService, type FileDoc } from '../../../../platform/files';
import {
  PDF_ASSET_ORIGIN,
  pdfDriverEnabled,
  renderPdfFromHtml,
  type PdfAsset,
} from '../../../../platform/pdf';
import { contractBrandingService } from '../../contracts/branding';
import { resolveNationalIdCardCategoryId } from '../applicants/national-id-card.files';
import { DRIVING_GRADE_LABELS } from './batch-form-fields';
import { cardImageHtml, toCardPhoto, type CardImage } from './card-image';
import { resolveEvaluationBatchCategoryId } from './evaluation-batch.files';
import { type BatchItem, type EvaluationBatchDoc } from './evaluation-batch.model';
import { evaluationBatchRepository } from './evaluation-batch.repository';

/** Minimal system context for the worker-side reads/writes (route permissions don't apply here). */
const systemCtx = (userId: string): AuthContext => ({
  userId,
  sessionId: 'system',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  // The package READS the members' files (their ID cards for the PDF, every attachment for the
  // ZIP). Applicant files are private, and `readBuffer` refuses a private file to a caller without
  // `file.download` — with no permissions at all, every card and attachment was silently skipped
  // («لا توجد صورة بطاقة مرفقة» on every page, `attachmentCount: 0`).
  permissions: { 'file.download': 'organization', 'file.view': 'organization' },
  permissionVersion: 0,
  isPrivileged: true,
});

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** RFC-4180 quoting — a name with a comma must not shift every following column. */
const csvCell = (value: string): string => `"${value.replace(/"/g, '""')}"`;

const liveItems = (doc: EvaluationBatchDoc): BatchItem[] =>
  doc.items.filter((i) => i.result !== 'voided');

export const buildManifestCsv = (doc: EvaluationBatchDoc): string => {
  const header = ['#', 'code', 'name', 'nationalId', 'position', 'branch', 'department'];
  const rows = liveItems(doc).map((item, index) =>
    [
      String(index + 1),
      item.applicantCode,
      item.applicantName ?? '',
      item.nationalId ?? '',
      item.placementSnapshotLabel.position ?? '',
      item.placementSnapshotLabel.branch ?? '',
      item.placementSnapshotLabel.department ?? '',
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.map(csvCell).join(','), ...rows].join('\r\n');
};

/** Shared chrome: the company header every generated form carries. */
const headerHtml = (
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
  subtitle: string,
): string => {
  const logo =
    branding.logoDataUri === null
      ? ''
      : `<img class="logo" src="${branding.logoDataUri}" alt="" />`;
  return `<header>${logo}<div><h1>${escapeHtml(branding.headerText)}</h1><div class="dept">${escapeHtml(subtitle)}</div></div></header>`;
};

const BASE_CSS = `
  body { font-family: "Noto Naskh Arabic", "Segoe UI", sans-serif; color: #111; }
  header { display: flex; align-items: center; gap: 12px; padding-bottom: 8px; }
  .logo { height: 48px; }
  h1 { font-size: 16px; margin: 0; }
  .dept { font-size: 12px; color: #444; }
  h2 { font-size: 15px; margin: 10px 0 4px; text-align: center; }
  .meta { margin: 8px 0; font-size: 12px; }
  .meta span { margin-inline-end: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #333; padding: 4px 6px; text-align: right; }
  th { background: #f0f0f0; }
  td.num { text-align: center; width: 34px; }
`;

/** Cards on one page of the cards sheet: two columns of five (owner: «5 on the left and 5 on the right»). */
export const CARDS_PER_PAGE = 10;

/**
 * The CARDS SHEET of a security check: the members' National-ID fronts and nothing else, ten to an
 * A4 page in list order, the first at the top right as Arabic reads.
 *
 * Each card prints at nearly its real size (84 × 53 mm; a card is 85.6 × 54) so it can be read like
 * a photocopy, and each photo goes in at its own full resolution (card-image.ts). A member with no
 * card on file has no cell: the sheet is cards only, and the name is on each card. Null when there
 * is no card to print.
 */
export const buildCardsHtml = (images: readonly CardImage[]): string | null => {
  if (images.length === 0) return null;
  const pages: string[] = [];
  for (let from = 0; from < images.length; from += CARDS_PER_PAGE) {
    const cells = images
      .slice(from, from + CARDS_PER_PAGE)
      .map((image) => `<div class="cell">${cardImageHtml(image)}</div>`)
      .join('');
    pages.push(`<section class="sheet">${cells}</section>`);
  }
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8" />
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    html, body { margin: 0; padding: 0; }
    .sheet {
      display: grid; grid-template-columns: repeat(2, 84mm); grid-template-rows: repeat(5, 53mm);
      column-gap: 8mm; row-gap: 3mm; justify-content: center; align-content: start;
      break-after: page;
    }
    .sheet:last-child { break-after: auto; }
    .cell { width: 84mm; height: 53mm; overflow: hidden; }
    .card { display: block; width: 100%; height: 100%; object-fit: contain; }
  </style></head><body>${pages.join('\n')}</body></html>`;
};

/**
 * The SECURITY CHECK form (`securityCheck`).
 *
 * Its columns are the ones the receiving body asks for and no others: name, job, national id,
 * address, mother's name. No code, no branch, no result — the sheet goes out to be filled in, and
 * a column nobody writes in is a column that confuses the person holding the pen.
 *
 * The master template carries no header at all. This one does, by an explicit decision: an
 * unheaded sheet cannot be traced back to the batch that produced it once it is on a desk with
 * twenty others.
 *
 * The names only: the National-ID cards are their own PDF, the cards sheet (`buildCardsHtml`).
 */
const securityCheckHtml = (
  doc: EvaluationBatchDoc,
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
): string => {
  // Applicants first, then the people HR added to this list by hand — one numbering for both.
  const people = [
    ...liveItems(doc).map((item) => ({
      name: item.applicantName ?? '',
      position: item.placementSnapshotLabel.position ?? '',
      nationalId: item.nationalId ?? '',
      address: item.address ?? '',
      motherName: item.motherName ?? '',
    })),
    ...(doc.manualEntries ?? []).map((e) => ({
      name: e.name,
      position: e.position ?? '',
      nationalId: e.nationalId,
      address: e.address,
      motherName: e.motherName,
    })),
  ];
  const rows = people
    .map(
      (p, index) => `<tr>
      <td class="num">${index + 1}</td>
      <td>${escapeHtml(p.name)}</td>
      <td>${escapeHtml(p.position)}</td>
      <td dir="ltr">${escapeHtml(p.nationalId)}</td>
      <td>${escapeHtml(p.address)}</td>
      <td>${escapeHtml(p.motherName)}</td>
    </tr>`,
    )
    .join('\n');
  const issued = (doc.issuedAt ?? doc.createdAt).toISOString().slice(0, 10);
  return `<section dir="rtl" lang="ar">
  <style>
    ${BASE_CSS}
    header { border-bottom: 2px solid ${branding.primaryColor}; }
  </style>
  ${headerHtml(branding, 'إدارة الموارد البشرية')}
  <h2>${escapeHtml(doc.phaseName.ar)}</h2>
  <div class="meta">
    <span>رقم الدفعة: ${escapeHtml(doc.code)}</span>
    <span>التاريخ: ${issued}</span>
    <span>العدد: ${people.length}</span>
  </div>
  <table>
    <thead><tr>
      <th class="num">م</th><th>الاسم</th><th>الوظيفة</th>
      <th>الرقم القومى</th><th>العنوان</th><th>اسم الأم</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
</section>`;
};

/**
 * The DRIVING TEST form (`drivingTest`) — landscape, as the master is.
 *
 * The rating is four tick columns under one merged head, and they are printed EMPTY when nothing
 * has come back yet: this sheet's job is to be filled in by hand at the wheel. When a grade has
 * since been recorded the same template marks it, so a returned batch reprints as the record of
 * what the examiner decided rather than as a fresh blank.
 *
 * Two named signatories, because the master names two: the HR representative who sent the
 * candidates and the examiner who tested them.
 */
const drivingTestHtml = (
  doc: EvaluationBatchDoc,
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
): string => {
  const grades = DRIVING_TEST_GRADES;
  const rows = liveItems(doc)
    .map(
      (item, index) => `<tr>
      <td class="num">${index + 1}</td>
      <td>${escapeHtml(item.applicantName ?? '')}</td>
      <td dir="ltr">${escapeHtml(item.phone ?? '')}</td>
      ${grades.map((g) => `<td class="tick">${item.grade === g ? '✓' : ''}</td>`).join('')}
      <td>${escapeHtml(item.reason ?? '')}</td>
    </tr>`,
    )
    .join('\n');
  const issued = (doc.issuedAt ?? doc.createdAt).toISOString().slice(0, 10);
  return `<section dir="rtl" lang="ar">
  <style>
    @page { size: A4 landscape; }
    ${BASE_CSS}
    header { border-bottom: 2px solid ${branding.primaryColor}; }
    td.tick { text-align: center; width: 56px; font-size: 14px; }
    th.tick { width: 56px; text-align: center; }
    .sign { margin-top: 28px; display: flex; justify-content: space-between; font-size: 12px; }
    .sign div { min-width: 220px; }
    .sign .who { font-weight: bold; margin-bottom: 6px; }
    .sign .line { margin-top: 10px; }
  </style>
  ${headerHtml(branding, 'إدارة الموارد البشرية')}
  <h2>نموذج إختبار سائقين</h2>
  <div class="meta">
    <span>رقم الدفعة: ${escapeHtml(doc.code)}</span>
    <span>التاريخ: ${issued}</span>
    <span>العدد: ${liveItems(doc).length}</span>
  </div>
  <table>
    <thead>
      <tr>
        <th class="num" rowspan="2">#</th>
        <th rowspan="2">الإسم</th>
        <th rowspan="2">رقم التليفون</th>
        <th class="tick" colspan="${grades.length}">التقييم</th>
        <th rowspan="2">ملاحظات</th>
      </tr>
      <tr>${grades.map((g) => `<th class="tick">${DRIVING_GRADE_LABELS[g].ar}</th>`).join('')}</tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="sign">
    <div><div class="who">ممثل إدارة الموارد البشرية</div><div class="line">الإسم: ____________</div><div class="line">التوقيع: ____________</div></div>
    <div><div class="who">الممتحن</div><div class="line">الإسم: ____________</div><div class="line">التوقيع: ____________</div></div>
  </div>
</section>`;
};

/**
 * Any OTHER batch phase — the shape this file used to print for everything.
 *
 * Phases stay admin-configurable, so a fourth batch phase can be added with no code change and
 * still gets a usable, identified list. It is a fallback, not a form: a new external check with
 * its own paperwork earns its own template here.
 */
const genericListHtml = (
  doc: EvaluationBatchDoc,
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
): string => {
  const rows = liveItems(doc)
    .map(
      (item, index) => `<tr>
      <td class="num">${index + 1}</td>
      <td>${escapeHtml(item.applicantCode)}</td>
      <td>${escapeHtml(item.applicantName ?? '')}</td>
      <td dir="ltr">${escapeHtml(item.nationalId ?? '')}</td>
      <td>${escapeHtml(item.placementSnapshotLabel.position ?? '')}</td>
      <td>${escapeHtml(item.placementSnapshotLabel.branch ?? '')}</td>
      <td></td>
    </tr>`,
    )
    .join('\n');
  const issued = (doc.issuedAt ?? doc.createdAt).toISOString().slice(0, 10);
  return `<section dir="rtl" lang="ar">
  <style>
    ${BASE_CSS}
    header { border-bottom: 2px solid ${branding.primaryColor}; }
    .sign { margin-top: 32px; display: flex; justify-content: space-between; font-size: 12px; }
  </style>
  ${headerHtml(branding, 'إدارة الموارد البشرية')}
  <h2>${escapeHtml(doc.phaseName.ar)} — ${escapeHtml(doc.code)}</h2>
  <div class="meta">
    <span>${escapeHtml(doc.title ?? '')}</span>
    <span>تاريخ الإصدار: ${issued}</span>
    <span>عدد المرشحين: ${liveItems(doc).length}</span>
  </div>
  <table>
    <thead><tr><th class="num">#</th><th>الكود</th><th>الاسم</th><th>الرقم القومي</th><th>الوظيفة</th><th>الفرع</th><th>النتيجة</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="sign"><div>توقيع المُصدِر: ______________</div><div>توقيع المستلم: ______________</div></div>
</section>`;
};

/** Whose card a cell is, and which stored file it prints. Null when none is on file. */
interface CardRef {
  applicantCode: string;
  applicantName: string;
  fileId: string | null;
}

/**
 * The official list — ONE FORM PER PHASE (the fix this file exists for).
 *
 * A security check and a driving test are two different documents: they share no column but the
 * name and the serial, one is portrait and one landscape, one wants an address and a mother's name
 * and the other a phone and a four-level grade. Printing one template for both, with only the
 * heading changing, is what made them look like the same errand.
 *
 * Dispatch is on `phaseKey`, which is stable and seeded; anything unrecognised gets the generic
 * list rather than nothing.
 */
export const buildListHtml = (
  doc: EvaluationBatchDoc,
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
): string => {
  if (doc.phaseKey === 'securityCheck') return securityCheckHtml(doc, branding);
  if (doc.phaseKey === 'drivingTest') return drivingTestHtml(doc, branding);
  return genericListHtml(doc, branding);
};

/** Where each member's National-ID front is filed.
 *
 * Only files in the National-ID CATEGORY — an applicant's other attachments (a CV, a certificate)
 * are in the ZIP already and have no business on the cards sheet. A member with no card on file
 * gets an entry with no file, and no cell on the sheet.
 */
const cardRefsOf = async (
  ctx: AuthContext,
  items: readonly BatchItem[],
  categoryId: string,
): Promise<CardRef[]> => {
  const scope = {
    scope: 'organization' as const,
    userId: ctx.userId,
    branchId: null,
    departmentId: null,
    sectionId: null,
  };
  const listFor = (
    applicantId: string,
    filter: { tag?: string; categoryId?: string; sortDir: 'asc' | 'desc' },
  ) =>
    fileService
      .list(
        {
          page: 1,
          pageSize: 10,
          moduleId: 'hr',
          entityType: 'applicant',
          entityId: applicantId,
          ...filter,
        },
        scope,
      )
      .then((page) => page.items)
      .catch(() => []);
  const out: CardRef[] = [];
  for (const item of items) {
    const applicantId = String(item.applicantId);
    // THE FRONT ONLY (owner, 2026-11-29: «only the front national id card … dont bring the back»).
    // A card image is known by its TAG, as on the applicant's ID panel — wherever it was filed.
    // Only the latest version is listed, so an HR rotate/crop or a replaced photo is what prints;
    // and should two fronts ever be filed, the NEWEST is the one the folder edits and replaces. The
    // back still goes in the ZIP with every other attachment.
    //
    // A card filed before the tags cannot say which side it is, so the category fallback takes
    // the FIRST image filed: the front is photographed and uploaded first everywhere ECMS takes one.
    const front = await listFor(applicantId, { tag: nationalIdCardTag('front'), sortDir: 'desc' });
    const file = front[0] ?? (await listFor(applicantId, { categoryId, sortDir: 'asc' }))[0];
    const printable = file !== undefined && file.mime.startsWith('image/');
    out.push({
      applicantCode: item.applicantCode,
      applicantName: item.applicantName ?? '',
      fileId: printable ? String(file._id) : null,
    });
  }
  return out;
};

/** The card files of the people added to the list by hand, by entry. A missing file is absent. */
const manualCardFilesOf = async (
  ctx: AuthContext,
  doc: EvaluationBatchDoc,
): Promise<Map<string, FileDoc>> => {
  const out = new Map<string, FileDoc>();
  for (const entry of doc.manualEntries ?? []) {
    if (entry.cardFileId === null) continue;
    const file = await fileService
      .getById(String(entry.cardFileId), undefined, ctx)
      .catch(() => null);
    if (file !== null) out.set(String(entry._id), file);
  }
  return out;
};

/** The card fronts of the people added to the list by hand, in list order. */
const manualCardRefsOf = (doc: EvaluationBatchDoc, files: Map<string, FileDoc>): CardRef[] =>
  (doc.manualEntries ?? []).map((entry) => {
    const file = files.get(String(entry._id));
    const printable = file !== undefined && file.mime.startsWith('image/');
    return {
      applicantCode: '',
      applicantName: entry.name,
      fileId: printable ? String(file._id) : null,
    };
  });

/**
 * The cards on the sheet, in list order, and the photos they ask for: each is handed to the renderer
 * beside the HTML. A file that cannot be read is skipped, never fatal: the sheet must still go out.
 */
const loadCards = async (
  ctx: AuthContext,
  refs: readonly CardRef[],
): Promise<{ images: CardImage[]; photos: Map<string, PdfAsset> }> => {
  const images: CardImage[] = [];
  const photos = new Map<string, PdfAsset>();
  for (const { fileId } of refs) {
    const read =
      fileId === null ? null : await fileService.readBuffer(ctx, fileId).catch(() => null);
    if (read === null) continue;
    const src = `${PDF_ASSET_ORIGIN}/card-${photos.size + 1}`;
    const { body, turn } = toCardPhoto(read.doc.mime, read.buffer);
    photos.set(src, { mime: read.doc.mime, body });
    images.push(turn === undefined ? { src } : { src, turn });
  }
  return { images, photos };
};

type SaveFile = (
  displayName: string,
  originalName: string,
  mime: string,
  buffer: Buffer,
) => Promise<FileDoc>;

type Branding = Parameters<typeof buildListHtml>[1];

/** Prints the list (the names table) and saves it. Null when the PDF driver is off. */
const saveList = async (
  doc: EvaluationBatchDoc,
  branding: Branding,
  upload: SaveFile,
): Promise<{ file: FileDoc; pdf: Buffer } | null> => {
  const pdf = await renderPdfFromHtml(buildListHtml(doc, branding));
  if (pdf === null) return null;
  return {
    file: await upload(`${doc.code} list`, `${doc.code}-list.pdf`, 'application/pdf', pdf),
    pdf,
  };
};

/**
 * Prints the cards sheet and saves it: one PDF, whatever the batch. Null when there is no card to
 * print or the PDF driver is off.
 */
const saveCards = async (
  ctx: AuthContext,
  doc: EvaluationBatchDoc,
  refs: readonly CardRef[],
  upload: SaveFile,
): Promise<FileDoc | null> => {
  const { images, photos } = await loadCards(ctx, refs);
  const html = buildCardsHtml(images);
  const pdf = html === null ? null : await renderPdfFromHtml(html, photos);
  return pdf === null
    ? null
    : upload(`${doc.code} cards`, `${doc.code}-cards.pdf`, 'application/pdf', pdf);
};

const brandingOf = (ctx: AuthContext): Promise<Branding> =>
  contractBrandingService
    .resolveRenderBranding(ctx, 'ar')
    .catch(() => ({ logoDataUri: null, headerText: '', primaryColor: '#111111' }));

/**
 * The cards on the sheet, in list order. The cards sheet is the security check's alone; looking
 * for cards in every phase would search the files of a batch that will never print one.
 */
const sheetCardRefsOf = async (
  ctx: AuthContext,
  doc: EvaluationBatchDoc,
  manualCards: Map<string, FileDoc>,
): Promise<CardRef[]> =>
  doc.phaseKey === 'securityCheck'
    ? [
        ...(await cardRefsOf(ctx, liveItems(doc), await resolveNationalIdCardCategoryId()).catch(
          () => [],
        )),
        ...manualCardRefsOf(doc, manualCards),
      ]
    : [];

/**
 * The batch as it prints. «الوظيفة» shows the job the applicant holds NOW; the snapshot taken when
 * they joined the batch is often empty (no job had been chosen yet) and only fills in when nothing
 * newer exists.
 */
const printedDocOf = async (doc: EvaluationBatchDoc): Promise<EvaluationBatchDoc> => {
  const positions = await applicantService
    .currentPositions(doc.items.map((i) => String(i.applicantId)))
    .catch(() => new Map<string, string | null>());
  return {
    ...doc,
    items: doc.items.map((i) => ({
      ...i,
      placementSnapshotLabel: {
        ...i.placementSnapshotLabel,
        position: positions.get(String(i.applicantId)) ?? i.placementSnapshotLabel.position ?? null,
      },
    })),
  } as EvaluationBatchDoc;
};

/** The two documents a batch prints: the names table and (security check) the cards sheet. */
export const BATCH_PREVIEW_PARTS = ['list', 'cards'] as const;
export type BatchPreviewPart = (typeof BATCH_PREVIEW_PARTS)[number];

/**
 * «معاينة الكشف» — one of the batch's documents, rendered NOW from the data as it is, through the
 * very same builders the issued package uses, so the preview and the issued PDF cannot disagree.
 * Never saved anywhere: it is for looking at, before (or after) issuing.
 *
 * Null when the part has nothing to print (no card on file for anybody) or the PDF driver is off.
 */
export const renderEvaluationBatchPreview = async (
  doc: EvaluationBatchDoc,
  part: BatchPreviewPart,
  userId: string,
): Promise<Buffer | null> => {
  const ctx = systemCtx(userId);
  if (part === 'list') {
    return renderPdfFromHtml(buildListHtml(await printedDocOf(doc), await brandingOf(ctx)));
  }
  const refs = await sheetCardRefsOf(ctx, doc, await manualCardFilesOf(ctx, doc));
  const { images, photos } = await loadCards(ctx, refs);
  const html = buildCardsHtml(images);
  return html === null ? null : renderPdfFromHtml(html, photos);
};

/** Handles `hr.evaluationBatch.generated` (reliable tier → executes in the worker). */
export const buildEvaluationBatchPackage = async (batchId: string): Promise<void> => {
  const doc = await evaluationBatchRepository.findByIdSystem(batchId);
  if (doc === null || doc.status === 'draft' || doc.status === 'cancelled') return;
  await evaluationBatchRepository.systemSet(batchId, { 'package.status': 'building' });
  const ctx = systemCtx(String(doc.issuedBy ?? doc.createdBy ?? doc._id));
  try {
    const branding = await brandingOf(ctx);
    const manifestCsv = buildManifestCsv(doc);
    const manualCards = await manualCardFilesOf(ctx, doc);
    const cardRefs = await sheetCardRefsOf(ctx, doc, manualCards);
    const printed = await printedDocOf(doc);

    const categoryId = await resolveEvaluationBatchCategoryId();
    const upload: SaveFile = (displayName, originalName, mime, buffer) =>
      fileService.upload(
        ctx,
        {
          moduleId: 'hr',
          entityType: 'evaluationBatch',
          entityId: batchId,
          categoryId,
          displayName,
          visibility: 'private',
          tags: [],
        },
        { originalName, mime, size: buffer.length, buffer },
      );

    const list = await saveList(printed, branding, upload);
    const cards = await saveCards(ctx, doc, cardRefs, upload);

    // NO ZIP ANY MORE (owner, 2026-12-17: «remove the zip file i dont need it»). The package is the
    // two PDFs; the archive fields are cleared so an older ZIP is never offered beside a new list.
    await evaluationBatchRepository.systemSet(batchId, {
      'package.status': 'ready',
      'package.listPdfFileId': list?.file._id ?? null,
      'package.cardsPdfFileId': cards?._id ?? null,
      'package.archiveFileId': null,
      'package.archiveFileIds': [],
      'package.manifestCsv': manifestCsv,
      'package.attachmentCount': 0,
      'package.omittedFiles': [],
      'package.archiveFailed': false,
      'package.builtAt': new Date(),
      // The reason rides along so the UI can say why there is no PDF.
      'package.error': list === null ? 'the PDF driver is disabled; no PDF was produced' : null,
    });
    if (list === null && pdfDriverEnabled()) logger.warn({ batchId }, 'pdf driver returned null');
    await emit(HrEvaluationBatchEvents.BatchPackageReady, {
      batchId,
      code: doc.code,
      ...(list === null ? {} : { listPdfFileId: String(list.file._id) }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'package build failed';
    logger.error({ err: error, batchId }, 'evaluation batch package build failed');
    await evaluationBatchRepository.systemSet(batchId, {
      'package.status': 'failed',
      'package.error': message,
      'package.archiveFailed': false,
    });
    await emit(HrEvaluationBatchEvents.BatchPackageFailed, {
      batchId,
      code: doc.code,
      error: message,
    }).catch(() => undefined);
  }
};
