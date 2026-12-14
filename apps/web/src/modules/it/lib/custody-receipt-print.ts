// إقرار استلام — the IT department's custody acknowledgment, printed from the system (FR-18).
//
// «ومعلش هنغير التصميم بتاع الطباعة فى الـ IT فقط لدا»: the owner replaced the item-table receipt
// with the department's own form, and this is that form. The letterhead (the
// logo, and «قطاع تكنولوجيا المعلومات» on its banner) over a rule; «إقرار استلام»; the statement —
// «أقر أنا / … بوظيفة … بشركة إيجي كاش للحلول النقدية، كود …، بطاقة رقم قومي … بأنني قد
// استلمت [النوع] … برقم مسلسل … ومواصفاته كالتالي:», the form's «جهاز» now the kind of what is
// received («شاشة»، «ماوس»، «لاب توب» …); the specifications table (Component / Details,
// grouped System · Storage · Graphics · Network); «ومشتملاته كالتالي:» and its numbered list; the
// undertaking; «وهذا إقرار مني بذلك»; «المقر بما فيه» with the name, signature and date on the
// left; and the footer «EGYCASH | IT Dept. |» with the paper's own number and the red block. It is
// signed by hand and filed, so its wording is the form's, not ours.
//
// The form was written for «جهاز», so the words that point back at the item are masculine:
// «ومواصفاته», «ومشتملاته», and the undertaking's «لاستخدامه … عليه … برده». Now that the item is
// named by its kind, a page may hand over a «شاشة» or a «طابعة». Asked whether the paper should
// then say «ومواصفاتها … لاستخدامها … عليها … بردها», the owner answered «شوف أنت الأنسب وأعمله».
// So each page agrees with its own item's kind (`kindGender`). A masculine page reads exactly as
// the form does, and nothing else changes: «على ماله الخاص» is the careful person's own property,
// not the item, so it keeps its «ـه».
//
// The form's red marks what is filled in for each paper, and it stays red here — filled with what
// the system knows: the employee's name and job; «كود …» with their employee code («عايز بردو
// أضيف كود الموظف هنا»); «بطاقة رقم قومي …» with their national ID («مفروض تملأها تلقائي من
// النظام»); the device by its make and model («خليه يظهر الـ Manufacturer / Model») and its
// serial. The form's «صادرة من قسم … – … بتاريخ …» is left out altogether («شيل الجزء دا من
// الإيصال»): the paper's date is in the signature block. What the system does not hold
// stays a dotted line for the pen — and so does the national ID for a reader not allowed to see it
// (`itAsset.viewNationalId`). A row of the table nothing was typed against is left off, and so is
// the whole table, or the accessories, when there is nothing to list.
//
// Under the signature the name is the first three PARTS («مش لازم رباعي ممكن ثلاثي فقط تحت عند
// الإمضاء»), on one line; the statement above it keeps the full name.
//
// SEVERAL DEVICES ARE ONE SHEET (2026-11-24): «عند تسليم أكثر من أصل يتم عمل إيصال لكل أصل على
// حدي أنا عايز يتطبعوا فى ورقه واحده». A hand-over was always one receipt under one number, but it
// printed a page per device, each with its own statement and signature, and a page per device
// reads as a receipt per device. Now a paper of one device is the form above, word for word, and a
// paper of several is ONE statement — «بأنني قد استلمت الأجهزة الآتية وعددها (3) وبياناتها
// كالتالي:» — a table with a row per device (its kind, make and model, serial, its specifications in
// short, its accessories), ONE undertaking and ONE signature. The owner approved it from a sample.
// The devices are «هي», as Arabic calls a plural of things, so the undertaking is the form's own
// feminine; a department's paper says «لتكون في عهدة إدارة …». A list too long for the sheet runs
// on to further pages, each headed by the table's header row and the paper's number; the closing
// goes over whole, and takes the list's last row with it wherever the page leaves room for both.
//
// Standalone HTML on purpose — the `fleet-report-print.ts` / `gold-print.ts` idiom: what prints is
// what this file says and nothing the app's stylesheet contributes. No web font either: the page
// must print the moment it opens, in an office whose machines already have the form's faces.
//
// NO SCRIPT INSIDE THE PAGE. The tab is opened from the app, so it inherits the app's
// Content-Security-Policy (`script-src 'self'`, `script-src-attr 'none'`): an inline `<script>` or
// an `onclick` written into it never runs. Everything the page does — print on open, the toolbar's
// `data-print` and `data-close` buttons — is attached by the app's own script, which the policy
// allows (`shared/lib/print-window.ts`, every printed document's one door).
import {
  IT_ASSET_SPEC_TABLE,
  IT_CUSTODY_RECEIPT_FORM,
  formatCustodyReceiptNumber,
  leadingNameParts,
  type ItAssetSpecKey,
  type ItCustodyReceiptDocumentDto,
  type ItCustodyReceiptLineDto,
} from '@ecms/contracts';
import { EGYCASH_LOGO } from '../../gold/lib/egycash-logo';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { bareDepartmentName } from './custody-holder';
import { withLatinFigures } from '../../../shared/lib/format';

/** The words the tab around the paper shows, in the reader's language — the paper is Arabic. */
export interface ReceiptWindowLabels {
  /** Shown while the receipt is fetched. */
  waiting: string;
  /** The toolbar's print button. */
  print: string;
  /** The toolbar's close button. */
  close: string;
}

