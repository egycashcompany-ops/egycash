// WHY THIS EXISTS. Every table on all eleven Operations screens rendered
// "تعذّر التحميل / حدث خطأ ما. يُرجى المحاولة مجددًا." while the requests behind them all
// returned 200. The screenshot showed the proof side by side: the pager read «عرض 0 من 0 شحنة»
// — a count that can only come from a SUCCESSFUL response — directly above the error panel.
//
// The cause was a presence test. TanStack Query reports "this query has not failed" as
// `error: null`; `DataTable` asked `error !== undefined`, which `null` passes. So the error
// branch won on every successful load, and `errorMessage(null)` matched none of its branches and
// fell through to the generic UNKNOWN copy — a screen-wide failure with no diagnosis attached,
// which is why it survived three rounds of debugging.
//
// These cases pin the predicate at the exact decision point, and the source guards stop the
// `!== undefined` form returning to the shared state components.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, PERMISSION_NAME_AR, PERMISSION_NAME_EN } from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { ApiError, get, post } from './api-client';
import {
  companyFactsMissingToast,
  errorDiagnostic,
  errorMessage,
  hasError,
  jobsInError,
  missingCompanyFacts,
  validationDetails,
} from './errors';

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('hasError — which values mean "a fetch failed"', () => {
  it('treats null as no error (the TanStack Query success value)', () => {
    expect(hasError(null)).toBe(false);
  });

  it('treats undefined as no error (the prop simply not passed)', () => {
    expect(hasError(undefined)).toBe(false);
  });

  it('treats a thrown value as an error', () => {
    expect(hasError(new Error('boom'))).toBe(true);
    expect(hasError(new ApiError('FORBIDDEN', 'no', 403))).toBe(true);
  });

  it('treats a falsy non-nullish throw as an error — something WAS thrown', () => {
    // A `throw 0` / `throw ''` is pathological but it is still a failure, and a truthiness test
    // would silently swallow it. Only the two absent forms mean "no error".
    expect(hasError(0)).toBe(true);
    expect(hasError('')).toBe(true);
    expect(hasError(false)).toBe(true);
  });
});

