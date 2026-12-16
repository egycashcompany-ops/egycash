// The package renderers are pure functions of the stored batch (RW8b) — the ZIP and the Files
// writes are exercised by the integration suite; these cover the document content itself.
//
// ONE FORM PER PHASE is what these mostly pin. The security check and the driving test are two
// different documents — they share no column but the name and the serial — and the single template
// that used to serve both is why they were reported as the same errand. So each form is checked
// for the columns it MUST carry and, just as importantly, for the ones it must NOT.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  CARDS_PER_PAGE,
  buildCardsHtml,
  buildListHtml,
  buildManifestCsv,
} from './evaluation-batch-package';
import { packageDto } from './evaluation-batch.mapper';
import { emptyPackage, type BatchItem, type EvaluationBatchDoc } from './evaluation-batch.model';

const item = (over: Partial<BatchItem>): BatchItem => ({
  applicantId: new Types.ObjectId(),
  applicantCode: 'APP-2026-000001',
  applicantName: 'أحمد محمد',
  evaluationId: new Types.ObjectId(),
  placementSnapshot: {
    jobTitleId: null,
    departmentId: null,
    branchId: null,
    sectionId: null,
  },
  placementSnapshotLabel: { position: 'أمين خزينة', branch: 'المعادي', department: 'العمليات' },
  nationalId: '29001011234567',
  motherName: 'فاطمة علي',
  address: 'شارع 9، المعادي، القاهرة',
  phone: '01012345678',
  result: 'pending',
  grade: null,
  reason: null,
  resultFileId: null,
  decidedBy: null,
  decidedAt: null,
  ...over,
});

const batch = (items: BatchItem[], over: Partial<EvaluationBatchDoc> = {}): EvaluationBatchDoc =>
  ({
    _id: new Types.ObjectId(),
    code: 'SEC-2026-000007',
    phaseKey: 'securityCheck',
    phaseName: { ar: 'الفحص الأمني', en: 'Security Check' },
    title: 'دفعة يوليو',
    items,
    issuedAt: new Date('2026-07-20T00:00:00.000Z'),
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    ...over,
  }) as unknown as EvaluationBatchDoc;

const driving = (items: BatchItem[]): EvaluationBatchDoc =>
  batch(items, {
    code: 'DRV-2026-000003',
    phaseKey: 'drivingTest',
    phaseName: { ar: 'اختبار القيادة', en: 'Driving Test' },
  } as Partial<EvaluationBatchDoc>);

const branding = { logoDataUri: null, headerText: 'EgyCash', primaryColor: '#0a0a0a' };

describe('evaluation batch package — manifest', () => {
  it('numbers the rows and quotes every cell', () => {
    const csv = buildManifestCsv(batch([item({}), item({ applicantCode: 'APP-2026-000002' })]));
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('"#","code","name","nationalId","position","branch","department"');
    expect(lines[1]).toContain('"1","APP-2026-000001"');
    expect(lines[2]).toContain('"2","APP-2026-000002"');
  });

  it('escapes a quote instead of breaking the column layout', () => {
    const csv = buildManifestCsv(batch([item({ applicantName: 'اسم "مستعار"' })]));
    expect(csv).toContain('"اسم ""مستعار"""');
  });

  it('leaves voided items out — they were retired before the package went out', () => {
    const csv = buildManifestCsv(
      batch([item({ result: 'voided' }), item({ applicantCode: 'APP-2' })]),
    );
    const rows = csv.split('\r\n').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('"APP-2"');
  });
});

describe('the security check form', () => {
  it('prints the six columns the receiving body asks for, in order', () => {
    const html = buildListHtml(batch([item({})]), branding);
    const head = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'));
    const headers = [...head.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    expect(headers).toEqual(['م', 'الاسم', 'الوظيفة', 'الرقم القومى', 'العنوان', 'اسم الأم']);
    // …and the two values no other form in this system carries.
    expect(html).toContain('فاطمة علي');
    expect(html).toContain('شارع 9، المعادي، القاهرة');
  });

  it('prints no result column — the sheet goes out to be filled in', () => {
    const html = buildListHtml(batch([item({})]), branding);
    expect(html).not.toContain('<th>النتيجة</th>');
    expect(html).not.toContain('<th>الفرع</th>');
  });

  it('carries the batch identity so a loose sheet can be traced back', () => {
    const html = buildListHtml(batch([item({})]), branding);
    expect(html).toContain('SEC-2026-000007');
    expect(html).toContain('EgyCash');
    expect(html).toContain('dir="rtl"');
  });

  // Owner, 2026-12-16: «separate the pdf … with names only (كشف)».
  it('is the names alone: no card in it', () => {
    const html = buildListHtml(batch([item({})]), branding);
    expect(html).not.toContain('class="card');
    expect(html).not.toContain('<img');
  });
});

// Owner, 2026-12-16: «in one page put like 5 on the left and 5 on the right only id cards and dont
// put it on low quality i need it to be visiable».
describe('the ID cards sheet', () => {
  const cards = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ src: `https://pdf-asset.invalid/card-${i + 1}` }));

  it('puts ten cards on a page, two columns of five, in list order', () => {
    const html = buildCardsHtml(cards(23)) ?? '';
    const pages = html.split('<section class="sheet">').slice(1);
    expect(pages.map((page) => page.match(/class="cell"/g)?.length)).toEqual([10, 10, 3]);
    expect(CARDS_PER_PAGE).toBe(10);
    expect(html).toContain('grid-template-columns: repeat(2, 84mm)');
    expect(html).toContain('grid-template-rows: repeat(5, 53mm)');
    const order = [...html.matchAll(/card-(\d+)"/g)].map((m) => Number(m[1]));
    expect(order).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
  });

  it('fits five rows and two columns on an A4 page, each card nearly its real size', () => {
    const html = buildCardsHtml(cards(1)) ?? '';
    expect(html).toContain('size: A4 portrait; margin: 8mm');
    // 297 − 2×8 = 281 mm of height for 5 × 53 + 4 × 3; 210 − 16 = 194 mm of width for 2 × 84 + 8.
    expect(5 * 53 + 4 * 3).toBeLessThanOrEqual(297 - 2 * 8);
    expect(2 * 84 + 8).toBeLessThanOrEqual(210 - 2 * 8);
    // An ID card is 85.6 × 54 mm: the cell keeps its shape.
    expect(Math.abs(84 / 53 - 85.6 / 54)).toBeLessThan(0.01);
  });

  it('is cards only: no name, no table, no header', () => {
    const html = buildCardsHtml(cards(2)) ?? '';
    expect(html).not.toContain('<table');
    expect(html).not.toContain('<header');
    expect(html.replace(/<style>[\s\S]*<\/style>/, '')).not.toMatch(/[؀-ۿ]/);
  });

  it('shows each whole card, never cut or stretched, and asks for the photo as it is stored', () => {
    const html = buildCardsHtml(cards(1)) ?? '';
    expect(html).toContain('object-fit: contain');
    expect(html).toContain('<img class="card" src="https://pdf-asset.invalid/card-1"');
  });

  it('is nothing at all when nobody has a card on file', () => {
    expect(buildCardsHtml([])).toBeNull();
  });
});