/** The form's colours, as its template draws them — every acknowledgment the department prints. */
export const RECEIPT_COLORS = {
  /** What is filled in for each paper. */
  fill: '#f00',
  /** The table's header row and first column. */
  shade: '#d9d9d9',
  /** The footer's block. */
  block: '#943634',
  /** The banner: two stripes, then the bar the department's name is written on. */
  stripe1: '#353687',
  stripe2: '#3f4099',
  bar: '#5e60ab',
} as const;

/** Text people typed, made safe for the page. */
export const esc = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/**
 * The paper's digits: Latin, never grouped — «2023», not «2,023». A paper is a file the browser
 * makes, and a file is Latin for everyone, whoever prints it and whatever digits they chose for
 * their screens (the owner's answer C of 8 December 2026).
 */
const paperDigits = new Intl.NumberFormat('en-US', { useGrouping: false });

/**
 * «التاريخ: 30 / 8 / 2023» — day, month, year, as the form writes it, in the reader's own clock:
 * a hand-over at 01:00 Cairo time is that day's paper, not the previous UTC day's.
 */
export const receiptDate = (iso: string): string => {
  const at = new Date(iso);
  return [at.getDate(), at.getMonth() + 1, at.getFullYear()]
    .map((part) => paperDigits.format(part))
    .join(' / ');
};

/**
 * A code or a national ID on the paper, exactly as it is stored — Latin digits, character by
 * character: an identifier is a string of digits, not a quantity, so nothing may be dropped,
 * grouped, rounded or reshaped (the owner's decisions 5 and C of 8 December 2026).
 */
export const formDigits = (value: string): string => value;

/** The name under the signature: the first three parts, compound parts kept whole. */
export const signatureName = (fullName: string | null): string =>
  leadingNameParts(fullName ?? '', 3);

/** The footer's number: the paper's own, or the form's bare prefix for a receipt never numbered. */
export const receiptNumberLabel = (formNumber: number | null): string =>
  formNumber === null ? IT_CUSTODY_RECEIPT_FORM.prefix : formatCustodyReceiptNumber(formNumber);

/**
 * The undertaking, as the form words it. The employee signs THIS, so it is never paraphrased. It
 * is masculine because the form was written for «جهاز»; a page for a feminine item signs
 * `RECEIPT_UNDERTAKING_FEMININE`.
 */
export const RECEIPT_UNDERTAKING =
  'وذلك لاستخدامه في إنهاء أعمال الشركة وأتعهد بالحفاظ عليه حفاظ الشخص الحريص على ماله الخاص وأتعهد برده إلى الشركة متى طلب مني ذلك.';

/**
 * The same undertaking for a feminine item («شاشة», «طابعة», «كاميرا» …). Only the three pronouns
 * that stand for the item change: «لاستخدامها … عليها … بردها». «على ماله الخاص» stays as it is,
 * because it is the careful person's own property, not the item.
 */
export const RECEIPT_UNDERTAKING_FEMININE =
  'وذلك لاستخدامها في إنهاء أعمال الشركة وأتعهد بالحفاظ عليها حفاظ الشخص الحريص على ماله الخاص وأتعهد بردها إلى الشركة متى طلب مني ذلك.';

/** The grammatical gender of what a page hands over. The words that point back at it agree. */
export type ItemGender = 'masculine' | 'feminine';

/**
 * The form's words that point back at the item, for each gender: the lead of its specifications
 * table, the lead of its accessories, and the undertaking. The masculine is the form word for
 * word; the feminine changes those pronouns and nothing else.
 */
export const RECEIPT_AGREEMENT: Readonly<
  Record<ItemGender, { specs: string; accessories: string; undertaking: string }>
> = {
  masculine: {
    specs: 'ومواصفاته كالتالي:',
    accessories: 'ومشتملاته كالتالي:',
    undertaking: RECEIPT_UNDERTAKING,
  },
  feminine: {
    specs: 'ومواصفاتها كالتالي:',
    accessories: 'ومشتملاتها كالتالي:',
    undertaking: RECEIPT_UNDERTAKING_FEMININE,
  },
};

/**
 * A filled-in part of the form: in its red, or a dotted line where the system has nothing.
 * `whole` keeps a value on one line — a serial, a national ID, a date or «لاب توب» is read as one
 * thing; a name or a job title wraps between its words like the rest of the sentence, so a long
 * one never drags a gap across the line before it.
 */
export const fill = (value: string | null | undefined, blank = 24, whole = false): string => {
  const text = value?.trim() ?? '';
  return `<span class="fill${whole ? ' whole' : ''}">${text === '' ? '.'.repeat(blank) : `<bdi>${esc(text)}</bdi>`}</span>`;
};

/** «Lenovo / ThinkCentre neo 50a 24 gen 5» — the make and model; empty when neither is known. */
export const makeAndModel = (
  line: Pick<ItCustodyReceiptLineDto, 'manufacturer' | 'model'>,
): string =>
  [line.manufacturer, line.model]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part !== '')
    .join(' / ');

/**
 * A device's make and model is kept in one piece up to this length — «Lenovo / ThinkCentre neo 50a
 * 24 gen 5» is one name, and split across two lines it reads as two. Only a name too long for a
 * line wraps.
 */
const WHOLE_DEVICE_NAME = 60;

