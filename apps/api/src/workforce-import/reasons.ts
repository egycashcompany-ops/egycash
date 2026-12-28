// Every sentence the import says to a person, in both languages, in one place.
//
// THE SCREEN THIS FIXES. The roster preview is Arabic — its title, its counts, its column names —
// and the reasons inside it were English, verbatim from the code that decided them: «conflicting
// duplicate rows for one employment», «exit reason is blank — fill it in and re-run», «"المهندسين"
// already exists with code BR1». An HR manager approving a write to 2,600 records was being asked
// to act on sentences in a language the rest of the screen had told them they would not need.
//
// So a reason is a VALUE, not a string: `{ ar, en }`, the same `LocalizedString` every org entity
// already carries, chosen by the reader's locale at the last possible moment. The catalogue is a
// closed set of functions rather than a bag of strings so that a reason cannot be produced without
// both halves — a new rejection that forgets Arabic does not compile.
//
// The English is kept EXACTLY as it was, on purpose: `plan.spec.ts` pins several of these phrases
// and they are the ones operators have already read in logs. Only the language the screen shows
// changes; nothing the tests asserted becomes untrue.
import type { LocalizedString } from '@ecms/contracts';

const both = (ar: string, en: string): LocalizedString => ({ ar, en });

/** `28/02/2021`: slashes keep a date in its own order inside an Arabic sentence, dashes do not. */
export const onDay = (date: Date): string =>
  date.toISOString().slice(0, 10).split('-').reverse().join('/');

/** Why a ROW could not be read at all (`plan.ts`). */
export const rowReasons = {
  noCode: () => both('لا يوجد كود موظف', 'no employee code'),
  noArabicName: () => both('لا يوجد اسم بالعربي', 'no Arabic name'),
  noHireDate: () => both('لا يوجد تاريخ تعيين', 'no hiring date'),
  noSite: () => both('لا يوجد موقع (الموقع)', 'no site (الموقع)'),
  noDepartment: () => both('لا توجد إدارة (الإدارة)', 'no department (الإدارة)'),
  noJobTitle: () => both('لا توجد وظيفة (الوظيفة)', 'no job title (الوظيفة)'),
  noExitDate: () => both('لا يوجد تاريخ خروج', 'no exit date'),
  exitReasonBlank: () =>
    both('سبب الخروج فارغ — يُرجى استيفاؤه وإعادة رفع الملف', 'exit reason is blank — fill it in and re-run'),
  exitReasonUnknown: (reason: string) =>
    both(
      `سبب الخروج «${reason}» ليس من الأسباب المعروفة`,
      `exit reason "${reason}" is not one of the recognised reasons`,
    ),
  exitBeforeHire: () =>
    both(
      'تاريخ الخروج سابق لتاريخ التعيين — أحدهما غير صحيح',
      'exit date is before the hiring date — one of the two is wrong',
    ),
  badCodeShape: (code: string) =>
    both(
      `كود الموظف «${code}» ليس على صيغة <٣ أرقام للفرع><٤ أرقام للرقم>`,
      `employee code "${code}" is not <3-digit branch><4-digit number>`,
    ),
} as const;

const CAME_BACK_OR_LEFT = both(
  'في حالة العودة إلى العمل يلزم تاريخ العودة، وفي حالة ترك العمل تُنهى الخدمة من ملف الموظف.',
  'If they came back, the date they came back is needed; if they left, end their service from their file.',
);

