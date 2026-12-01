// The owner's four letters, as his Word files print them (SEC-2a, security-module-design §4).
//
// The words here are HIS — the letterheads, the forms of address, the two paragraphs that explain
// who EGYCASH is and what it is asking for, and the police station's own two letters that the
// company prepares on its behalf. They are a record of his documents, like a quotation in a
// comment, which is why this file is listed in `VERBATIM_PAPERS`
// (scripts/check-formal-arabic.mjs) alongside `hiring-papers.ts`: his spelling is not ours to
// correct, and «مدرية أمن الجيزة» on document 4 is his typo, kept.
//
// WHOSE NAMES ARE NOT HERE. His documents 2, 3 and 4 carry typed signatories — two company
// officers and three from the station. The ranks and the roles are the letter's structure and are
// reproduced; the six personal NAMES are not, and the block prints a line to sign instead. That is
// the same treatment every one of his fourteen hiring papers gets (`hiring-papers.ts`: his sample
// bank letter carried one employee's facts, and none of them is in the repository), and it is the
// honest one for a paper whose signatories change with a posting.
//
// WHAT IS FILLED AND WHAT IS LEFT BLANK:
//
//   · the four facts per person come from the directory seams — nothing here is collected twice;
//   · a fact HR has nothing on file for prints as a DOTTED LINE, as his blank papers do, and the
//     response names it so a clerk can fix it before carrying the letter to the station;
//   · the COMPANY letters carry today's date, because the company is writing them today;
//   · the STATION letter's «بتاريخ / / 2026» is left blank. That date is the station's to write
//     when it acts, and filling it would be us dating somebody else's decision.
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { type SecurityLicenceLetterKind, type SecurityLicenceLetterRowDto } from '@ecms/contracts';

/** A row's fact, or the dotted line his blank papers leave to write on. */
const or = (value: string | null): string =>
  value === null || value.trim() === '' ? '<span class="blank">………………</span>' : esc(value);

/** The only escaping this file needs: every value in a row comes from the database. */
const esc = (value: string): string =>
  value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');

/** «dd / mm / yyyy» — his own spacing on «التاريخ : / / 2026». */
export const letterDate = (on: Date): string => {
  const d = String(on.getUTCDate()).padStart(2, '0');
  const m = String(on.getUTCMonth() + 1).padStart(2, '0');
  return `${d} / ${m} / ${String(on.getUTCFullYear())}`;
};

/** The table every one of the four prints, under the column names that letter uses. */
const rowsTable = (rows: readonly SecurityLicenceLetterRowDto[], jobHeader: string): string => `
  <table class="people">
    <thead>
      <tr>
        <th class="seq">م</th>
        <th>الأســـم</th>
        <th>الرقم القومى</th>
        <th>العنـــوان</th>
        <th>${jobHeader}</th>
      </tr>
    </thead>
    <tbody>
      ${rows
        .map(
          (row) => `<tr>
        <td class="seq">${String(row.seq)}</td>
        <td class="name">${esc(row.fullNameAr)}</td>
        <td class="nid">${or(row.nationalId)}</td>
        <td>${or(row.address)}</td>
        <td>${or(row.jobTitleAr)}</td>
      </tr>`,
        )
        .join('\n      ')}
    </tbody>
  </table>`;

/**
 * One signature block: the role, the rank, and a line.
 *
 * `rank` is his — «عميد», «مقدم», «لــــواء أ ح د». The line is where the name goes, and it is a
 * line rather than a name for the reason in the header.
 */
const signature = (role: string, rank: string): string => `
    <div class="sig">
      <div class="role">${role}</div>
      <div class="rank">${rank}</div>
      <div class="line"></div>
    </div>`;

// ── The company's letterhead ────────────────────────────────────────────────────────────────────

const companyHead = (today: string): string => `
  <header class="head company">
    <img class="logo" src="${EGYCASH_LOGO}" alt="" />
    <div class="titles">
      <div class="t1"><u>شركة إيجى كاش للحلول النقدية</u></div>
      <div class="t2"><u>Egy Cash</u></div>
    </div>
    <div class="date"><u>التاريخ : ${today}</u></div>
  </header>
  <div class="to"><u>الســــادة / مأمــور قسم شرطـة العجـوزة</u></div>
  <div class="greet">تحيــــه طيبــــه وبعـــد ،،،</div>
  <p class="who">
    مـقدمــه لســــيادتكم نحن / شركة إيجى كاش للحلول النقدية شركه مساهمة مصرية وحيث أن إحدى
    المساهمين وزارة الداخليــه ( الأمن الوطنى ) وفى إطار التعاون المثمر البناء بين الشركه ووزارتكم
    الموقــرة .
  </p>`;