/** The form's own word for the item — a computer, and anything the receipt has no kind for. */
export const DEFAULT_DEVICE_KIND = 'جهاز';

/** A category name folded for comparing: case, spacing, the hamza forms and taa marbuta. */
const foldKind = (name: string): string =>
  name
    .trim()
    .toLocaleLowerCase('ar')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ة/gu, 'ه')
    .replace(/\s+/gu, ' ');

/**
 * Is this category a computer — a desktop or an all-in-one? Those the form calls «جهاز»: «ولو جهاز
 * يبقي جهاز», and «كمبيوتر All» is the very name the owner had the statement stop printing
 * («يظهر … جهاز كمبيوتر All لأ خليه يظهر الـ Manufacturer / Model بداله»). The names are the ones
 * the inventory import files computers under (`go-live/inventory-import.ts`), and any category
 * whose first word is «كمبيوتر». A laptop keeps its own name.
 */
const COMPUTER_KINDS = new Set(
  ['desktop', 'desktop computer', 'all in one', 'computer', 'pc'].map(foldKind),
);
export const isComputerKind = (category: string): boolean => {
  const folded = foldKind(category);
  return COMPUTER_KINDS.has(folded) || /^كمبيوتر(\s|$)/u.test(folded);
};

/**
 * What the sentence calls the item — «عايز كلمة جهاز تبقى متغيرة بتاء على نوع ما يتم تسليمه فلو
 * شاشة يبقى شاشة ولو ماوس أو كيبورد يتكتبوا ولو جهاز يبقي جهاز وهكذا حسب (الفئة)»: its category
 * as the IT team names it («شاشة», «ماوس», «كيبورد», «لاب توب», «طابعة» …), «جهاز» for a computer,
 * and «جهاز» for a receipt with no kind on file (one written before the kind was kept).
 */
export const deviceKind = (line: Pick<ItCustodyReceiptLineDto, 'deviceType'>): string => {
  const category = line.deviceType?.trim() ?? '';
  return category === '' || isComputerKind(category) ? DEFAULT_DEVICE_KIND : category;
};

/**
 * Feminine nouns with no ending to show it: a «كاميرا» is «هي». Compared folded, the way category
 * names are compared, so the hamza can be written either way.
 */
const FEMININE_KINDS = new Set(['كاميرا'].map(foldKind));

/**
 * The first word of a kind, which is the noun the rest of it describes: «طابعة» in «طابعة ليزر»,
 * «شاشة» in «شاشة/Monitor». Diacritics and the stretching stroke (ـ) are dropped, because they
 * change how a word looks, not which word it is.
 */
const firstWord = (kind: string): string =>
  (/[\p{L}\p{M}]+/u.exec(kind)?.[0] ?? '').replace(/[\p{M}\u0640]/gu, '');

/**
 * Is the item «هو» or «هي»? Its kind decides, page by page: the word the statement names it by
 * (`deviceKind`), and the first word of that. It is feminine when that word ends in a taa marbuta
 * («شاشة», «طابعة ليزر», «سماعة»), when it is a plural in «ات» («سماعات», «شاشات», since Arabic
 * calls a plural of things «هي»; the stem must have two letters at least, because «كات» and
 * «سات» are not plurals), or when it is one of the few feminine nouns with no ending to show it
 * («كاميرا»). Anything else is masculine: «جهاز», «لاب توب», «ماوس», «كيبورد», «هاتف IP»,
 * «راوتر», «كارت شاشة» (a card, not a screen), and a kind written in Latin letters. Masculine is
 * what the form has always printed.
 *
 * Only a written «ة» counts. A word that ends in a plain «ه» could as well be masculine («موجه» is
 * a router), so «شاشه» typed that way keeps the form's masculine, as it always has.
 */
export const kindGender = (kind: string): ItemGender => {
  const word = firstWord(kind);
  return word.endsWith('ة') || /^\p{L}{2,}ات$/u.test(word) || FEMININE_KINDS.has(foldKind(word))
    ? 'feminine'
    : 'masculine';
};

/** The name without a word for its kind in front — whole words only: «شاشةDell» keeps its own. */
const withoutKind = (named: string, kind: string): string => {
  const kindWords = foldKind(kind)
    .split(' ')
    .filter((word) => word !== '');
  const words = named.trim().split(/\s+/u);
  if (kindWords.length === 0 || words.length < kindWords.length) return named;
  const leads = kindWords.every((word, i) => foldKind(words[i] ?? '') === word);
  return leads ? words.slice(kindWords.length).join(' ') : named;
};

/**
 * «شاشة Dell / P2419H», «ماوس Logitech / M185», «جهاز Lenovo / ThinkCentre neo 50a 24 gen 5» — the
 * item by its kind, in the form's ink and kept on one line («لاب توب» is one word to a reader), then
 * filled in red: its make and model («خليه يظهر الـ Manufacturer / Model بداله»), or the asset's
 * own name when neither is on file — without the category's name a second time when the name
 * starts with it («كمبيوتر مكتبي HP» is «جهاز HP»), nor «جهاز» twice.
 */
const device = (line: ItCustodyReceiptLineDto): string => {
  const rest = deviceName(line);
  return `<span class="kind">${esc(deviceKind(line))}</span> ${fill(rest, 24, rest.length <= WHOLE_DEVICE_NAME)}`;
};

