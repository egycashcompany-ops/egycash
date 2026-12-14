// RW8b — the worker-side package job. Issuing a batch queues this; it builds three artifacts and
// stores them in the Files service:
//
//   1. the official PDF list  — rendered through the existing chromium seam
//   2. the manifest CSV       — the same rows in machine-readable form
//   3. the export package     — a ZIP holding list.pdf (the table), manifest.csv and
//                               attachments/<applicantCode>/… for every member
//
// SIZE. Photos go out at full size and quality, so nothing here may be allowed to grow without
// limit: a list or a ZIP over PACKAGE_PART_MAX_BYTES becomes several numbered files. The PDF
// carries each photo at its own size (card-image.ts says why it used to be four times that), and
// the ZIP holds each photo once — its list.pdf is the table, the photos are under attachments/.
//
// The list is saved BEFORE the ZIP is built: a ZIP that fails costs the ZIP, not the list.
//
// With the PDF driver disabled (no CHROMIUM_PATH — dev/CI) the batch still issues: the ZIP is
// built without `list.pdf` and the package reports the reason, exactly the graceful degradation
// contracts uses. The job is retryable from the UI.
import archiver from 'archiver';
import {
  DRIVING_TEST_GRADES,
  HrEvaluationBatchEvents,
  nationalIdCardTag,
  type BatchPackageOmittedFileDto,
} from '@ecms/contracts';
import { applicantService } from '../applicants';
import { logger } from '../../../../infrastructure/logging/logger';
import { type AuthContext } from '../../../../shared/types';
import { emit } from '../../../../platform/kernel/event-bus';
import { fileService, type FileDoc } from '../../../../platform/files';
import { pdfDriverEnabled, renderPdfFromHtml } from '../../../../platform/pdf';
import { contractBrandingService } from '../../contracts/branding';
import { resolveNationalIdCardCategoryId } from '../applicants/national-id-card.files';
import { DRIVING_GRADE_LABELS } from './batch-form-fields';
import { CARD_MAX_HEIGHT, cardImageHtml, toCardImage, type CardImage } from './card-image';
import { PACKAGE_PART_MAX_BYTES, resolveEvaluationBatchCategoryId } from './evaluation-batch.files';
import { type BatchItem, type EvaluationBatchDoc } from './evaluation-batch.model';
import { evaluationBatchRepository } from './evaluation-batch.repository';
import { packBySize, uniqueEntryName } from './package-parts';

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
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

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
    ].map(csvCell).join(','),
  );
  return [header.map(csvCell).join(','), ...rows].join('\r\n');
};

