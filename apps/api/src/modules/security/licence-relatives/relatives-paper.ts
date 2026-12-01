// The owner's relatives form, as his Word file prints it (SEC-2b, security-module-design §4.1).
//
// The words here are HIS — the title, the thirteen block headings, the column names, the
// declaration and the closing note. They are a record of his document, like a quotation in a
// comment, which is why this file is listed in `VERBATIM_PAPERS`
// (scripts/check-formal-arabic.mjs) alongside `letter-papers.ts` and `hiring-papers.ts`. His
// spelling is not ours to correct, and there is a lot of it to leave alone: «رباعيآ» for
// «رباعياً», «عملة» for «عمله», «المقربما فيه» for «المقر بما فيه», and «مزاولة المهنه» in the
// title. Each is kept.
//
// HIS WORDS, NOT HIS KERNING. The Word file stretches labels with tatweel to fill their cells —
// «الاســــم رباعــــيآ», «محل الاقــــــــامة», «الرقم الـــقومـــــي». That is typesetting, not
// text: the letters it pads are the same letters, and in HTML the padding only breaks the shaping.
// So the tatweel is dropped and every other character is kept, including the typos. The line the
// company would be judged on is a changed WORD, and there is none.
//
// EACH BLOCK KEEPS ITS OWN COLUMN NAMES, which differ across the form: the father's occupation is
// «عملة», the mother's «عملها», the children's «العمل», a brother's «العمل الحالي», a sister's
// husband's «العمل الحالي للزوج». They are not five ways of saying one thing to be unified — they
// are what each row of his paper says, and the clerk carrying this to a police station is carrying
// his paper.
//
// WHAT IS FILLED AND WHAT IS LEFT BLANK:
//
//   · the APPLICANT's seven cells come from HR through the directory seams — his name, both
//     addresses, his national ID, his date and place of birth, his marital status, his job. Not
//     one of them is collected twice (§4.1, and decision D2's reasoning applied here);
//   · a cell nothing is on file for prints as a DOTTED LINE, as his blank form does;
//   · a relative recorded as DECEASED is marked «متوفى» beside the name, which is what his note
//     «وكذا كتابة المتوفيين إن وجد» asks the form to be able to say;
//   · the DECLARATION prints the applicant's name in the blank, because the paper is his
//     declaration about his own family — and the signature line below it stays empty, because a
//     signature is a thing a person does, not a thing a system prints.
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import {
  type SecurityLicenceRelativesForm,
  type SecurityRelativeCouple,
  type SecurityRelativeWithBirth,
  type SecurityRelativeWithId,
  type SecurityRelativesApplicantDto,
} from '@ecms/contracts';

/** The only escaping this file needs: every value in a row comes from the database. */
const esc = (value: string): string =>
  value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');

/** A fact, or the dotted line his blank form leaves to write on. */
const or = (value: string | null): string =>
  value === null || value.trim() === '' ? '<span class="blank">………………</span>' : esc(value);

/** «متوفى» beside a name — what his note asks the form to be able to say. */
const named = (row: { name: string; deceased: boolean }): string =>
  `${esc(row.name)}${row.deceased ? ' <span class="late">(متوفى)</span>' : ''}`;

/** A block with one person in it: the parents, the grandfathers, the wife. */
const singleBlock = (
  heading: string,
  jobHeader: string,
  row: SecurityRelativeWithBirth | null,
): string => `
  <table class="block">
    <thead>
      <tr><th>${heading}</th><th>تاريخ وجهة الميلاد</th><th>${jobHeader}</th><th>محل الاقامة</th></tr>
    </thead>
    <tbody>
      <tr>
        <td class="name">${row === null ? or(null) : named(row)}</td>
        <td>${or(row?.birth ?? null)}</td>
        <td>${or(row?.job ?? null)}</td>
        <td>${or(row?.residence ?? null)}</td>
      </tr>
    </tbody>
  </table>`;

/** «اسماء الابناء رباعيآ» — the one repeating block the form gives a birth cell. */
const birthBlock = (
  heading: string,
  jobHeader: string,
  rows: readonly SecurityRelativeWithBirth[],
): string => `
  <table class="block">
    <thead>
      <tr><th>${heading}</th><th>تاريخ وجهة الميلاد</th><th>${jobHeader}</th><th>محل الاقامة</th></tr>
    </thead>
    <tbody>
      ${(rows.length === 0 ? [null] : rows)
        .map(
          (row) => `<tr>
        <td class="name">${row === null ? or(null) : named(row)}</td>
        <td>${or(row?.birth ?? null)}</td>
        <td>${or(row?.job ?? null)}</td>
        <td>${or(row?.residence ?? null)}</td>
      </tr>`,
        )
        .join('\n      ')}
    </tbody>
  </table>`;