/**
 * What follows the item's kind: its make and model, or its own name when neither is on file — the
 * kind's word taken off its front, as `device` writes it.
 */
const deviceName = (line: ItCustodyReceiptLineDto): string =>
  withoutKind(
    withoutKind(makeAndModel(line) || line.name.trim(), line.deviceType?.trim() ?? ''),
    deviceKind(line),
  );

/** One row of the specifications table. */
export interface SpecRow {
  label: string;
  value: string;
}

/**
 * The table the form prints for a device: its groups in the form's order, each with only the rows
 * that have something to say. «Manufacturer / Model» is the asset's make and model; a device with
 * two network adapters prints two rows. Empty when there is nothing to print at all.
 */
export const specGroups = (
  line: ItCustodyReceiptLineDto,
): { group: string | null; rows: SpecRow[] }[] =>
  IT_ASSET_SPEC_TABLE.map(({ group, rows }) => ({
    group,
    rows: rows.flatMap(({ key, label }): SpecRow[] => {
      if (key === 'manufacturerModel') {
        const value = makeAndModel(line);
        return value === '' ? [] : [{ label, value }];
      }
      if (key === 'networkAdapters') {
        return (line.specs?.networkAdapters ?? []).map((value) => ({ label, value }));
      }
      const value = line.specs?.[key] ?? null;
      return value === null ? [] : [{ label, value }];
    }),
  })).filter((group) => group.rows.length > 0);

const specTable = (groups: ReturnType<typeof specGroups>): string => {
  const body = groups
    .map(
      ({ group, rows }) =>
        (group === null
          ? ''
          : `<tr class="group"><td class="g">${esc(group)}</td><td></td><td></td></tr>`) +
        rows
          .map(
            (row) =>
              `<tr><td class="g"></td><td>${esc(row.label)}</td><td>${esc(row.value)}</td></tr>`,
          )
          .join(''),
    )
    .join('');
  return `<table class="specs" dir="ltr">
    <colgroup><col class="g" /><col class="c" /><col /></colgroup>
    <thead><tr><th class="g"></th><th>Component</th><th>Details</th></tr></thead>
    <tbody>${body}</tbody>
  </table>`;
};

/** «١. شاحن لاب توب.» — numbered in the form's digits, each item closed with a full stop. */
const accessoryList = (items: readonly string[]): string =>
  items
    .map((item, index) => {
      const text = item.trim();
      const closed = /[.،؛:!؟]$/u.test(text) ? text : `${text}.`;
      return `<div>${paperDigits.format(index + 1)}. ${esc(closed)}</div>`;
    })
    .join('');

/** The banner on the right of the letterhead, drawn as the template draws it. */
const BANNER = `<svg viewBox="0 0 800 67" preserveAspectRatio="none" aria-hidden="true">
  <polygon points="0,0 80,0 195,67 115,67" fill="${RECEIPT_COLORS.stripe1}" />
  <polygon points="115,0 195,0 309,67 229,67" fill="${RECEIPT_COLORS.stripe2}" />
  <polygon points="231,0 800,0 800,67 346,67" fill="${RECEIPT_COLORS.bar}" />
</svg>`;

// ── What every acknowledgment shares ────────────────────────────────────────
//
// The department has ONE form, and a line handed over is signed on it as a device is
// (`mobile-line-receipt-print.ts`): the same letterhead and title, the same undertaking, the same
// signature block and the same numbered footer. Only what is received differs. So the parts below
// are the form's, written once — a second copy is how two papers of one department come to look
// different.

/**
 * The letterhead (the logo, the department's banner) and its rule — every paper the department
 * prints, under its own title. The consumables memo («مذكرة صرف مستهلكات», FR-20) was approved
 * «designed on the device acknowledgment's letterhead», so it stands under this one too.
 */
export const RECEIPT_LETTERHEAD = `<header class="letterhead">
    <img src="${EGYCASH_LOGO}" alt="EGYCASH" />
    <div class="banner">${BANNER}<span>قطاع تكنولوجيا المعلومات</span></div>
  </header>
  <hr class="rule" />`;

/** The letterhead, its rule, and «إقرار استلام». */
export const RECEIPT_HEAD = `${RECEIPT_LETTERHEAD}
  <h1>إقرار استلام</h1>`;

/**
 * The undertaking, «وهذا إقرار مني بذلك», and «المقر بما فيه» — what the employee signs. The
 * undertaking agrees with what the paper hands over, and is the form's own masculine unless the
 * paper says otherwise. On a department's paper (2026-11-19) the signer signs FOR the department:
 * `onBehalfOf` adds «عن إدارة: …» under his name. The undertaking is not paraphrased — the
 * responsible person does undertake it.
 */
export const receiptClosing = (
  employeeName: string | null,
  issuedAt: string,
  gender: ItemGender = 'masculine',
  onBehalfOf: string | null = null,
): string =>
  `<p class="undertaking">${RECEIPT_AGREEMENT[gender].undertaking}</p>
  <p class="oath">وهذا إقرار مني بذلك ،،،</p>
  <div class="signs">
    <div class="by">المقر بما فيه</div>
    <div>الاسم: ${esc(signatureName(employeeName))}</div>${
      onBehalfOf === null ? '' : `\n    <div>عن إدارة: ${esc(onBehalfOf)}</div>`
    }
    <div>التوقيع:</div>
    <div>التاريخ: ${receiptDate(issuedAt)}</div>
  </div>`;