describe('errorMessage', () => {
  // A stopped job is not on the org chart, and its line still holds: the refusal is the only place that
  // can say which job is in the way.
  it('names the jobs that answer to a place being removed, in the reader’s language', () => {
    const refused = new ApiError('JOB_PLACE_HAS_REPORTS', 'server words', 422, [
      { code: 'job.ar', message: 'فني دعم' },
      { code: 'job.en', message: 'Technician' },
      { code: 'job.ar', message: 'مشرف (موقوفة)' },
      { code: 'job.en', message: 'Supervisor (stopped)' },
    ]);
    expect(jobsInError(refused, 'ar')).toEqual(['فني دعم', 'مشرف (موقوفة)']);
    expect(errorMessage(refused, 'ar')).toMatch(
      /أزِل الوظيفة من هذا المكان\. \(فني دعم، مشرف \(موقوفة\)\)$/,
    );
    expect(errorMessage(refused, 'en')).toMatch(/\(Technician, Supervisor \(stopped\)\)$/);
    // One that names nobody is the plain sentence.
    expect(errorMessage(new ApiError('JOB_PLACE_HAS_REPORTS', 'x', 422), 'en')).not.toContain('(');
  });

  // A29 — «توليد» refused for an empty required value said the server's English sentence with raw
  // `company.*` keys, in the Arabic UI too, and pointed nowhere: the company's facts are set on
  // their card, which no screen of the contract offers.
  it('words a contract refused for missing values, and sends the company facts to their card', () => {
    const refused = (fields: string[]) =>
      new ApiError(
        ErrorCodes.CONTRACT_VARIABLES_MISSING,
        `missing required values: ${fields.join(', ')}`,
        422,
        fields.map((field) => ({
          field,
          code: 'VALUE_MISSING',
          message: 'required value is empty',
        })),
      );
    const company = refused(['company.signatoryName', 'employee.fullName']);
    expect(missingCompanyFacts(company)).toBe(true);
    expect(errorMessage(company, 'ar')).toContain('«بيانات الشركة في أوراق التعيين»');
    expect(errorMessage(company, 'ar')).toContain('«قوالب العقود»');
    expect(errorMessage(company, 'ar')).not.toContain('company.');
    expect(errorMessage(company, 'en')).toContain('«Contract templates»');
    const record = refused(['employee.fullName']);
    expect(missingCompanyFacts(record)).toBe(false);
    expect(errorMessage(record, 'ar')).toContain('«تعديل»');
    expect(errorMessage(record, 'ar')).not.toContain('missing required values');
    // A refusal from a server without the details: still worded, about the contract.
    const bare = new ApiError(
      ErrorCodes.CONTRACT_VARIABLES_MISSING,
      'missing required values: x',
      422,
    );
    expect(missingCompanyFacts(bare)).toBe(false);
    expect(errorMessage(bare, 'en')).toContain('«Edit»');
  });

  // A toast's title is one line, cut short with … past its width: the sentence above, as a title,
  // hid where the facts are completed. As a toast it is a short title with the rest under it; the
  // inline states keep the one sentence (`errorMessage`).
  it('splits the company facts refusal into a short toast title and its description', () => {
    const company = new ApiError(ErrorCodes.CONTRACT_VARIABLES_MISSING, 'missing', 422, [
      { field: 'company.signatoryName', code: 'VALUE_MISSING', message: 'required value is empty' },
    ]);
    expect(companyFactsMissingToast(company, 'ar')).toEqual({
      title: 'تعذّر توليد العقد.',
      description:
        '«بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» ثم أعد التوليد.',
    });
    expect(companyFactsMissingToast(company, 'en')).toEqual({
      title: 'The contract cannot be generated.',
      description:
        'The company facts on the hiring papers are incomplete. Complete them on the «Contract templates» page, then generate again.',
    });
    // The one sentence the inline states show is unchanged — and says what the two parts say.
    expect(errorMessage(company, 'ar')).toBe(
      'تعذّر توليد العقد: «بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» ثم أعد التوليد.',
    );
    for (const locale of ['ar', 'en'] as const) {
      const split = companyFactsMissingToast(company, locale)!;
      expect(`${split.title.slice(0, -1)}: ${split.description}`.toLowerCase(), locale).toBe(
        errorMessage(company, locale).toLowerCase(),
      );
      expect(split.title, locale).not.toMatch(/[\u0660-\u0669]/);
      expect(split.description, locale).not.toMatch(/[\u0660-\u0669]/);
    }
    // Any other failure has no split: its toast stays the one-line title it was.
    const record = new ApiError(ErrorCodes.CONTRACT_VARIABLES_MISSING, 'missing', 422, [
      { field: 'employee.fullName', code: 'VALUE_MISSING', message: 'required value is empty' },
    ]);
    expect(companyFactsMissingToast(record, 'ar')).toBeNull();
    expect(companyFactsMissingToast(new ApiError('CONFLICT', 'x', 409), 'ar')).toBeNull();
    expect(companyFactsMissingToast(new TypeError('Failed to fetch'), 'en')).toBeNull();
    expect(companyFactsMissingToast(null, 'en')).toBeNull();
  });

  it('localizes INTERNAL instead of showing the server’s raw English', () => {
    // A 500 answers `{ code: 'INTERNAL', message: 'Unexpected error' }`. With no entry in the
    // table the fallback handed that untranslated string to an Arabic user.
    const boom = new ApiError('INTERNAL', 'Unexpected error', 500);
    expect(errorMessage(boom, 'ar')).not.toBe('Unexpected error');
    expect(errorMessage(boom, 'ar')).toContain('الخادم');
    expect(errorMessage(boom, 'en')).not.toBe('Unexpected error');
  });

  it('localizes QUERY_TIMEOUT, asking the reader to narrow what they asked for', () => {
    // A 503 when the database stopped a read at the api's ceiling (MONGO_QUERY_TIME_LIMIT_MS).
    const slow = new ApiError(
      ErrorCodes.QUERY_TIMEOUT,
      'The request took too long; narrow it and try again',
      503,
    );
    expect(errorMessage(slow, 'ar')).toBe(
      'استغرق تحميل هذه البيانات وقتًا أطول من المسموح، يُرجى تضييق البحث أو الفترة والمحاولة مجددًا.',
    );
    expect(errorMessage(slow, 'en')).toBe(
      'This took too long to load. Narrow the search or the period and try again.',
    );
  });

  // Round 28c critic — «المناطق» refuses a name another area holds in any spelling, naming that
  // area in its detail. The catalog's own dialog said the server's English sentence to an Arabic
  // reader («the area «المعادي» already has this name»); it is worded, naming the area, now.
  it('words a name «المناطق» already holds, naming the area — and saying when it is archived', () => {
    const held = (code: string, area: string) =>
      new ApiError(ErrorCodes.DUPLICATE, `the area «${area}» already has this name`, 409, [
        { field: 'name', code, message: area },
      ]);
    expect(errorMessage(held('AREA_ACTIVE', 'المعادي'), 'ar')).toBe(
      'في «المناطق» منطقة «المعادي» بهذا الاسم.',
    );
    expect(errorMessage(held('AREA_ARCHIVED', 'الدقي'), 'ar')).toContain('«الدقي»');
    expect(errorMessage(held('AREA_ARCHIVED', 'الدقي'), 'ar')).toContain('موقوفة');
    expect(errorMessage(held('AREA_ACTIVE', 'المعادي'), 'en')).toBe(
      '«Areas» already has “المعادي” under this name.',
    );
    expect(errorMessage(held('AREA_ARCHIVED', 'الدقي'), 'en')).toContain('archived');
    // Any other duplicate keeps the server's own words, as before.
    expect(errorMessage(new ApiError(ErrorCodes.DUPLICATE, 'taken', 409), 'ar')).toBe('taken');
  });

  it('still falls back to the server message for a code it does not know', () => {
    expect(errorMessage(new ApiError('SOME_NEW_CODE', 'very specific', 400), 'ar')).toBe(
      'very specific',
    );
  });

  // Round 10 — the secured shipment's refusals reach a reader whose board was read before the act
  // that changed it (the vault's ✓, a colleague's pickup ✓). The global notifier words them, so
  // each has its own sentence in both languages, never the server's English.
  it('words the secured shipment’s lock and pickup refusals in both languages', () => {
    const words: string[] = [];
    for (const code of [
      ErrorCodes.OPERATIONS_SECURED_LOCKED,
      ErrorCodes.OPERATIONS_SECURED_NOT_PICKED_UP,
      ErrorCodes.OPERATIONS_SECURED_ALREADY_PICKED_UP,
      ErrorCodes.OPERATIONS_SECURED_NOT_IN_VAULT,
    ]) {
      const refused = new ApiError(code, 'server english', 409);
      for (const locale of ['ar', 'en'] as const) {
        const text = errorMessage(refused, locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        words.push(text);
      }
      expect(errorMessage(refused, 'ar')).toMatch(/المحصنة/);
    }
    expect(new Set(words).size).toBe(words.length);
  });

  // Round 33 critic — the shipment form's edit of «من فرع» / «إلى فرع» on a delivery confirmed with
  // its receipt: the form says the refusal with `errorMessage`, so it must name the way out — the
  // undo on «الشحنات المسلَّمة» — in the reader's language, never the server's English.
  it('words the confirmed delivery’s branch lock in both languages, naming the way out', () => {
    const refused = new ApiError(
      ErrorCodes.OPERATIONS_DELIVERY_CONFIRMED_BRANCH_LOCKED,
      'server english',
      409,
    );
    const ar = errorMessage(refused, 'ar');
    const en = errorMessage(refused, 'en');
    expect(ar).not.toBe('server english');
    expect(en).not.toBe('server english');
    expect(ar).toContain('«الشحنات المسلَّمة»');
    expect(ar).toContain('«من فرع»');
    expect(ar).toContain('«إلى فرع»');
    expect(en).toContain('“Delivered shipments”');
  });

  // «صرف الخزينة» (Round 10) — its two dialogs say a refusal themselves (`errorMessage`): a crew
  // from another day than the shipment's, a captain no longer on the van, a release of a shipment
  // with no crew. Each in both languages, never the server's English.
  it('words the dispatch screen’s crew and release refusals in both languages', () => {
    const words: string[] = [];
    for (const code of [
      ErrorCodes.OPERATIONS_CREW_DAY_MISMATCH,
      ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH,
      ErrorCodes.OPERATIONS_DELIVERY_LEG_REQUIRED,
    ]) {
      const refused = new ApiError(code, 'server english', 422);
      for (const locale of ['ar', 'en'] as const) {
        const text = errorMessage(refused, locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        words.push(text);
      }
    }
    expect(new Set(words).size).toBe(words.length);
  });

  // «تسليم المحصنات» (Round 17) — the server now refuses a handover of any van but today's. The
  // screen offers «تسليم» on today's vans only, so this reaches a page left open from another day;
  // it must read as the screen's own rule, in the reader's language, never the server's English.
  it('words the handover’s today-only refusal as the screen says it', () => {
    const refused = new ApiError(ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY, 'server english', 422);
    const ar = errorMessage(refused, 'ar');
    const en = errorMessage(refused, 'en');
    expect(ar).not.toBe('server english');
    expect(en).not.toBe('server english');
    // The handover screen's own words for the rule (`operations.handover.notToday`).
    expect(ar).toContain('التسليم يتم يوم خروج السيارة فقط');
    expect(en).toMatch(/only on the day it goes out/);
  });

  // «لوحة التشغيلة» (Round 20) — a save refused for a type archived since it was picked, or a
  // direction no area answers. The board marks the row; these are the words said beside it. Round 28
  // retired the direction's refusal: its words stay, harmless, for an older server only.
  it('words the crew board’s two row refusals, each its own, never the server’s English', () => {
    const words: string[] = [];
    for (const code of [
      ErrorCodes.OPERATIONS_UNKNOWN_SHIFT_TYPE,
      ErrorCodes.OPERATIONS_DIRECTION_NOT_AN_AREA,
    ]) {
      const refused = new ApiError(code, 'server english', 422);
      for (const locale of ['ar', 'en'] as const) {
        const text = errorMessage(refused, locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        words.push(text);
      }
    }
    expect(new Set(words).size).toBe(words.length);
    expect(words[0]).toContain('البيانات المرجعية');
    expect(words[2]).toContain('المناطق');
  });

  // Administrative Affairs (P1a.W) — the master data's refusals reach the module's dialogs, which say
  // them in their alert box with `errorMessage`, and any other surface through the global notifier.
  // EVERY code the module declares is worded, read off the contracts rather than listed by hand, so
  // a refusal a later slice adds fails here until it has its words — in both languages, each its
  // own, the Arabic in Arabic, never the server's English.
  it('words every Administrative Affairs refusal in both languages, each its own', () => {
    const codes = Object.values(ErrorCodes).filter((code) => code.startsWith('ADMINISTRATION_'));
    expect(codes, 'the module declares its refusals').toEqual(
      expect.arrayContaining([
        ErrorCodes.ADMINISTRATION_CATEGORY_PARENT_INVALID,
        ErrorCodes.ADMINISTRATION_DUPLICATE,
        ErrorCodes.ADMINISTRATION_STOCK_LEVELS_ORDER,
        ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
        ErrorCodes.ADMINISTRATION_SUBCATEGORY_REQUIRED,
        ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
        ErrorCodes.ADMINISTRATION_DEACTIVATION_BLOCKED,
        ErrorCodes.ADMINISTRATION_ATTACHMENT_LIMIT,
      ]),
    );
    for (const locale of ['ar', 'en'] as const) {
      const words = codes.map((code) => {
        const text = errorMessage(new ApiError(code, 'server english', 422), locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        if (locale === 'ar') expect(text, code).toMatch(/[\u0621-\u064A]/u);
        return text;
      });
      expect(new Set(words).size, locale).toBe(words.length);
    }
    // The duplicate's own sentence names what a retired record asks for: bringing it back.
    expect(
      errorMessage(new ApiError(ErrorCodes.ADMINISTRATION_DUPLICATE, 'taken', 409), 'ar'),
    ).toContain('تفعيله');
  });

  it('words every Marketing and Contracts refusal in both languages, each its own', () => {
    const codes = Object.values(ErrorCodes).filter((code) => code.startsWith('MARKETING_'));
    expect(codes).toHaveLength(14);
    for (const locale of ['ar', 'en'] as const) {
      const words = codes.map((code) => {
        const text = errorMessage(new ApiError(code, 'server english', 422), locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        if (locale === 'ar') expect(text, code).toMatch(/[\u0621-\u064A]/u);
        return text;
      });
      expect(new Set(words).size, locale).toBe(words.length);
    }
  });

  // P1b.W — the supplier screens meet two of them: a full papers list, and a retired category. The
  // retired reference is no longer an item's alone (a supplier names categories too, P1b.1), so its
  // sentence names what was chosen and never one kind of record; the full list says what to do.
  // P2.W1 — a purchase request's line names an item, so the sentence names the three things a
  // record can be given (a unit, a category, an item), still of no one kind of record.
  // P3.2 — an RFQ invites suppliers, so a retired supplier is the fourth. P4.4 — a purchase order's
  // line is delivered to a warehouse, so a retired one is the fifth.
  it('words a full papers list and a retired reference for every record that meets them', () => {
    const inactive = (locale: 'ar' | 'en'): string =>
      errorMessage(new ApiError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 'x', 422), locale);
    expect(inactive('en')).toMatch(/\bunit, category, item, supplier or warehouse chosen\b/u);
    expect(inactive('en')).toMatch(/\bno record\b/u);
    expect(inactive('ar')).not.toContain('الصنف');
    expect(inactive('ar')).toContain('وحدة أو تصنيف أو صنف أو مورد أو مخزن');
    const full = (locale: 'ar' | 'en'): string =>
      errorMessage(new ApiError(ErrorCodes.ADMINISTRATION_ATTACHMENT_LIMIT, 'x', 422), locale);
    expect(full('en')).toContain('20');
    expect(full('en')).toMatch(/\bremove\b/u);
    expect(full('ar')).toContain('عشرين');
    expect(full('ar')).toContain('أزِل');
    // The card that raises it calls them documents in both languages, and so does its refusal.
    expect(full('en')).toMatch(/\bdocuments\b/u);
    expect(full('ar')).toContain('مستند');
  });

  // P2.W1 — a purchase request's requester HR records as having left meets the refusal a warehouse's
  // keeper meets: one sentence, said of whoever the record names, never of a keeper alone.
  it('words a person who left for every record that names one', () => {
    const exited = (locale: 'ar' | 'en'): string =>
      errorMessage(new ApiError(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, 'x', 422), locale);
    expect(exited('en')).not.toMatch(/\bkeeper\b/iu);
    expect(exited('en')).toMatch(/\bhas left\b/u);
    expect(exited('ar')).not.toContain('أمين المخزن');
    expect(exited('ar')).toContain('ترك الموظف');
  });

  // P1b.W — a supplier document of another type meets the file service's refusal, whose sentence
  // names the category's internal key in English («Type text/plain is not allowed for category
  // administration-supplier-documents»): the reader is told in their own words, without the key.
  it('words a file type the category does not take, never with the server’s sentence', () => {
    const server = 'Type text/plain is not allowed for category administration-supplier-documents';
    for (const locale of ['en', 'ar'] as const) {
      const said = errorMessage(
        new ApiError(ErrorCodes.FILE_TYPE_NOT_ALLOWED, server, 422),
        locale,
      );
      expect(said, locale).not.toContain('administration-supplier-documents');
      expect(said, locale).not.toBe(server);
    }
    expect(
      errorMessage(new ApiError(ErrorCodes.FILE_TYPE_NOT_ALLOWED, server, 422), 'ar'),
    ).toContain('النوع');
  });

  // P4.5 — a purchase order waits on its value band's chain, not its department's alone, and whoever
  // chose its offer may not decide it either: both sentences are said of any document that is approved.
  // P5.3b — a stock adjustment waits on its branch's, where its store names no department.
  it('words the approval chain’s refusals for every document that has one, not for a request alone', () => {
    const said = (code: string, locale: 'ar' | 'en'): string =>
      errorMessage(new ApiError(code, 'x', 422), locale);
    const { ADMINISTRATION_APPROVAL_CHAIN_MISSING: missing } = ErrorCodes;
    const { ADMINISTRATION_SEPARATION_OF_DUTIES: apart } = ErrorCodes;
    expect(said(missing, 'en')).toContain('its department, its branch or its value band');
    expect(said(missing, 'ar')).toContain('إدارته أو فرعه أو على شريحة قيمته');
    expect(said(apart, 'en')).toContain('chose the offer this purchase order was written from');
    expect(said(apart, 'ar')).toContain('من اختار العرض الذي كُتب أمر الشراء على أساسه');
  });

  // P5.4 — an opening balance is posted by somebody who neither wrote nor edited it, and no approver
  // decides one: the sentence names that rule, and speaks of the act and not of a decision.
  it('words the separation of duties for whoever posts an opening balance, not for an approver alone', () => {
    const said = (locale: 'ar' | 'en'): string =>
      errorMessage(new ApiError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 'x', 403), locale);
    expect(said('en')).toContain('wrote or edited the opening balance to be posted');
    expect(said('en')).not.toContain('decision');
    expect(said('ar')).toContain('من كتب الرصيد الافتتاحي المطلوب ترحيله أو عدّله');
    expect(said('ar')).not.toContain('القرار');
  });

  // P5.8 — nor is a goods receipt posted by whoever approved the order that its goods came on.
  it('words it for whoever posts a goods receipt of an order that they approved', () => {
    const refused = new ApiError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 'x', 403);
    expect(errorMessage(refused, 'en')).toContain(
      'approved the purchase order whose goods receipt is to be posted',
    );
    expect(errorMessage(refused, 'ar')).toContain('من اعتمد أمر الشراء المطلوب ترحيل إذن استلامه');
  });

  // «مهمات الموظفين» — one 403 serves two rules (employee-task-rules.ts): who adds an image (the
  // post's or the comment's writer, within 30 minutes) and who removes one (whoever added it or a
  // manager while the task is open, a manager only once it is closed). Its poster, refused on a
  // task closed under them, is told the real reason — not that the poster may remove it.
  it('words IT_EMPLOYEE_TASK_NOT_UPLOADER as the rule: who adds, who removes, and when', () => {
    const refused = new ApiError(
      ErrorCodes.IT_EMPLOYEE_TASK_NOT_UPLOADER,
      'on a closed task only a manager removes an image',
      403,
    );
    const en = errorMessage(refused, 'en');
    expect(en).toContain('whoever wrote the post or the comment, within 30 minutes');
    expect(en).toContain('once the task is closed, only a manager removes it');
    expect(en).not.toContain('or a manager of the task, can add');
    const ar = errorMessage(refused, 'ar');
    expect(ar).toContain('كاتب المنشور أو التعليق، وخلال 30 دقيقة');
    expect(ar).toContain('فإذا أُغلقت فلا يزيلها إلا المسؤول عنها');
  });

  // Every refusal of a task is worded — read off the contracts, so one a later change adds
  // (`IT_EMPLOYEE_TASK_NOT_IT_STAFF`, design §13.1) fails here until it has its words, in both
  // languages, each its own, the Arabic in Arabic, never the server's English.
  it('words every «مهمات الموظفين» refusal in both languages, each its own', () => {
    const codes = Object.values(ErrorCodes).filter((code) => code.startsWith('IT_EMPLOYEE_TASK_'));
    expect(codes).toContain(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF);
    for (const locale of ['ar', 'en'] as const) {
      const words = codes.map((code) => {
        const text = errorMessage(new ApiError(code, 'server english', 422), locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        if (locale === 'ar') expect(text, code).toMatch(/[ء-ي]/u);
        return text;
      });
      expect(new Set(words).size, locale).toBe(words.length);
    }
  });

  it('words IT_EMPLOYEE_TASK_NOT_IT_STAFF as the rule: IT staff only, chosen in the help-desk settings', () => {
    const refused = new ApiError(ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF, 'not IT staff', 422);
    expect(errorMessage(refused, 'en')).toContain('not IT staff');
    expect(errorMessage(refused, 'en')).toContain('help desk settings');
    expect(errorMessage(refused, 'ar')).toContain('من ليس من موظفي تقنية المعلومات');
    // It names the settings card as the page shows it, in both languages.
    for (const locale of ['ar', 'en'] as const) {
      expect(errorMessage(refused, locale), locale).toContain(
        `«${translate(locale, 'it.technicians.title')}»`,
      );
    }
  });

  // Status officers (attendance-status-officers-design.md §4.5, §4.10) — an officer's refusals reach
  // the officer's dialog, which says them in its alert box with `errorMessage`. Read off the
  // contracts, so a refusal a later part adds fails here until it has its words — in both
  // languages, each its own, the Arabic in Arabic, never the server's English.
  it('words every status officer refusal in both languages, each its own', () => {
    const codes = Object.values(ErrorCodes).filter((code) => code.startsWith('STATUS_OFFICER_'));
    expect(codes, 'the officer API declares its refusals').toEqual(
      expect.arrayContaining([
        ErrorCodes.STATUS_OFFICER_NOT_ELIGIBLE,
        ErrorCodes.STATUS_OFFICER_NOT_COVERED,
        ErrorCodes.STATUS_OFFICER_GROUP_NOT_YOURS,
        ErrorCodes.STATUS_OFFICER_OWN_DAY,
        ErrorCodes.STATUS_OFFICER_DAY_OUT_OF_RANGE,
        ErrorCodes.STATUS_OFFICER_DAY_FROZEN,
        ErrorCodes.STATUS_OFFICER_DAY_SETTLED,
        ErrorCodes.STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW,
        ErrorCodes.STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED,
      ]),
    );
    for (const locale of ['ar', 'en'] as const) {
      const words = codes.map((code) => {
        const text = errorMessage(new ApiError(code, 'server english', 403), locale);
        expect(text, `${locale}: ${code}`).not.toBe('server english');
        if (locale === 'ar') expect(text, code).toMatch(/[ء-ي]/u);
        return text;
      });
      expect(new Set(words).size, locale).toBe(words.length);
    }
    // The 409 a second officer meets, and the login that serves nobody, in the words of §4.10.
    const settled = new ApiError(ErrorCodes.STATUS_OFFICER_DAY_SETTLED, 'settled', 409);
    expect(errorMessage(settled, 'ar')).toContain('هذا اليوم له موقف بالفعل');
    expect(errorMessage(settled, 'en')).toContain('This day already has a status');
    const notEligible = new ApiError(ErrorCodes.STATUS_OFFICER_NOT_ELIGIBLE, 'not serving', 403);
    expect(errorMessage(notEligible, 'ar')).toContain('غير مرتبط بموظف على رأس العمل');
    expect(errorMessage(notEligible, 'en')).toContain('not linked to a serving employee');
    // The two refusals only «إجازة» meets (§4.6): a day outside the direct window, worded as the
    // setting that sets it is (days decided alone), and a type the officer is not offered —
    // whatever reason its details name.
    const outsideWindow = new ApiError(ErrorCodes.STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW, 'old', 422);
    expect(errorMessage(outsideWindow, 'ar')).toBe(
      'لا يمكن تسجيل إجازة لهذا اليوم، فهو أقدم من الأيام التي تبتّ فيها منفردًا.',
    );
    expect(errorMessage(outsideWindow, 'en')).toBe(
      'Leave cannot be recorded for this day: it is further back than you may decide alone.',
    );
    const notOffered = new ApiError(ErrorCodes.STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED, 'type', 422, [
      { code: 'gender', message: 'gender' },
    ]);
    expect(errorMessage(notOffered, 'ar')).toBe('لا يمكن تسجيل هذا النوع من الإجازات من هنا.');
    expect(errorMessage(notOffered, 'en')).toBe('This leave type cannot be recorded here.');
  });
});

// Offline-mode design §3.8, ADR-044 decision 2: a request that met no answer says what is known of
// it, as the api client recorded when it was to be sent — never what `navigator.onLine` says when
// the toast is worded. A request that never left needs a connection (OFFLINE). A write that left
// and lost its answer may have been done: «check before repeating», never «not done», because a
// repeated create is a second record. Everything else keeps today's NETWORK.
describe('a request that met no answer says what is known of it', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The api client's request, through `fetch`, as it fails. */
  const failing = async (request: () => Promise<unknown>): Promise<unknown> => {
    let failure: unknown = null;
    await request().catch((error: unknown) => {
      failure = error;
    });
    return failure;
  };

  const dropped = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));

  it('reads OFFLINE for a request sent while the browser reported no network, in both languages', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', dropped);
    for (const request of [() => post('/approvals/a-1/approve', {}), () => get('/me')]) {
      const error = await failing(request);
      expect(error).toBeInstanceOf(TypeError);
      expect(errorMessage(error, 'ar')).toBe('هذا الإجراء يحتاج إلى اتصال بالإنترنت.');
      expect(errorMessage(error, 'en')).toBe('This action needs an internet connection.');
    }
  });

  it('never reads OFFLINE for a write that left and lost its answer, though the browser now reports no network', async () => {
    // Sent with a network; the signal drops before the reply, and the browser says so by the time
    // the failure is worded.
    const browser = { onLine: true };
    vi.stubGlobal('navigator', browser);
    vi.stubGlobal('fetch', () => {
      browser.onLine = false;
      return dropped();
    });
    const error = await failing(() => post('/purchase-requests', { item: 'x' }));
    expect(errorMessage(error, 'en')).toBe(
      'The connection was lost before the server answered, so this may already have been done. Please check before trying again.',
    );
    expect(errorMessage(error, 'ar')).toBe(
      'انقطع الاتصال قبل وصول رد الخادم، وقد يكون الإجراء قد نُفِّذ. يُرجى التحقق قبل إعادة المحاولة.',
    );
  });

  it('says the same of a write answered by a gateway’s page instead of the api', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      async () => new Response('<html>504 Gateway Timeout</html>', { status: 504 }),
    );
    const error = await failing(() => post('/loans', {}));
    expect(error).toBeInstanceOf(SyntaxError);
    expect(errorMessage(error, 'en')).toMatch(
      /^The connection was lost before the server answered/,
    );
  });

  it('words JSON that is not the api’s envelope as no answer: NETWORK for a read, OUTCOME_UNKNOWN for a write', async () => {
    // An edge proxy's own error body, when the api behind it is down.
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({ status: 'error', code: 502, message: 'Application failed' }),
          {
            status: 502,
          },
        ),
    );
    expect(errorMessage(await failing(() => get('/me')), 'en')).toBe(
      'Network error — please check your connection.',
    );
    expect(errorMessage(await failing(() => post('/approvals/a-1/approve', {})), 'en')).toMatch(
      /^The connection was lost before the server answered/,
    );
  });

  it('reads NETWORK for a read that met no answer while the browser reported a network', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', dropped);
    const error = await failing(() => get('/me'));
    expect(errorMessage(error, 'ar')).toBe('خطأ في الشبكة — تحقق من اتصالك.');
    expect(errorMessage(error, 'en')).toBe('Network error — please check your connection.');
  });

  it('reads NETWORK for a TypeError that is no request at all, whatever the browser reports', () => {
    // A programming error thrown in a mutationFn is not a request that could not leave.
    vi.stubGlobal('navigator', { onLine: false });
    expect(
      errorMessage(new TypeError("Cannot read properties of undefined (reading 'id')"), 'en'),
    ).toBe('Network error — please check your connection.');
    vi.stubGlobal('navigator', undefined);
    expect(errorMessage(new TypeError('Failed to fetch'), 'en')).toBe(
      'Network error — please check your connection.',
    );
  });

  it('leaves a server refusal its own words, offline or not', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(errorMessage(new ApiError('FORBIDDEN', 'no', 403), 'en')).toBe(
      'You do not have permission to do that.',
    );
  });
});