/** The blocks his form gives a national-ID cell: brothers, paternal uncles, maternal uncles. */
const idBlock = (heading: string, rows: readonly SecurityRelativeWithId[]): string => `
  <table class="block">
    <thead>
      <tr><th>${heading}</th><th>الرقم القومي</th><th>العمل الحالي</th><th>محل الاقامة</th></tr>
    </thead>
    <tbody>
      ${(rows.length === 0 ? [null] : rows)
        .map(
          (row) => `<tr>
        <td class="name">${row === null ? or(null) : named(row)}</td>
        <td class="nid">${or(row?.nationalId ?? null)}</td>
        <td>${or(row?.job ?? null)}</td>
        <td>${or(row?.residence ?? null)}</td>
      </tr>`,
        )
        .join('\n      ')}
    </tbody>
  </table>`;

/**
 * Sisters and both kinds of aunt — the shape that names two people.
 *
 * His paper puts «الرقم القومي /» on a line of its own beneath each of the two name columns rather
 * than giving them columns, which is how one row holds four facts about two people in four
 * columns. Reproduced that way: a second line inside the same cells.
 */
const coupleBlock = (
  heading: string,
  husbandHeading: string,
  rows: readonly SecurityRelativeCouple[],
): string => `
  <table class="block couple">
    <thead>
      <tr>
        <th>${heading}</th>
        <th>${husbandHeading}</th>
        <th>العمل الحالي للزوج</th>
        <th>محل الاقامة</th>
      </tr>
    </thead>
    <tbody>
      ${(rows.length === 0 ? [null] : rows)
        .map(
          (row) => `<tr>
        <td class="name">
          ${row === null ? or(null) : named(row)}
          <div class="nid-line">الرقم القومي / <span class="nid">${or(row?.nationalId ?? null)}</span></div>
        </td>
        <td class="name">
          ${or(row?.husbandName ?? null)}
          <div class="nid-line">الرقم القومي / <span class="nid">${or(row?.husbandNationalId ?? null)}</span></div>
        </td>
        <td>${or(row?.husbandJob ?? null)}</td>
        <td>${or(row?.residence ?? null)}</td>
      </tr>`,
        )
        .join('\n      ')}
    </tbody>
  </table>`;