/**
 * A DEPARTMENT CUSTODY paper's department and place, as the paper writes them — the department
 * without a leading «إدارة» (the paper writes «إدارة …» itself). Null on an employee's paper.
 */
export const paperCustodian = (
  paper: Partial<Pick<ItCustodyReceiptDocumentDto, 'custodian'>>,
): { department: string | null; location: string | null } | null => {
  const custodian = paper.custodian ?? null;
  if (custodian === null) return null;
  const department = custodian.departmentName?.ar.trim() ?? '';
  const location = custodian.locationName?.ar.trim() ?? '';
  return {
    department: department === '' ? null : bareDepartmentName(department),
    location: location === '' ? null : location,
  };
};

/** The footer: «EGYCASH | IT Dept. |» with the paper's number, and the red block beside it. */
export const receiptFooter = (number: string, block: string): string =>
  `<footer class="foot">
    <span class="mark"><b>EGYCASH</b> | IT Dept. | ${esc(number)}</span>
    <span class="block">${block}</span>
  </footer>`;

/**
 * One sheet of the form: the letterhead, what this paper says it hands over (`body` — the
 * statement and what follows it), the closing and the footer. `block` is what the footer's red
 * block says — nothing, on every acknowledgment the department prints since a paper of several
 * devices became one sheet (2026-11-24); it held the page count before. `gender` is the gender of
 * what the sheet hands over, and the undertaking agrees with it. It defaults to the form's own
 * masculine, which is right for «جهاز» and for the line paper's «خط».
 */
export const receiptSheet = ({
  paper,
  body,
  block,
  gender = 'masculine',
  onBehalfOf = null,
}: {
  paper: Pick<ItCustodyReceiptDocumentDto, 'formNumber' | 'employeeName' | 'issuedAt'>;
  body: string;
  block: string;
  gender?: ItemGender;
  /** A department's paper: the department the signer signs for. */
  onBehalfOf?: string | null;
}): string => `<section class="page">
  ${RECEIPT_HEAD}
  ${body}
  ${receiptClosing(paper.employeeName, paper.issuedAt, gender, onBehalfOf)}
  ${receiptFooter(receiptNumberLabel(paper.formNumber), block)}
</section>`;

/**
 * The statement up to what was received: «أقر أنا / … بوظيفة … بشركة إيجي كاش للحلول النقدية، كود …،
 * بطاقة رقم قومي …», and on a department custody paper (2026-11-19) «، بصفتي المسؤول عن إدارة …» —
 * the responsible person acknowledges FOR the department. One device's page and the sheet of
 * several say it in the same words, because it is the same signer saying it.
 */
const statementOpening = (paper: ItCustodyReceiptDocumentDto): string => {
  const custodian = paperCustodian(paper);
  const capacity =
    custodian === null ? '' : `، بصفتي المسؤول عن إدارة ${fill(custodian.department, 24)}`;
  return `أقر أنا / ${fill(paper.employeeName, 36)} بوظيفة ${fill(paper.jobTitle?.ar, 32)} بشركة إيجي كاش للحلول النقدية، كود ${fill(paper.employeeCode === null ? null : formDigits(paper.employeeCode), 12, true)}، بطاقة رقم قومي ${fill(paper.nationalId === null ? null : formDigits(paper.nationalId), 26, true)}${capacity}`;
};

/**
 * A department custody paper's «… في عهدة إدارة … بموقع …», after what was received: the
 * one-device page says «ليكون», as it has since 2026-11-19, and a sheet of several «لتكون» — the
 * devices are «هي». Nothing on an employee's paper.
 */
const heldAt = (paper: ItCustodyReceiptDocumentDto, verb: 'ليكون' | 'لتكون'): string => {
  const custodian = paperCustodian(paper);
  return custodian === null
    ? ''
    : ` ${verb} في عهدة إدارة ${fill(custodian.department, 24)} بموقع ${fill(custodian.location, 20)}`;
};

/** On a department's paper, the department the signer signs for; null on an employee's. */
const signsFor = (paper: ItCustodyReceiptDocumentDto): string | null => {
  const custodian = paperCustodian(paper);
  return custodian === null ? null : (custodian.department ?? '');
};

/**
 * A paper of ONE device: the form, word for word. Its words for the item agree with that item's
 * own kind — «ومواصفاته» for a laptop, «ومواصفاتها» for a screen.
 */
const page = (paper: ItCustodyReceiptDocumentDto, line: ItCustodyReceiptLineDto): string => {
  const groups = specGroups(line);
  const accessories = line.accessories.filter((item) => item.trim() !== '');
  const gender = kindGender(deviceKind(line));
  const words = RECEIPT_AGREEMENT[gender];
  return receiptSheet({
    paper,
    body: `<p class="statement">${statementOpening(paper)} بأنني قد استلمت ${device(line)} برقم مسلسل ${fill(line.serialNumber, 18, true)}${heldAt(paper, 'ليكون')}${groups.length > 0 ? ` ${words.specs}` : '.'}</p>
  ${groups.length > 0 ? specTable(groups) : ''}
  ${accessories.length > 0 ? `<p class="lead">${words.accessories}</p><div class="items">${accessoryList(accessories)}</div>` : ''}`,
    block: '',
    gender,
    onBehalfOf: signsFor(paper),
  });
};