/** Shared chrome: the company header every generated form carries. */
const headerHtml = (
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
  subtitle: string,
): string => {
  const logo =
    branding.logoDataUri === null ? '' : `<img class="logo" src="${branding.logoDataUri}" alt="" />`;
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

const cardCss = (primaryColor: string): string => `
    ${BASE_CSS}
    header { border-bottom: 2px solid ${primaryColor}; }
    .card-page { page-break-before: always; text-align: center; }
    .card-page.follows-header { page-break-before: auto; }
    .card-name { font-size: 13px; margin-bottom: 8px; font-weight: bold; }
    .card { max-width: 100%; max-height: ${CARD_MAX_HEIGHT}; margin: 6px auto; display: block; border: 1px solid #999; }
    .card-missing { font-size: 12px; color: #666; margin-top: 24px; }
`;

/**
 * One page per card. A candidate with no card on file is still named, so the reader knows a page is
 * missing rather than silently receiving a shorter stack.
 */
const cardPagesHtml = (cards: readonly BatchCard[], firstFollowsHeader = false): string =>
  cards
    .map(
      (card, index) => `<section class="card-page${firstFollowsHeader && index === 0 ? ' follows-header' : ''}">
      <div class="card-name">${escapeHtml(card.applicantName)}${card.applicantCode === '' ? '' : ` — ${escapeHtml(card.applicantCode)}`}</div>
      ${card.images.map(cardImageHtml).join('\n')}
      ${card.images.length > 0 ? '' : `<div class="card-missing">${card.tooLarge === true ? 'تعذّر إدراج صورة البطاقة لكبر حجمها، وهي مرفقة في حزمة التصدير' : 'لا توجد صورة بطاقة مرفقة'}</div>`}
    </section>`,
    )
    .join('\n');

/**
 * A LATER part of a list too big for one file: the card pages that did not fit in the part before,
 * under the same header and batch number so a loose sheet can still be traced back.
 */
export const buildCardsPartHtml = (
  doc: EvaluationBatchDoc,
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
  cards: readonly BatchCard[],
  part: number,
): string => `<section dir="rtl" lang="ar">
  <style>${cardCss(branding.primaryColor)}</style>
  ${headerHtml(branding, 'إدارة الموارد البشرية')}
  <h2>${escapeHtml(doc.phaseName.ar)}</h2>
  <div class="meta">
    <span>رقم الدفعة: ${escapeHtml(doc.code)}</span>
    <span>صور البطاقات — الجزء ${part}</span>
  </div>
  ${cardPagesHtml(cards, true)}
</section>`;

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
 * `cards` are the National-ID images, ONE PER PAGE after the table, in the same order as the rows.
 */
const securityCheckHtml = (
  doc: EvaluationBatchDoc,
  branding: { logoDataUri: string | null; headerText: string; primaryColor: string },
  cards: readonly BatchCard[],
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
  <style>${cardCss(branding.primaryColor)}</style>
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
  ${cardPagesHtml(cards)}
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

/** One member's National-ID images, already loaded. */
export interface BatchCard {
  applicantCode: string;
  applicantName: string;
  images: readonly CardImage[];
  /** The photo is on file but no PDF can hold it; the page says where it is instead. */
  tooLarge?: boolean;
}

/** A member's card page before its photo is read: the size is known, the bytes are not in memory. */
interface CardRef {
  applicantCode: string;
  applicantName: string;
  fileId: string | null;
  size: number;
  tooLarge?: boolean;
}

/** One stored file on its way into the ZIP. */
interface AttachmentRef {
  owner: string;
  entryName: string;
  fileName: string;
  fileId: string;
  size: number;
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
  cards: readonly BatchCard[] = [],
): string => {
  if (doc.phaseKey === 'securityCheck') return securityCheckHtml(doc, branding, cards);
  if (doc.phaseKey === 'drivingTest') return drivingTestHtml(doc, branding);
  return genericListHtml(doc, branding);
};

/** Where each member's National-ID front is filed.
 *
 * Only files in the National-ID CATEGORY — an applicant's other attachments (a CV, a certificate)
 * are in the ZIP already and have no business in a security list. A member with no card on file
 * still gets an entry with no images, so the form names them and says the page is missing rather
 * than quietly shipping a shorter stack.
 *
 * Only WHERE, not the bytes: the photos are read part by part, so a large batch never sits in
 * memory whole.
 */
const cardRefsOf = async (
  ctx: AuthContext,
  items: readonly BatchItem[],
  categoryId: string,
): Promise<CardRef[]> => {
  const scope = { scope: 'organization' as const, userId: ctx.userId, branchId: null, departmentId: null, sectionId: null };
  const listFor = (applicantId: string, filter: { tag?: string; categoryId?: string }) =>
    fileService
      .list(
        {
          page: 1,
          pageSize: 10,
          sortDir: 'asc',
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
    // Only the latest version is listed, so an HR rotate/crop is what prints. The back still goes
    // in the ZIP with every other attachment.
    //
    // A card filed before the tags cannot say which side it is, so the category fallback takes
    // the FIRST image filed: the front is photographed and uploaded first everywhere ECMS takes one.
    const front = await listFor(applicantId, { tag: nationalIdCardTag('front') });
    const file = front[0] ?? (await listFor(applicantId, { categoryId }))[0];
    const printable = file !== undefined && file.mime.startsWith('image/');
    out.push({
      applicantCode: item.applicantCode,
      applicantName: item.applicantName ?? '',
      fileId: printable ? String(file._id) : null,
      size: printable ? file.size : 0,
    });
  }
  return out;
};

/** The card files of the people added to the list by hand, by entry. A missing file is absent. */
const manualCardFilesOf = async (ctx: AuthContext, doc: EvaluationBatchDoc): Promise<Map<string, FileDoc>> => {
  const out = new Map<string, FileDoc>();
  for (const entry of doc.manualEntries ?? []) {
    if (entry.cardFileId === null) continue;
    const file = await fileService.getById(String(entry.cardFileId), undefined, ctx).catch(() => null);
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
      size: printable ? file.size : 0,
    };
  });

/** A file that cannot be read is skipped, never fatal: the list must still go out. */
const loadCards = async (ctx: AuthContext, refs: readonly CardRef[]): Promise<BatchCard[]> => {
  const out: BatchCard[] = [];
  for (const ref of refs) {
    const read = ref.fileId === null ? null : await fileService.readBuffer(ctx, ref.fileId).catch(() => null);
    out.push({
      applicantCode: ref.applicantCode,
      applicantName: ref.applicantName,
      images: read === null ? [] : [toCardImage(read.doc.mime, read.buffer)],
      ...(ref.tooLarge === true ? { tooLarge: true } : {}),
    });
  }
  return out;
};

/** Everything filed on one applicant, by name and size. The bytes are read part by part later. */
const attachmentRefsOf = async (ctx: AuthContext, item: BatchItem): Promise<AttachmentRef[]> => {
  const out: AttachmentRef[] = [];
  const taken = new Set<string>();
  for (let page = 1; ; page += 1) {
    const files = await fileService.list(
      { page, pageSize: 50, sortDir: 'desc', moduleId: 'hr', entityType: 'applicant', entityId: String(item.applicantId) },
      { scope: 'organization', userId: ctx.userId, branchId: null, departmentId: null, sectionId: null },
    );
    for (const file of files.items) {
      out.push({
        owner: item.applicantCode,
        entryName: `attachments/${item.applicantCode}/${uniqueEntryName(taken, file.originalName)}`,
        fileName: file.originalName,
        fileId: String(file._id),
        size: file.size,
      });
    }
    if (page >= files.meta.totalPages) return out;
  }
};

/**
 * The cards of the people added by hand. They used to reach the ZIP only inside list.pdf, which now
 * holds the table alone. The folder carries their row number in the list: they have no code.
 */
const manualAttachmentRefsOf = (doc: EvaluationBatchDoc, files: Map<string, FileDoc>): AttachmentRef[][] =>
  (doc.manualEntries ?? []).flatMap((entry, index) => {
    const file = files.get(String(entry._id));
    if (file === undefined) return [];
    const row = liveItems(doc).length + index + 1;
    const entryName = `attachments/added-${row}/${uniqueEntryName(new Set(), file.originalName)}`;
    return [[{ owner: entry.name, entryName, fileName: file.originalName, fileId: String(file._id), size: file.size }]];
  });

const zip = async (entries: { name: string; buffer: Buffer }[]): Promise<Buffer> => {
  const archive = archiver('zip', { zlib: { level: 9 } });
  const chunks: Buffer[] = [];
  archive.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<void>((resolve, reject) => {
    archive.on('end', () => resolve());
    archive.on('error', (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))));
  });
  for (const entry of entries) archive.append(entry.buffer, { name: entry.name });
  await archive.finalize();
  await done;
  return Buffer.concat(chunks);
};