/** The applicant's own seven cells, in his order — read from HR, printed here. */
const applicantBlock = (applicant: SecurityRelativesApplicantDto): string => {
  const cells: readonly (readonly [string, string | null])[] = [
    ['الاسم رباعيآ', applicant.fullNameAr],
    ['تاريخ وجهة الميلاد', applicant.birth],
    ['العمل الحالي', applicant.job],
    ['محل الاقامة', applicant.residence],
    ['محل الاقامة الحالي', applicant.currentResidence],
    ['الحالة الاجتماعية', applicant.maritalStatus],
    ['الرقم القومي', applicant.nationalId],
  ];
  return `
  <table class="block applicant">
    <tbody>
      ${cells
        .map(
          ([label, value]) =>
            `<tr><th class="label">${label}</th><td class="${
              label === 'الرقم القومي' ? 'nid' : ''
            }">${or(value)}</td></tr>`,
        )
        .join('\n      ')}
    </tbody>
  </table>`;
};

/** The print sheet: A4, right to left, every block's header repeated if it breaks a page. */
const STYLE = `
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Traditional Arabic', 'Simplified Arabic', 'Times New Roman', serif;
    font-size: 13pt; line-height: 1.7; color: #000; margin: 0;
  }
  .head { text-align: center; margin-bottom: 6mm; }
  .head .logo { height: 20mm; display: block; margin: 0 auto 2mm; }
  .head .title { font-weight: 700; font-size: 15pt; text-decoration: underline; }
  table.block { width: 100%; border-collapse: collapse; margin: 0 0 4mm; }
  table.block th, table.block td {
    border: 1px solid #000; padding: 2mm 1.6mm; text-align: center; font-size: 12pt;
  }
  table.block th { font-weight: 700; font-style: italic; }
  table.block thead { display: table-header-group; }
  table.block tr { page-break-inside: avoid; }
  table.block td.name { text-align: right; }
  table.applicant th.label { width: 42mm; text-align: right; font-style: italic; }
  .nid { font-family: 'Courier New', monospace; letter-spacing: 0.3mm; }
  .nid-line { font-size: 10pt; font-weight: 700; margin-top: 1mm; }
  .late { font-size: 10pt; }
  .blank { letter-spacing: 0.8mm; }
  .declaration { margin-top: 8mm; page-break-inside: avoid; }
  .declaration .title { font-weight: 700; text-decoration: underline; text-align: center; }
  .declaration p { margin: 4mm 0; font-weight: 700; text-align: justify; }
  .declaration .sign { font-weight: 700; text-align: center; margin-top: 6mm; }
  .declaration .sign .line { border-bottom: 1px solid #000; margin: 8mm 20mm 0; }
  .note { margin-top: 6mm; font-weight: 700; }
`;

/** His title, used for the window title and the stored file's label. */
export const RELATIVES_PAPER_LABEL = 'نموذج اقارب طالب الترخيص بمزاولة المهنه';

/**
 * His two sentences, each as ONE string.
 *
 * Not inlined in the template: a formatter wrapping a long line puts a newline and six spaces
 * inside the sentence, and while HTML collapses that on screen, the text is then no longer his
 * — it is his words with whitespace in them, which is exactly what this file exists not to do.
 */
const DECLARATION =
  '" أقر انا/ {name} بأن هذة البيانات صحيحة ومطابقة للواقع وتحت مسئوليتي وأنني ساقوم بالاخطار عن كل ما يطرأ في حالتي الوظيفية والاجتماعية والاسرية.';

const NOTE =
  '"يراعي عدم اغفال اي من الاقارب وكتابة جميع الاسماء رباعيآ وتاريخ الميلاد للاقارب وكذا كتابة المتوفيين إن وجد,"';

/**
 * The thirteen blocks, in HIS order.
 *
 * Note that the aunts sit between the sisters and the uncles rather than beside the other
 * national-ID blocks. That is his ordering, and the form a station clerk reads every week is not
 * the place to improve on it.
 */
const blocks = (form: SecurityLicenceRelativesForm): string =>
  [
    singleBlock('اسم الوالد رباعيآ', 'عملة', form.father),
    singleBlock('اسم الوالدة رباعيآ', 'عملها', form.mother),
    singleBlock('اسم جد الطالب رباعيآ', 'عملة', form.paternalGrandfather),
    singleBlock('اسم الجد للوالدة رباعيآ', 'عملة', form.maternalGrandfather),
    singleBlock('اسم الزوجة رباعيآ', 'عملها', form.wife),
    birthBlock('اسماء الابناء رباعيآ', 'العمل', form.children),
    idBlock('اسماء الاخوة الذكور', form.brothers),
    coupleBlock('اسماء الاخوات الاناث', 'اسم زوج الاخت', form.sisters),
    coupleBlock('اسماء الخالات', 'اسم زوج الخالة', form.maternalAunts),
    coupleBlock('اسماء العمات رباعيا', 'اسم زوج العمات', form.paternalAunts),
    idBlock('اسماء الاعمام رباعيا', form.paternalUncles),
    idBlock('اسماء الاخوال رباعيا', form.maternalUncles),
  ].join('\n');

/** The whole form as a printable page. */
export const renderRelativesPaperHtml = (
  applicant: SecurityRelativesApplicantDto,
  form: SecurityLicenceRelativesForm,
): string => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${esc(RELATIVES_PAPER_LABEL)}</title>
<style>${STYLE}</style>
</head>
<body>
  <div class="head">
    <img class="logo" src="${EGYCASH_LOGO}" alt="" />
    <div class="title">(${esc(RELATIVES_PAPER_LABEL)})</div>
  </div>
${applicantBlock(applicant)}
${blocks(form)}
  <div class="declaration">
    <div class="title">(إقـــرار )</div>
    <p>${DECLARATION.replace('{name}', or(applicant.fullNameAr))}</p>
    <div class="sign">
      ( المقربما فيه)
      <div class="line"></div>
    </div>
  </div>
  <div class="note">ملحوظة:<br />${NOTE}</div>
</body>
</html>`;