/**
 * The short names a specification goes by in the devices table's «المواصفات» cell, where the
 * form's own («Total amount of system memory») would take a line each. In the form's order.
 */
export const RECEIPT_SPEC_SHORT_LABELS: Readonly<
  Record<ItAssetSpecKey | 'networkAdapters', string>
> = {
  processor: 'CPU',
  memory: 'RAM',
  systemType: 'System',
  storage: 'Storage',
  mediaDrive: 'Media',
  displayAdapter: 'Graphics',
  graphicsMemory: 'VRAM',
  networkAdapters: 'Network',
};

/**
 * A device's specifications, in short — «CPU: …», «RAM: …» — in the form's order, every row that
 * has something to say (two network adapters are two rows). Its make and model are not among them:
 * the table has a column of their own. Empty when nothing is on file.
 */
export const specSummary = (line: ItCustodyReceiptLineDto): SpecRow[] =>
  IT_ASSET_SPEC_TABLE.flatMap(({ rows }) => rows).flatMap(({ key }): SpecRow[] => {
    if (key === 'manufacturerModel') return [];
    const label = RECEIPT_SPEC_SHORT_LABELS[key];
    if (key === 'networkAdapters') {
      return (line.specs?.networkAdapters ?? [])
        .filter((value) => value.trim() !== '')
        .map((value) => ({ label, value }));
    }
    const value = line.specs?.[key]?.trim() ?? '';
    return value === '' ? [] : [{ label, value }];
  });

/** What a cell of the devices table says when there is nothing to list. */
const NOTHING = '—';

/**
 * One device's row of the table: its number, kind, make and model, serial, specs, accessories. A
 * device with no specifications or accessories says «—»; an unknown serial is left blank for the
 * pen. The make and model cell holds what is known of them, or the asset's own name when neither
 * is on file — isolated (`<bdi>`), because an Arabic name with a Latin word in it («طابعة HP
 * ليزر») must keep its own order inside the left-to-right cell.
 */
const deviceRow = (line: ItCustodyReceiptLineDto, index: number): string => {
  const specs = specSummary(line)
    .map(({ label, value }) => `<div><b>${esc(label)}:</b> ${esc(value)}</div>`)
    .join('');
  const accessories = line.accessories
    .map((item) => item.trim())
    .filter((item) => item !== '')
    .map(esc)
    .join('، ');
  return `<tr><td class="n">${paperDigits.format(index + 1)}</td><td>${esc(deviceKind(line))}</td><td class="en"><bdi>${esc(deviceName(line))}</bdi></td><td class="en serial">${esc(line.serialNumber?.trim() ?? '')}</td><td class="en spec">${specs === '' ? NOTHING : specs}</td><td>${accessories === '' ? NOTHING : accessories}</td></tr>`;
};

/**
 * A paper of SEVERAL devices, on one sheet (2026-11-24): one statement, the table of every device,
 * one undertaking and one signature. The devices are «هي» — a plural of things — so the
 * undertaking is the form's feminine, «لاستخدامها … عليها … بردها». The table's head carries the
 * paper's number above its header row: a head is repeated on every page a long list runs onto, so
 * every page of the paper names it, not only the last one with the footer.
 */
const devicesSheet = (paper: ItCustodyReceiptDocumentDto): string =>
  receiptSheet({
    paper,
    body: `<p class="statement">${statementOpening(paper)} بأنني قد استلمت الأجهزة الآتية وعددها (<span class="fill">${paperDigits.format(paper.lines.length)}</span>)${heldAt(paper, 'لتكون')} وبياناتها كالتالي:</p>
  <table class="devices">
    <colgroup><col class="n" /><col class="k" /><col class="m" /><col class="s" /><col /><col class="a" /></colgroup>
    <thead><tr class="ref"><th colspan="6">${esc(receiptNumberLabel(paper.formNumber))}</th></tr><tr><th>م</th><th>الجهاز</th><th>الماركة / الموديل</th><th>الرقم المسلسل</th><th>المواصفات</th><th>المشتملات</th></tr></thead>
    <tbody>${paper.lines.map(deviceRow).join('')}</tbody>
  </table>`,
    block: '',
    gender: 'feminine',
    onBehalfOf: signsFor(paper),
  });

/**
 * The devices table's rules — only a paper of several devices carries them. The form's table
 * borders and shading, Arabic in the form's face and what is written in Latin in the specification
 * table's, the paper's number above the header row, a row never split across two pages, and the
 * closing kept whole with the list's last row.
 */