type UploadPart = (displayName: string, originalName: string, mime: string, buffer: Buffer) => Promise<FileDoc>;

type Branding = Parameters<typeof buildListHtml>[1];

/** Room kept in every part for what is not a photo: the table, the fonts, the ZIP's own directory. */
const PART_OVERHEAD_BYTES = 1024 * 1024;

/** `<code>-list.pdf` for a list in one file, `<code>-list-part-2.pdf` for a part of a bigger one. */
const partName = (base: string, part: number, only: boolean, extension: string): string =>
  only ? `${base}${extension}` : `${base}-part-${part}${extension}`;

/**
 * Prints the list and saves it, in as many parts as it takes. Null when the PDF driver is off.
 *
 * Parts are planned from the stored sizes and then CHECKED against the real output: a format PDF
 * has no room for (WebP, PNG) grows when printed, so a part that comes out too big is halved and
 * printed again. One card too big even alone keeps its page, and the page says where the photo is.
 */
const saveListParts = async (
  ctx: AuthContext,
  doc: EvaluationBatchDoc,
  branding: Branding,
  refs: readonly CardRef[],
  upload: UploadPart,
): Promise<FileDoc[] | null> => {
  const waiting = packBySize(refs.map((ref) => [ref]), PACKAGE_PART_MAX_BYTES - PART_OVERHEAD_BYTES);
  const saved: FileDoc[] = [];
  for (let group = waiting.shift(); group !== undefined; group = waiting.shift()) {
    const part = saved.length + 1;
    const cards = await loadCards(ctx, group);
    const pdf = await renderPdfFromHtml(
      part === 1 ? buildListHtml(doc, branding, cards) : buildCardsPartHtml(doc, branding, cards, part),
    );
    if (pdf === null) return null;
    if (pdf.length > PACKAGE_PART_MAX_BYTES) {
      const [only] = group;
      if (group.length > 1) {
        const half = Math.ceil(group.length / 2);
        waiting.unshift(group.slice(0, half), group.slice(half));
        continue;
      }
      if (only !== undefined && only.fileId !== null) {
        waiting.unshift([{ ...only, fileId: null, size: 0, tooLarge: true }]);
        continue;
      }
    }
    const name = partName(`${doc.code}-list`, part, part === 1 && waiting.length === 0, '.pdf');
    saved.push(await upload(`${doc.code} list`, name, 'application/pdf', pdf));
  }
  return saved;
};