/** His request paragraph. The last word is «بيــانهم» on the batch sheet and «بيانـــه» on the one-man letter. */
const companyAsk = (them: 'وبيــانهم' | 'وبيانـــه'): string => `
  <p class="ask">
    يرجــى من ســيادتكم التكرم بالموافقة على الترخيص للأفراد بمزاولة المهنة لنقل الأموال والحراسة
    وتغذية ماكينات الصراف الآلى وحيث أن الحارس يعمل بالشركة ويقوم بمزاولة النشاط التابع للشركة
    ${them} <u>كالآتــى:</u>
  </p>`;

// ── The station's letterhead ────────────────────────────────────────────────────────────────────

/** `directorate` carries his spelling, which differs between documents 3 and 4. */
const stationHead = (directorate: string, station: string): string => `
  <header class="head station">
    <div class="t1">${directorate}</div>
    <div class="t1">${station}</div>
    <div class="t1">رخص الســـــــــــلاح</div>
  </header>`;

const stationSignatures = (
  clerkRole: string,
  detectivesRole: string,
  chiefRole: string,
): string => `
  <div class="signatures three">
    ${signature(clerkRole, 'أ.ش /')}
    ${signature(detectivesRole, 'مقدم /')}
    ${signature(chiefRole, 'عميد /')}
  </div>`;

export interface LicenceLetterPaper {
  kind: SecurityLicenceLetterKind;
  /** What the generated Files record is called, and what the download is named. */
  fileLabel: string;
  body: (rows: readonly SecurityLicenceLetterRowDto[], today: string) => string;
}

// ── 1 · The company's request, many people on one sheet ─────────────────────────────────────────

const COMPANY_REQUEST: LicenceLetterPaper = {
  kind: 'companyRequest',
  fileLabel: 'طلب ترخيص مزاولة المهنة',
  body: (rows, today) => `
  ${companyHead(today)}
  ${companyAsk('وبيــانهم')}
  ${rowsTable(rows, 'الوظيفــه')}`,
};

// ── 2 · The same letter for one man, signed ─────────────────────────────────────────────────────

const COMPANY_REQUEST_SIGNED: LicenceLetterPaper = {
  kind: 'companyRequestSigned',
  fileLabel: 'طلب ترخيص مزاولة المهنة - موقع',
  body: (rows, today) => `
  ${companyHead(today)}
  ${companyAsk('وبيانـــه')}
  ${rowsTable(rows, 'الوظيفــه')}
  <div class="signatures two">
    ${signature('التوقيع:', 'عميـد /')}
    ${signature('المديـــر التنفيذى', 'لــــواء أ ح د /')}
  </div>`,
};

// ── 3 · The station refers it to the National Security sector ───────────────────────────────────

const STATION_REFERRAL: LicenceLetterPaper = {
  kind: 'stationReferral',
  fileLabel: 'إحالة قسم الشرطة لقطاع الأمن الوطنى',
  body: (rows) => `
  ${stationHead('مديرية أمن الجيـــــــــــــزة', 'قسم شرطه العجـــــــــــوزة')}
  <div class="to">السيد اللواء/ مدير الادارة العامة لقطاع الامن الوطني بالجيزة</div>
  <div class="greet">تحيه طيبه وبعد،،،،،،</div>
  <p class="who">
    ـ تقدمت للقسم شركة ايجي كاش للحلول النقدية ونقل الاموال الكائن مقرها 90د شارع احمد عرابي
    بالعجوزة بطلب تلتمس فيه الموافقة على الترخيص للحراس العاملين بالشركه بمزاوله مهنه الحراسة و
    نقل الأموال و تغذيه ماكينات الصراف الألى و بيان الحراس كالأتى:
  </p>
  ${rowsTable(rows, 'المهنة')}
  <p class="please"><u>برجاء التفضل بالاطلاع علي الاوراق والافادة بالرأي</u></p>
  <p class="regards"><u>وتفضلوا بقبول فائق الاحترام ,,</u></p>
  ${stationSignatures('كاتب الرخص', 'رئيس وحـــــدة المباحث', 'مأمور قسم شرطه العجوزة')}
  <div class="station-date">بتاريخ&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;${String(new Date().getUTCFullYear())}</div>`,
};