export const DEVICES_STYLE = `  /* A hair narrower than the page and centred: print clips a collapsed border drawn on its edge. */
  .devices { width: calc(100% - 1pt); margin-inline: auto; border-collapse: collapse; table-layout: fixed; font-size: 11pt; line-height: 1.2; }
  .devices col.n { width: 5%; }
  .devices col.k { width: 11.7%; }
  .devices col.m { width: 19.4%; }
  .devices col.s { width: 17.2%; }
  .devices col.a { width: 14.5%; }
  .devices th, .devices td { border: 0.5pt solid #000; padding: 1mm 1.5mm; vertical-align: top; overflow-wrap: anywhere; }
  .devices th { background: ${RECEIPT_COLORS.shade}; font-size: 11.5pt; text-align: center; }
  .devices tr.ref th { background: none; border: 0; padding: 0 0 1mm; direction: ltr; text-align: left; font-family: Calibri, Carlito, Arial, sans-serif; font-size: 10pt; font-weight: 400; }
  .devices tr { break-inside: avoid; }
  .devices td.n { text-align: center; white-space: nowrap; }
  .devices td.en { direction: ltr; text-align: left; font-family: 'Times New Roman', Times, serif; }
  /* A serial has no spaces: on one line when it fits, broken inside its own cell when it does not. */
  .devices td.serial { font-size: 10.5pt; }
  .devices td.spec { font-size: 9pt; line-height: 1.25; }
  /*
   * A list too long for one page: the closing goes over whole — the undertaking, the oath and the
   * signature together, never an undertaking split across two pages nor a signature split from its
   * name or its date — and takes the list's last row with it, so the signed page lists a device.
   * Measured in Chromium over 2–20 devices with up to six computers' full specifications, only
   * fifteen or more devices with six such computers defeat it: the browser then has no page with
   * room for it all, and the closing goes over without a row, at twenty breaking the undertaking.
   */
  .undertaking { break-before: avoid; break-inside: avoid; }
  .undertaking, .oath { break-after: avoid; }
  .signs { break-inside: avoid; }
`;

/**
 * The form's page, letterhead, statement, table, signature block and footer, and the tab's own
 * toolbar and A4 sheets — the style every acknowledgment prints with. A paper with parts of its
 * own adds their rules after these (`receiptDocument`'s `style`).
 */
export const RECEIPT_STYLE = `  * { box-sizing: border-box; }
  @page { size: A4 portrait; margin: 10mm 12mm; }
  /* The table's shading and the footer's block are part of the form: printed, not dropped. */
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; }
  body { font-family: Arial, 'Simplified Arabic', Tahoma, sans-serif; color: #000; font-size: 16pt; line-height: 1.15; }
  .page { min-height: 274mm; display: flex; flex-direction: column; break-after: page; }
  .page:last-of-type { break-after: auto; }
  .letterhead { display: flex; align-items: center; justify-content: space-between; direction: ltr; }
  .letterhead img { height: 14.5mm; }
  .banner { position: relative; width: 49.5%; aspect-ratio: 800 / 67; }
  .banner svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .banner span { position: absolute; top: 0; bottom: 0; right: 2mm; display: flex; align-items: center; direction: rtl; color: #fff; font-family: Alexandria, 'Segoe UI', Tahoma, Arial, sans-serif; font-size: 12pt; white-space: nowrap; }
  .rule { border: 0; border-top: 1.5pt solid #000; margin: 5mm 3.7mm 0; }
  h1 { text-align: center; font-size: 16pt; font-weight: 700; text-decoration: underline; text-underline-offset: 2pt; margin: 3mm 0 4.5mm; }
  .statement, .lead, .items, .undertaking, .signs { margin-left: 12mm; margin-right: 12mm; }
  /*
   * Set from the right edge, not justified: the statement mixes Arabic with long English names
   * and numbers that are kept whole, and justifying such a line stretches its gaps — between the
   * words of a model name, or across the line before it.
   */
  .statement { margin-top: 0; margin-bottom: 3mm; text-align: start; }
  .fill { color: ${RECEIPT_COLORS.fill}; }
  /* A serial, a national ID, a date, a short device name: read whole, never split across two lines. */
  .fill.whole { white-space: nowrap; }
  .kind { white-space: nowrap; }
  .specs { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: 'Times New Roman', Times, serif; font-size: 12pt; line-height: 1.15; }
  .specs col.g { width: 13.9%; }
  .specs col.c { width: 38.2%; }
  .specs th, .specs td { border: 0.5pt solid #000; padding: 0.4mm 1.8mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  .specs th { background: ${RECEIPT_COLORS.shade}; font-size: 14pt; text-align: center; }
  .specs td.g { background: ${RECEIPT_COLORS.shade}; }
  .specs tr.group td.g { font-size: 14pt; font-weight: 700; text-align: center; }
  .lead { margin-top: 1mm; margin-bottom: 0; }
  .items { padding-right: 5mm; line-height: 1.5; }
  .undertaking { margin-top: 3mm; margin-bottom: 0; text-align: justify; line-height: 1.33; }
  .oath { text-align: center; margin: 5mm 0 0; }
  /* On the LEFT half of the page: in a right-to-left page the free margin goes on the start side. */
  .signs { margin-top: 5mm; padding-right: 50%; line-height: 1.6; }
  /* Each line of the block is read whole — a name is never broken across two lines. */
  .signs > div { white-space: nowrap; }
  .signs .by { padding-right: 23mm; margin-bottom: 6mm; }
  .foot { margin-top: auto; display: flex; align-items: flex-start; direction: ltr; padding: 6mm 10.4mm 0; }
  .foot .mark { flex: 1; border-top: 0.5pt solid #000; padding-top: 1.2mm; font-family: Calibri, Carlito, Arial, sans-serif; font-size: 11pt; }
  .foot .mark b { font-family: 'Times New Roman', Times, serif; }
  .foot .block { width: 17mm; height: 7.3mm; background: ${RECEIPT_COLORS.block}; border-top: 0.5pt solid #c0504d; color: #fff; font-family: Arial, sans-serif; font-size: 10pt; display: flex; align-items: center; justify-content: center; }
  .bar { display: none; }
  /* The tab: each page an A4 sheet on a grey desk, a toolbar above them. Never printed. */
  @media screen {
    html { background: #d9dbe3; }
    body { padding: 68px 16px 32px; }
    .page { width: 210mm; min-height: 297mm; margin: 0 auto 24px; padding: 10mm 12mm; background: #fff; box-shadow: 0 4px 22px rgba(20, 24, 60, 0.22); }
    .bar { position: fixed; top: 0; left: 0; right: 0; height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 20px; background: #2e2e74; color: #fff; font-family: Tahoma, Arial, sans-serif; font-size: 14px; z-index: 1; }
    .bar .number { direction: ltr; font-family: Arial, sans-serif; font-weight: 700; letter-spacing: 0.3px; }
    .bar .actions { display: flex; gap: 8px; }
    .bar button { font: inherit; padding: 7px 16px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.55); background: transparent; color: #fff; cursor: pointer; }
    .bar button.primary { background: #fff; color: #2e2e74; border-color: #fff; font-weight: 700; }
  }
  @media screen and (max-width: 860px) {
    .page { width: 100%; min-height: 0; padding: 16px; }
    .statement, .lead, .items, .undertaking, .signs { margin-left: 0; margin-right: 0; }
  }
`;