/**
 * Builds and saves the ZIP, in as many parts as it takes, reading one part's files at a time.
 *
 * The first part carries the manifest and the table; every file goes in as it is stored. One that
 * cannot go in, because it cannot be read or is bigger than a whole part, is reported by name.
 */
const saveArchiveParts = async (
  ctx: AuthContext,
  doc: EvaluationBatchDoc,
  documents: readonly { name: string; buffer: Buffer }[],
  groups: readonly (readonly AttachmentRef[])[],
  upload: UploadPart,
): Promise<{ saved: FileDoc[]; attachmentCount: number; omitted: BatchPackageOmittedFileDto[] }> => {
  const limit = PACKAGE_PART_MAX_BYTES - PART_OVERHEAD_BYTES;
  const omitted: BatchPackageOmittedFileDto[] = [];
  const omit = (ref: AttachmentRef, reason: BatchPackageOmittedFileDto['reason']): void => {
    omitted.push({ owner: ref.owner, fileName: ref.fileName, reason });
  };
  const fitting = groups.map((group) =>
    group.filter((ref) => {
      if (ref.size <= limit) return true;
      omit(ref, 'tooLarge');
      return false;
    }),
  );
  const parts = packBySize(fitting, limit, documents.reduce((sum, entry) => sum + entry.buffer.length, 0));
  const saved: FileDoc[] = [];
  let attachmentCount = 0;
  for (const [index, refs] of parts.entries()) {
    const entries = index === 0 ? [...documents] : [];
    for (const ref of refs) {
      const read = await fileService.readBuffer(ctx, ref.fileId).catch(() => null);
      if (read === null) {
        omit(ref, 'unreadable');
        continue;
      }
      attachmentCount += 1;
      entries.push({ name: ref.entryName, buffer: read.buffer });
    }
    const name = partName(doc.code, index + 1, parts.length === 1, '.zip');
    saved.push(await upload(`${doc.code} package`, name, 'application/zip', await zip(entries)));
  }
  return { saved, attachmentCount, omitted };
};