describe('the driving test form', () => {
  it('prints the phone and the four grade columns, and no national id', () => {
    const html = buildListHtml(driving([item({})]), branding);
    expect(html).toContain('نموذج إختبار سائقين');
    expect(html).toContain('01012345678');
    for (const label of ['ضعيف', 'جيد', 'جيد جداً', 'إمتياز']) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain('29001011234567');
    expect(html).not.toContain('اسم الأم');
  });

  it('is landscape, as the master is', () => {
    expect(buildListHtml(driving([item({})]), branding)).toContain('size: A4 landscape');
  });

  it('names both signatories', () => {
    const html = buildListHtml(driving([item({})]), branding);
    expect(html).toContain('ممثل إدارة الموارد البشرية');
    expect(html).toContain('الممتحن');
  });

  it('leaves the grade columns empty when nothing has come back', () => {
    const html = buildListHtml(driving([item({ grade: null })]), branding);
    expect(html).not.toContain('✓');
  });

  it('marks exactly the grade the examiner recorded', () => {
    const html = buildListHtml(driving([item({ grade: 'veryGood' })]), branding);
    expect(html.match(/✓/g)).toHaveLength(1);
  });
});

describe('any other phase still gets a usable list', () => {
  it('falls back rather than printing nothing for an admin-added phase', () => {
    const other = batch([item({})], {
      code: 'MED-2026-000001',
      phaseKey: 'someNewCheck',
      phaseName: { ar: 'فحص جديد', en: 'New check' },
    } as Partial<EvaluationBatchDoc>);
    const html = buildListHtml(other, branding);
    expect(html).toContain('MED-2026-000001');
    expect(html).toContain('فحص جديد');
    expect(html).toContain('<th>النتيجة</th>');
  });
});

describe('every form, whatever the phase', () => {
  it('escapes applicant-supplied text so a name can never inject markup', () => {
    for (const doc of [
      batch([item({ applicantName: '<script>x</script>' })]),
      driving([item({ applicantName: '<script>x</script>' })]),
    ]) {
      const html = buildListHtml(doc, branding);
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;');
    }
  });

  it('counts only the live members', () => {
    const html = buildListHtml(batch([item({}), item({ result: 'voided' })]), branding);
    expect(html).toContain('العدد: 1');
  });
});

describe('the package as the page receives it', () => {
  const list = new Types.ObjectId();
  const archive = new Types.ObjectId();

  it('reads a package built before a ZIP could have parts as one PDF and one ZIP', () => {
    const { archiveFileIds, omittedFiles, archiveFailed, cardsPdfFileId, ...old } = emptyPackage();
    expect([archiveFileIds, omittedFiles, archiveFailed, cardsPdfFileId]).toEqual([
      [],
      [],
      false,
      null,
    ]);
    const dto = packageDto({
      ...old,
      status: 'ready',
      listPdfFileId: list,
      archiveFileId: archive,
    });
    expect(dto).toMatchObject({
      listPdfFileId: String(list),
      // Built before the cards had a PDF of their own: they are inside that list.
      cardsPdfFileId: null,
      archiveFileIds: [String(archive)],
      omittedFiles: [],
      archiveFailed: false,
    });
  });

  it('offers the cards sheet beside the list', () => {
    const cards = new Types.ObjectId();
    const dto = packageDto({
      ...emptyPackage(),
      status: 'ready',
      listPdfFileId: list,
      cardsPdfFileId: cards,
    });
    expect(dto).toMatchObject({ listPdfFileId: String(list), cardsPdfFileId: String(cards) });
  });

  it('gives no file for a package that has none', () => {
    expect(packageDto(emptyPackage())).toMatchObject({
      listPdfFileId: null,
      cardsPdfFileId: null,
      archiveFileIds: [],
    });
  });
});