describe('errorDiagnostic — a failure has to be findable in the API log', () => {
  it('carries the code and the server’s requestId', () => {
    const failure = new ApiError('BUSINESS_RULE', 'nope', 422, undefined, 'req_abc123');
    expect(errorDiagnostic(failure)).toEqual({ code: 'BUSINESS_RULE', requestId: 'req_abc123' });
  });

  it('omits an empty requestId rather than showing a blank reference', () => {
    expect(errorDiagnostic(new ApiError('CONFLICT', 'nope', 409, undefined, ''))).toEqual({
      code: 'CONFLICT',
    });
  });

  it('has nothing to correlate for a client-side throw', () => {
    expect(errorDiagnostic(new TypeError('Failed to fetch'))).toBeNull();
  });
});

describe('the shared state components decide presence through hasError', () => {
  // The guard, not the behaviour: these two are what every table in the system renders through,
  // so a `!== undefined` test reintroduced in either is a system-wide outage.
  const sources = {
    'DataTable.tsx': read('../ui/DataTable.tsx'),
    'ErrorState.tsx': read('../ui/states/ErrorState.tsx'),
  };

  for (const [name, source] of Object.entries(sources)) {
    it(`${name} gates on hasError`, () => {
      expect(source).toContain('hasError(error)');
    });

    it(`${name} does not test the error prop against undefined alone`, () => {
      expect(source).not.toMatch(/\berror !== undefined\b/);
      expect(source).not.toMatch(/\berror === undefined\b/);
    });
  }
});