/** Handles `hr.evaluationBatch.generated` (reliable tier → executes in the worker). */
export const buildEvaluationBatchPackage = async (batchId: string): Promise<void> => {
  const doc = await evaluationBatchRepository.findByIdSystem(batchId);
  if (doc === null || doc.status === 'draft' || doc.status === 'cancelled') return;
  await evaluationBatchRepository.systemSet(batchId, { 'package.status': 'building' });
  const ctx = systemCtx(String(doc.issuedBy ?? doc.createdBy ?? doc._id));
  // What this build has put on the batch so far. A failure keeps it: see the catch.
  let listSaved = false;
  try {
    const branding = await contractBrandingService
      .resolveRenderBranding(ctx, 'ar')
      .catch(() => ({ logoDataUri: null, headerText: '', primaryColor: '#111111' }));
    const manifestCsv = buildManifestCsv(doc);
    const manualCards = await manualCardFilesOf(ctx, doc);
    // The card pages are the security form's alone; looking for them in every phase would search
    // the files of a batch that will never print one.
    const cards =
      doc.phaseKey === 'securityCheck'
        ? [
            ...(await cardRefsOf(ctx, liveItems(doc), await resolveNationalIdCardCategoryId()).catch(() => [])),
            ...manualCardRefsOf(doc, manualCards),
          ]
        : [];
    // «الوظيفة» prints the job the applicant holds NOW; the snapshot taken when they joined the
    // batch is often empty (no job had been chosen yet) and only fills in when nothing newer exists.
    const positions = await applicantService
      .currentPositions(doc.items.map((i) => String(i.applicantId)))
      .catch(() => new Map<string, string | null>());
    const printed: EvaluationBatchDoc = {
      ...doc,
      items: doc.items.map((i) => ({
        ...i,
        placementSnapshotLabel: {
          ...i.placementSnapshotLabel,
          position: positions.get(String(i.applicantId)) ?? i.placementSnapshotLabel.position ?? null,
        },
      })),
    } as EvaluationBatchDoc;

    const categoryId = await resolveEvaluationBatchCategoryId();
    const upload: UploadPart = (displayName, originalName, mime, buffer) =>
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

    const list = await saveListParts(ctx, printed, branding, cards, upload);
    const listIds = (list ?? []).map((file) => file._id);
    if (list !== null) {
      await evaluationBatchRepository.systemSet(batchId, {
        'package.listPdfFileId': listIds[0] ?? null,
        'package.listPdfFileIds': listIds,
        'package.manifestCsv': manifestCsv,
        'package.builtAt': new Date(),
      });
      listSaved = true;
    }

    // The ZIP's own list is the table alone: every photo it would repeat is under attachments/.
    const table = list === null ? null : await renderPdfFromHtml(buildListHtml(printed, branding));
    const groups: AttachmentRef[][] = [];
    for (const item of liveItems(doc)) groups.push(await attachmentRefsOf(ctx, item));
    groups.push(...manualAttachmentRefsOf(doc, manualCards));
    const archive = await saveArchiveParts(
      ctx,
      doc,
      [
        { name: 'manifest.csv', buffer: Buffer.from(manifestCsv, 'utf8') },
        ...(table === null ? [] : [{ name: 'list.pdf', buffer: table }]),
      ],
      groups,
      upload,
    );
    const archiveIds = archive.saved.map((file) => file._id);

    await evaluationBatchRepository.systemSet(batchId, {
      'package.status': 'ready',
      'package.listPdfFileId': listIds[0] ?? null,
      'package.listPdfFileIds': listIds,
      'package.archiveFileId': archiveIds[0] ?? null,
      'package.archiveFileIds': archiveIds,
      'package.manifestCsv': manifestCsv,
      'package.attachmentCount': archive.attachmentCount,
      'package.omittedFiles': archive.omitted,
      'package.archiveFailed': false,
      'package.builtAt': new Date(),
      // With no driver the package is still usable — the reason rides along so the UI can say so.
      'package.error': list === null ? 'the PDF driver is disabled; the package holds no list.pdf' : null,
    });
    if (list === null && pdfDriverEnabled()) logger.warn({ batchId }, 'pdf driver returned null');
    if (archive.omitted.length > 0) {
      logger.warn({ batchId, omitted: archive.omitted.length }, 'evaluation batch package left files out');
    }
    await emit(HrEvaluationBatchEvents.BatchPackageReady, {
      batchId,
      code: doc.code,
      ...(listIds[0] === undefined ? {} : { listPdfFileId: String(listIds[0]) }),
      archiveFileId: String(archiveIds[0]),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'package build failed';
    logger.error({ err: error, batchId, listSaved }, 'evaluation batch package build failed');
    await evaluationBatchRepository.systemSet(batchId, {
      'package.status': 'failed',
      'package.error': message,
      'package.archiveFailed': listSaved,
      // The new list is on the batch; an older ZIP beside it would describe other people.
      ...(listSaved
        ? {
            'package.archiveFileId': null,
            'package.archiveFileIds': [],
            'package.attachmentCount': 0,
            'package.omittedFiles': [],
          }
        : {}),
    });
    await emit(HrEvaluationBatchEvents.BatchPackageFailed, {
      batchId,
      code: doc.code,
      error: message,
    }).catch(() => undefined);
  }
};