// ── 4 · The station asks the criminal registry ──────────────────────────────────────────────────

const CRIMINAL_RECORD_CHECK: LicenceLetterPaper = {
  kind: 'criminalRecordCheck',
  fileLabel: 'كشف جنائى',
  body: (rows) => `
  ${stationHead('مدرية أمن الجيـــــــــــــــــزة', 'قسم شرطة العجـــــــــوزة')}
  <div class="to">
    السيد اللواء مدير الاداره العامة لمباحث الجيزة/وحدة الحاسب الالي- التسجيل الجنائي – ادارة تنفيذ
    الاحكام ( قطاع أمن الجيزة)
  </div>
  <div class="greet">تحيه طيبه وبعد ‘‘‘‘‘‘</div>
  <p class="who">
    يهدي القسم تحياته لسيادتكم برجاء الكشف بالاداره جنائيا علي الموطن المذكور والافاده عما اذا كان
    هناك معلومات مسجله له من عدمه .
  </p>
  ${rowsTable(rows, 'المهنة')}
  <p class="regards">وتفضلوا بقبول فائق الاحترام ‘‘‘‘‘‘‘‘</p>
  ${stationSignatures('كاتب الرخص', 'رئيس مباحث قسم العجوزة', 'مأمور قسم العجوزة')}`,
};

export const LICENCE_LETTER_PAPERS: Record<SecurityLicenceLetterKind, LicenceLetterPaper> = {
  companyRequest: COMPANY_REQUEST,
  companyRequestSigned: COMPANY_REQUEST_SIGNED,
  stationReferral: STATION_REFERRAL,
  criminalRecordCheck: CRIMINAL_RECORD_CHECK,
};

/**
 * The print sheet: A4, right to left, and a table that breaks across pages with its header
 * repeated — the tenth guard on a batch sheet starts a second page that still has column names.
 */
const STYLE = `
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Traditional Arabic', 'Simplified Arabic', 'Times New Roman', serif;
    font-size: 15pt; line-height: 1.9; color: #000; margin: 0;
  }
  .head { text-align: center; margin-bottom: 10mm; }
  .head .logo { height: 22mm; display: block; margin: 0 auto 2mm; }
  .head.company { position: relative; }
  .head .t1 { font-weight: 700; font-size: 17pt; }
  .head .t2 { font-weight: 700; }
  .head .date { font-weight: 700; text-align: left; margin-top: 4mm; }
  .to { font-weight: 700; margin-bottom: 4mm; }
  .greet { font-weight: 700; margin-bottom: 4mm; }
  p { margin: 0 0 5mm; text-align: justify; font-weight: 700; }
  table.people { width: 100%; border-collapse: collapse; margin: 6mm 0; }
  table.people th, table.people td {
    border: 1px solid #000; padding: 2.4mm 2mm; text-align: center; font-size: 13pt;
  }
  table.people th { font-weight: 700; }
  table.people thead { display: table-header-group; }
  table.people tr { page-break-inside: avoid; }
  table.people td.name { text-align: right; }
  table.people td.nid { font-family: 'Courier New', monospace; letter-spacing: 0.4mm; }
  table.people .seq { width: 10mm; }
  .blank { letter-spacing: 1mm; }
  .signatures { display: flex; justify-content: space-around; margin-top: 12mm; gap: 8mm; }
  .signatures .sig { text-align: center; min-width: 45mm; }
  .sig .role { font-weight: 700; }
  .sig .rank { font-weight: 700; margin-top: 2mm; }
  .sig .line { border-bottom: 1px solid #000; margin-top: 10mm; }
  .station-date { margin-top: 10mm; }
  .please, .regards { text-align: center; }
`;

/** One letter as a whole printable page. */
export const renderLicenceLetterHtml = (
  kind: SecurityLicenceLetterKind,
  rows: readonly SecurityLicenceLetterRowDto[],
  now: Date,
): string => {
  const paper = LICENCE_LETTER_PAPERS[kind];
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${esc(paper.fileLabel)}</title>
<style>${STYLE}</style>
</head>
<body>
${paper.body(rows, letterDate(now))}
</body>
</html>`;
};