// ── a validation refusal reaches an Arabic reader in Arabic ────────────────
//
// The server emits code `VALIDATION_FAILED`; the friendly table keyed it `VALIDATION_ERROR`, so
// the lookup always missed and fell through to the server's own top-level message — the bare
// English constant `Validation failed`, shown to an Arabic reader on every screen in the app.
//
// The fix is the key, and ONLY the key. The `details` the server sends alongside are English-only
// strings, so preferring them here would trade one English leak for a worse one: a specific
// English sentence on all twelve screens that call this. A screen that genuinely needs the detail
// reads it itself through `validationDetails` — Fixed Roster does — and localising validation
// details properly is its own change.
describe('a validation refusal is localised, and stays localised', () => {
  const validation = (details: unknown) =>
    new ApiError('VALIDATION_FAILED', 'Validation failed', 400, details as never);

  it('answers in the reader’s own language', () => {
    expect(errorMessage(validation([]), 'ar')).toBe('بعض الحقول تحتاج إلى مراجعة.');
    expect(errorMessage(validation(undefined), 'en')).toBe('Some fields need your attention.');
  });

  it('never shows the server’s bare English constant', () => {
    // What the wrong key produced. The top-level message is the same string for every cause, so
    // it was both untranslated AND uninformative.
    expect(errorMessage(validation(undefined), 'ar')).not.toBe('Validation failed');
  });

  it('does NOT leak the server’s English detail into the global message', () => {
    // The regression this guards: a detail preferred here would reach an Arabic reader in English
    // on every screen. Fixed Roster opts in deliberately; nobody else does.
    const message = errorMessage(
      validation([
        {
          field: 'body.rows.missionTypeId',
          code: 'UNKNOWN',
          message: 'mission type not found or inactive',
        },
      ]),
      'ar',
    );
    expect(message).toBe('بعض الحقول تحتاج إلى مراجعة.');
    expect(message).not.toContain('mission type not found or inactive');
  });

  it('still hands the details to a caller that asks for them', () => {
    // How a screen opts in: the detail is available, it is simply not the default copy.
    const error = validation([
      { field: 'body.rows.0.driver1EmployeeId', code: 'UNKNOWN', message: 'employee not found' },
    ]);
    expect(validationDetails(error)).toEqual([
      { field: 'body.rows.0.driver1EmployeeId', code: 'UNKNOWN', message: 'employee not found' },
    ]);
    expect(validationDetails(validation(undefined))).toEqual([]);
  });

  // «...issions you do not hold: applicant.returnToStage» — what the grant dialog used to show: an
  // English sentence, clipped in the toast, ending in a raw key no screen in the product lists.
  describe('the escalation refusal names the permissions', () => {
    const notHeld = (details?: { field?: string; code: string; message: string }[]): ApiError =>
      new ApiError(
        ErrorCodes.PERMISSION_NOT_HELD,
        'You cannot grant permissions you do not hold: user.delete',
        422,
        details,
      );

    /** How the server sends one refused key: its name in each language, keyed by the key. */
    const named = (key: string, ar: string, en: string) => [
      { field: key, code: PERMISSION_NAME_AR, message: ar },
      { field: key, code: PERMISSION_NAME_EN, message: en },
    ];

    it('says it in Arabic, with the permission’s Arabic name', () => {
      const message = errorMessage(
        notHeld(named('user.delete', 'حذف مستخدم', 'Delete a user')),
        'ar',
      );
      expect(message).toBe('لا يمكنك إسناد صلاحيات لا تملكها: حذف مستخدم');
      // The whole sentence, no raw key in it, and not the English name either.
      expect(message).not.toContain('user.delete');
      expect(message).not.toContain('issions');
      expect(message).not.toContain('Delete a user');
    });

    it('says it in English to an English reader, from the same refusal', () => {
      expect(errorMessage(notHeld(named('user.delete', 'حذف مستخدم', 'Delete a user')), 'en')).toBe(
        'You cannot hand out permissions you do not hold: Delete a user',
      );
    });

    it('lists several, separated the way the locale separates them', () => {
      const details = [
        ...named('user.delete', 'حذف مستخدم', 'Delete a user'),
        ...named('role.delete', 'حذف دور', 'Delete a role'),
      ];
      expect(errorMessage(notHeld(details), 'ar')).toBe(
        'لا يمكنك إسناد صلاحيات لا تملكها: حذف مستخدم، حذف دور',
      );
      expect(errorMessage(notHeld(details), 'en')).toBe(
        'You cannot hand out permissions you do not hold: Delete a user, Delete a role',
      );
    });

    it('falls back to the key when the server could not name it, rather than saying nothing', () => {
      // A key absent from the registry has no name to give — a module behind a flag, say.
      expect(
        errorMessage(notHeld(named('workflow.run', 'workflow.run', 'workflow.run')), 'ar'),
      ).toBe('لا يمكنك إسناد صلاحيات لا تملكها: workflow.run');
    });

    it('keeps the server sentence when the refusal carried no details at all', () => {
      expect(errorMessage(notHeld(), 'ar')).toBe(
        'You cannot grant permissions you do not hold: user.delete',
      );
    });
  });

  it('leaves every other error code exactly as it was', () => {
    expect(errorMessage(new ApiError('FORBIDDEN', 'nope', 403), 'ar')).toBe(
      'ليس لديك صلاحية للقيام بذلك.',
    );
    expect(errorMessage(new ApiError('CONFLICT', 'clash', 409), 'en')).toBe(
      'That action conflicts with the current state.',
    );
  });
});