/**
 * The whole document around any of the department's papers: its title, the style, the toolbar
 * with the paper's number and its print and close buttons — `data-print` / `data-close`, wired by
 * the app's own script (`shared/lib/print-window.ts`), never by one written into the page. The
 * acknowledgments come through `receiptDocument`; a paper with a title and a number series of its
 * own (the consumables memo, FR-20) passes them here, so its tab is this one and not a copy.
 */
export const paperDocument = ({
  title,
  number,
  labels,
  sheets,
  style = '',
}: {
  /** The tab's title — the paper's name, its number and who it is for. */
  title: string;
  /** The paper's number as its footer prints it, for the toolbar. */
  number: string;
  labels: Pick<ReceiptWindowLabels, 'print' | 'close'>;
  sheets: string;
  /** Rules for this paper's own parts, after the shared ones. */
  style?: string;
}): string => `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>${esc(title)}</title>
<style>
${RECEIPT_STYLE}${style}</style></head>
<body>
<div class="bar">
  <span class="number">${esc(number)}</span>
  <span class="actions">
    <button type="button" class="primary" data-print>${esc(labels.print)}</button>
    <button type="button" data-close>${esc(labels.close)}</button>
  </span>
</div>
${sheets}
</body></html>`;

/** The acknowledgment's document: «إقرار استلام», its F-14 number, and who signs it. */
export const receiptDocument = ({
  paper,
  labels,
  sheets,
  style = '',
}: {
  paper: Pick<ItCustodyReceiptDocumentDto, 'formNumber' | 'employeeName'> &
    Partial<Pick<ItCustodyReceiptDocumentDto, 'custodian'>>;
  labels: Pick<ReceiptWindowLabels, 'print' | 'close'>;
  sheets: string;
  /** Rules for this paper's own parts, after the shared ones. */
  style?: string;
}): string => {
  const number = receiptNumberLabel(paper.formNumber);
  const custodian = paperCustodian(paper);
  return paperDocument({
    // A department's paper is titled by the department it is for, not by its signer.
    title:
      custodian === null
        ? `إقرار استلام ${number} — ${paper.employeeName ?? ''}`
        : `إقرار استلام ${number} — إدارة ${custodian.department ?? ''}`,
    number,
    labels,
    sheets,
    style,
  });
};

/**
 * The printable acknowledgment. Exported for its own test — composing it is where the rules live.
 * Latin for everyone (`withLatinFigures`), as every file the browser makes.
 */
export const buildCustodyReceiptHtml = (
  paper: ItCustodyReceiptDocumentDto,
  labels: Pick<ReceiptWindowLabels, 'print' | 'close'>,
): string =>
  withLatinFigures(() =>
    paper.lines.length > 1
      ? receiptDocument({ paper, labels, sheets: devicesSheet(paper), style: DEVICES_STYLE })
      : receiptDocument({
          paper,
          labels,
          sheets: paper.lines.map((line) => page(paper, line)).join('\n'),
        }),
  );

/** Write the composed acknowledgment into a tab `openPrintWindow` opened; it prints itself. */
export const writeCustodyReceipt = (
  win: Window,
  paper: ItCustodyReceiptDocumentDto,
  labels: ReceiptWindowLabels,
): void => {
  writePrintWindow(win, buildCustodyReceiptHtml(paper, labels));
};

/**
 * The whole print, start to finish: open, fetch, write. Answers the paper that was printed — the
 * caller needs its number — or null when the browser refused the tab; a fetch that fails closes
 * the tab and rethrows, so a refused receipt never leaves an empty tab behind.
 */
export const printCustodyReceipt = async (
  load: () => Promise<ItCustodyReceiptDocumentDto>,
  labels: ReceiptWindowLabels,
): Promise<ItCustodyReceiptDocumentDto | null> => {
  // The tab first, while the click still counts as the user's; the receipt is fetched after.
  const win = openPrintWindow(labels.waiting);
  if (win === null) return null;
  try {
    const paper = await load();
    writeCustodyReceipt(win, paper, labels);
    return paper;
  } catch (error) {
    win.close();
    throw error;
  }
};