/** Why a PERSON who was read could still not be imported (`run.ts`). */
export const personReasons = {
  codeHeldByDeleted: (code: string) =>
    both(
      `الكود ${code} محجوز لسجل موظف محذوف ما زال شاغلًا له في الفهرس. يُرجى استعادة السجل أو حذفه نهائيًا ثم إعادة المحاولة.`,
      `code ${code} is held by a DELETED employee record, which still occupies it in the unique ` +
        'index. Restore that record or purge it, then re-run.',
    ),
  couldNotPlace: () =>
    both(
      'تعذّر تحديد موضع الشخص في الهيكل (الموقع/الإدارة/الوظيفة)',
      'could not place this person in the organization (site/department/job title)',
    ),
  nationalIdInvalid: () =>
    both(
      'الرقم القومي غير صحيح — تاريخ الميلاد داخله أو كود المحافظة لا يمكن أن يكون صحيحًا. يُرجى مراجعته من البطاقة وتصحيحه في الملف',
      'the National ID is not valid — its birth date or governorate cannot be right. Check it against ' +
        'the card and correct it in the file',
    ),
  employedUnderAnotherCode: (code: string) =>
    both(
      `الرقم القومي مسجَّل لموظف على رأس العمل بكود ${code}`,
      `this National ID already belongs to employee ${code}, who is employed`,
    ),
  codeOfSomebodyElse: (code: string) =>
    both(
      `الكود ${code} مسجَّل في النظام لشخص آخر برقم قومي مختلف`,
      `code ${code} belongs to somebody else in the registry, with a different National ID`,
    ),
  /** Only the code matches: with no National ID on one side, the name is all there is to go by. */
  codeUnderAnotherName: (code: string, name: string) =>
    both(
      `الكود ${code} مسجَّل في النظام باسم «${name}»، ولا يوجد رقم قومي في الملف أو في السجل يؤكد أنه الشخص نفسه`,
      `code ${code} is registered to “${name}”, and there is no National ID in the file or on the ` +
        'record to confirm it is the same person',
    ),
  codeTwiceInFile: (code: string, name: string) =>
    both(
      `الكود ${code} وارد في الملف لشخص آخر أيضًا: ${name}`,
      `code ${code} is in the file for somebody else too: ${name}`,
    ),
  exitNotYetDue: (leftAt: string) =>
    both(
      `تاريخ الاستبعاد في الملف ${leftAt} لم يأتِ بعد، فلم يُسجَّل شيء. إذا كان التاريخ صحيحًا يُعاد رفع الملف بعده، وإلا يُصحَّح في الملف.`,
      `the file's exit date, ${leftAt}, has not come yet, so nothing was recorded. If the date is right, ` +
        'upload the file again after it; if not, correct it in the file.',
    ),
  // The four below: the file says they left, the registry has them on duty, and it cannot be told whether
  // they came back (`past-employment.ts`). Their service is never ended on it, so each says what is needed.
  endedHereAlready: (name: string, endedAt: string, since: string, leftAt: string) =>
    both(
      `${name}: الفترة الواردة في الملف مسجَّلة في النظام منتهية يوم ${endedAt}، والخدمة الحالية منذ ${since}، وتاريخ الاستبعاد في الملف ${leftAt}. لم تُنهَ الخدمة. إذا كان الاستبعاد من الخدمة الحالية فتُنهى من ملف الموظف.`,
      `${name}: the employment in the file ended here on ${endedAt}, they have been on duty again since ` +
        `${since}, and the file's exit date is ${leftAt}. Their service was not ended. If it is the ` +
        'current employment that ended, end it from their file.',
    ),
  onDutySinceEarlier: (name: string, since: string, leftAt: string) =>
    both(
      `${name}: على رأس العمل في النظام منذ ${since}، وتاريخ الاستبعاد في الملف ${leftAt} أقدم من إضافة الاسم إلى النظام. لم تُنهَ الخدمة. ${CAME_BACK_OR_LEFT.ar}`,
      `${name}: on duty here since ${since}, and the file's exit date, ${leftAt}, is older than ` +
        `their record in the system. Their service was not ended. ${CAME_BACK_OR_LEFT.en}`,
    ),
  scannedAfterLeaving: (name: string, leftAt: string, scannedAt: string) =>
    both(
      `${name}: توجد بصمة يوم ${scannedAt} بعد تاريخ الاستبعاد في الملف ${leftAt}. لم تُنهَ الخدمة. ${CAME_BACK_OR_LEFT.ar}`,
      `${name}: scanned on ${scannedAt}, after the file's exit date, ${leftAt}. ` +
        `Their service was not ended. ${CAME_BACK_OR_LEFT.en}`,
    ),
  onDutyUnderAnotherCode: (name: string, code: string, since: string, leftAt: string) =>
    both(
      `${name}: على رأس العمل في النظام بكود ${code} منذ ${since}، وتاريخ الاستبعاد في الملف ${leftAt}. لم تُنهَ الخدمة. ${CAME_BACK_OR_LEFT.ar}`,
      `${name}: on duty here under code ${code} since ${since}, and the file's exit date is ` +
        `${leftAt}. Their service was not ended. ${CAME_BACK_OR_LEFT.en}`,
    ),
  exitedUnderAnotherCode: (code: string) =>
    both(
      `الرقم القومي مسجَّل لموظف منتهي الخدمة بكود ${code} — تُستخدم «إعادة تعيين» من ملفه`,
      `this National ID belongs to exited employee ${code} — use Rehire on that employee`,
    ),
  leaverInRecruitment: (applicantCode: string) =>
    both(
      `الشخص له ملف متقدّم مفتوح (${applicantCode}) والملف المرفوع يُدرجه منتهي الخدمة — يُرجى إنهاء ملف المتقدّم أولًا`,
      `this person has an open applicant file (${applicantCode}) and the workbook lists them as a ` +
        'leaver — settle the applicant file first',
    ),
  /** A thrown error's message, when nothing more specific was decided. Shown as-is in both. */
  unexpected: (message: string) => both(message, message),
} as const;

/** A change the file asks for that the importer will not make (`sync.ts`, `run.ts`). */
export const refusalReasons = {
  nationalIdDiffers: () =>
    both(
      'السجل يحمل رقمًا قوميًا مختلفًا بالفعل — وتغيير هوية شخص ليس تعديلًا يُجرى من ملف',
      'the record already holds a different National ID — re-identifying a person is not an ' +
        'import edit',
    ),
  rehireNeedsDecision: () =>
    both(
      'الملف يُدرج الشخص على رأس العمل بينما السجل يُظهره منتهي الخدمة — وعودة أي شخص إلى العمل قرار «إعادة تعيين» يُسجَّل، ولا يملك الملف اتخاذه',
      'the file lists this person as serving but the registry has them exited — bringing ' +
        'somebody back is a Rehire, which records a decision an upload cannot make',
    ),
} as const;

/** Something about the org structure the reader must decide by hand (`org.ts`). */
export const orgNotes = {
  siteHasNoCode: (site: string) =>
    both(
      `الموقع «${site}» ليس له بادئة كود موظف خاصة به — لذا يتعذّر تحديد موضعه`,
      `site "${site}" has no employee-code prefix of its own — cannot place it`,
    ),
  branchCodeMismatch: (name: string, existingCode: string, sheetCode: string) =>
    both(
      `فرع «${name}» مسجَّل بكود ${existingCode}، بينما يضعه الملف على ${sheetCode}. سيُستخدم الفرع المسجَّل كما هو دون تغيير كوده؛ وأكواد الموظفين مأخوذة من الملف في الحالتين. فإذا كان الملف هو الصحيح، فيُرجى تصحيح كود الفرع يدويًا.`,
      `"${name}" already exists with code ${existingCode}, but the sheet places it at ${sheetCode}. ` +
        'The existing branch is used as it is and its code is NOT changed; employee codes come ' +
        'from the sheet either way. Correct the branch code by hand if the sheet is right.',
    ),
} as const;
