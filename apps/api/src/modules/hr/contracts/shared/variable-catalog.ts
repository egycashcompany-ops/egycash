// The server-owned placeholder catalog (frozen contracts design D5) — the ONE list that
// drives the editor's variable browser, template validation and the generation resolver.
import { GROSS_SALARY_KEY, isGrossPart, type ContractVariableDto } from '@ecms/contracts';

export const CONTRACT_VARIABLE_CATALOG: ContractVariableDto[] = [
  { key: 'employee.fullName', label: { en: 'Employee full name', ar: 'اسم الموظف الكامل' }, source: 'employee', sample: 'أحمد محمد علي', required: true },
  { key: 'employee.employeeCode', label: { en: 'Employee code', ar: 'كود الموظف' }, source: 'employee', sample: '001000125', required: true },
  { key: 'employee.nationalId', label: { en: 'National ID', ar: 'الرقم القومي' }, source: 'employee', sample: '29001011234567', required: true },
  { key: 'employee.address', label: { en: 'Employee address', ar: 'عنوان الموظف' }, source: 'employee', sample: 'القاهرة', required: false },
  { key: 'job.title', label: { en: 'Job title', ar: 'المسمى الوظيفي' }, source: 'employment', sample: 'صراف', required: true },
  { key: 'department.name', label: { en: 'Department', ar: 'الإدارة' }, source: 'employment', sample: 'العمليات', required: true },
  { key: 'branch.name', label: { en: 'Branch', ar: 'الفرع' }, source: 'employment', sample: 'الرئيسي', required: true },
  { key: 'salary.basic', label: { en: 'Basic salary', ar: 'الراتب الأساسي' }, source: 'employment', sample: '15000', required: false },
  { key: 'salary.currency', label: { en: 'Salary currency', ar: 'عملة الراتب' }, source: 'employment', sample: 'EGP', required: false },
  { key: 'contract.code', label: { en: 'Contract number', ar: 'رقم العقد' }, source: 'contract', sample: 'ECMS-CON-2026-000001', required: true },
  { key: 'contract.startDate', label: { en: 'Contract start date', ar: 'تاريخ بداية العقد' }, source: 'contract', sample: '2026-08-01', required: true },
  { key: 'contract.endDate', label: { en: 'Contract end date', ar: 'تاريخ نهاية العقد' }, source: 'contract', sample: '2027-07-31', required: false },
  { key: 'contract.currentDate', label: { en: "Today's date", ar: 'تاريخ اليوم' }, source: 'contract', sample: '2026-07-27', required: false },
  { key: 'company.name', label: { en: 'Company name', ar: 'اسم الشركة' }, source: 'company', sample: 'EGYCASH', required: true },
  // A27 — what the hiring forms («مستندات التعيين») print. All optional: a form prints a blank
  // line where the record has nothing, to be filled in by hand.
  { key: 'employee.phone', label: { en: 'Mobile number', ar: 'رقم الموبايل' }, source: 'employee', sample: '01000000000', required: false },
  { key: 'employee.birthDate', label: { en: 'Date of birth', ar: 'تاريخ الميلاد' }, source: 'employee', sample: '1/1/1990', required: false },
  { key: 'employee.maritalStatus', label: { en: 'Marital status', ar: 'الحالة الاجتماعية' }, source: 'employee', sample: 'متزوج', required: false },
  { key: 'employee.militaryStatus', label: { en: 'Military service', ar: 'الموقف من التجنيد' }, source: 'employee', sample: 'أدى الخدمة', required: false },
  { key: 'employee.qualification', label: { en: 'Qualification', ar: 'المؤهل الدراسي' }, source: 'employee', sample: 'بكالوريوس تجارة', required: false },
  { key: 'employee.graduationYear', label: { en: 'Graduation year', ar: 'سنة التخرج' }, source: 'employee', sample: '2012', required: false },
  { key: 'employee.institution', label: { en: 'Awarding institution', ar: 'جهة الحصول على المؤهل' }, source: 'employee', sample: 'جامعة القاهرة', required: false },
  { key: 'employee.hireDate', label: { en: 'Hiring date', ar: 'تاريخ التعيين' }, source: 'employee', sample: '15/11/2026', required: false },
  { key: 'employee.weaponLicenseExpiry', label: { en: 'Weapon licence expiry', ar: 'تاريخ انتهاء رخصة السلاح' }, source: 'employee', sample: '30/6/2027', required: false },
  { key: 'employment.startDate', label: { en: 'Start date', ar: 'تاريخ المباشرة' }, source: 'employment', sample: '15/11/2026', required: false },
  { key: 'employment.startDayName', label: { en: 'Start day', ar: 'يوم المباشرة' }, source: 'employment', sample: 'الأحد', required: false },
  { key: 'contract.currentDayName', label: { en: "Today's day", ar: 'يوم اليوم' }, source: 'contract', sample: 'الأحد', required: false },
  // Today in its three parts — «تحريراً في:  /  /» on «نموذج رقم (1)», each between the form's strokes.
  { key: 'contract.currentDay', label: { en: "Today's date — day", ar: 'تاريخ اليوم — اليوم' }, source: 'contract', sample: '16', required: false },
  { key: 'contract.currentMonth', label: { en: "Today's date — month", ar: 'تاريخ اليوم — الشهر' }, source: 'contract', sample: '11', required: false },
  { key: 'contract.currentYear', label: { en: "Today's date — year", ar: 'تاريخ اليوم — السنة' }, source: 'contract', sample: '2026', required: false },
  { key: 'salary.gross', label: { en: 'Gross salary', ar: 'الراتب الشامل' }, source: 'employment', sample: '10,000', required: false },
  { key: 'salary.fixed', label: { en: 'Basic pay (70%)', ar: 'الأجر الأساسي (70%)' }, source: 'employment', sample: '7,000', required: false },
  { key: 'salary.attendanceBonus', label: { en: 'Attendance allowance (30%)', ar: 'بدل الانتظام (30%)' }, source: 'employment', sample: '3,000', required: false },
  { key: 'salary.grossInWords', label: { en: 'Gross salary in words', ar: 'الراتب الشامل بالحروف' }, source: 'employment', sample: 'عشرة آلاف جنيه لا غير', required: false },
  // «أجر/دخل الاشتراك» (the gross ÷ 1.3) and «الأجر الشامل» in form 1's boxes of pounds and piasters.
  { key: 'salary.insurancePounds', label: { en: 'Subscription wage — pounds', ar: 'أجر/دخل الاشتراك — جنيه' }, source: 'employment', sample: '7692', required: false },
  { key: 'salary.insurancePiasters', label: { en: 'Subscription wage — piasters', ar: 'أجر/دخل الاشتراك — قرش' }, source: 'employment', sample: '31', required: false },
  { key: 'salary.grossPounds', label: { en: 'Gross salary — pounds', ar: 'الأجر الشامل — جنيه' }, source: 'employment', sample: '10000', required: false },
  { key: 'salary.grossPiasters', label: { en: 'Gross salary — piasters', ar: 'الأجر الشامل — قرش' }, source: 'employment', sample: '00', required: false },
  // A27 — «نموذج رقم (1)», the social-insurance registration: his facts, and the start date in its
  // day, month and year boxes.
  { key: 'employee.nationality', label: { en: 'Nationality', ar: 'الجنسية' }, source: 'employee', sample: 'مصري', required: false },
  { key: 'employee.email', label: { en: 'Email', ar: 'البريد الإلكتروني' }, source: 'employee', sample: 'name@example.com', required: false },
  { key: 'employee.insuranceNumber', label: { en: 'Social insurance number', ar: 'الرقم التأميني' }, source: 'employee', sample: '123456789', required: false },
  // A28 — «مسميات الوظائف لدى التأمينات»: the job's title at the social-insurance authority (else its
  // own) and its occupation code, in the two groups form 1 boxes it in.
  { key: 'job.insuranceTitle', label: { en: 'Job title at social insurance', ar: 'المسمى الوظيفي لدى التأمينات' }, source: 'employment', sample: 'مندوب تحصيل', required: false },
  { key: 'job.occupationCode1', label: { en: 'Occupation code — first part', ar: 'كود المهنة — الجزء الأول' }, source: 'employment', sample: '123', required: false },
  // The job's «الراتب الثابت» (الهيكل التنظيمي ← المسميات الوظيفية), in form 1's boxes of pounds and piasters.
  { key: 'job.fixedSalaryPounds', label: { en: "Job's fixed salary — pounds", ar: 'الراتب الثابت للوظيفة — جنيه' }, source: 'employment', sample: '9500', required: false },
  { key: 'job.fixedSalaryPiasters', label: { en: "Job's fixed salary — piasters", ar: 'الراتب الثابت للوظيفة — قرش' }, source: 'employment', sample: '00', required: false },
  { key: 'job.occupationCode2', label: { en: 'Occupation code — second part', ar: 'كود المهنة — الجزء الثاني' }, source: 'employment', sample: '456', required: false },
  { key: 'employment.startDay', label: { en: 'Start date — day', ar: 'تاريخ المباشرة — اليوم' }, source: 'employment', sample: '15', required: false },
  { key: 'employment.startMonth', label: { en: 'Start date — month', ar: 'تاريخ المباشرة — الشهر' }, source: 'employment', sample: '11', required: false },
  { key: 'employment.startYear', label: { en: 'Start date — year', ar: 'تاريخ المباشرة — السنة' }, source: 'employment', sample: '2026', required: false },
  // A29 — «بيانات الشركة في أوراق التعيين»: the company's facts the hiring papers print, from the
  // settings HR keeps (`paper-settings/`), never typed per person and never written in a template.
  // The contract's first party is REQUIRED (a contract is not generated without it); the rest print
  // a dotted line or empty boxes when not set. Samples are invented.
  { key: 'company.headOfficeAddress', label: { en: 'Company head-office address', ar: 'عنوان المقر الرئيسي للشركة' }, source: 'company', sample: 'عنوان المقر الرئيسي', required: true },
  { key: 'company.legalRepresentativeName', label: { en: 'Company’s legal representative', ar: 'الممثل القانوني للشركة' }, source: 'company', sample: 'اسم الممثل القانوني', required: true },
  { key: 'company.signatoryName', label: { en: 'Authorized signatory for the company', ar: 'المفوض بالتوقيع عن الشركة' }, source: 'company', sample: 'اسم المفوض بالتوقيع', required: true },
  { key: 'company.insuranceNumber', label: { en: 'Establishment insurance number', ar: 'الرقم التأميني للمنشأة' }, source: 'company', sample: '0000001', required: false },
  { key: 'company.insuranceAddress', label: { en: 'Establishment address at social insurance', ar: 'عنوان المنشأة لدى التأمينات' }, source: 'company', sample: 'عنوان المنشأة', required: false },
  { key: 'company.insuredBasicWage', label: { en: 'Insured basic wage (pounds)', ar: 'الأجر الأساسي المؤمَّن عليه (بالجنيه)' }, source: 'company', sample: '0001', required: false },
  { key: 'company.payrollBankName', label: { en: 'Payroll bank', ar: 'بنك حسابات المرتبات' }, source: 'company', sample: 'اسم البنك', required: false },
  { key: 'company.payrollBankCode', label: { en: 'Company code at the bank', ar: 'كود الشركة لدى البنك' }, source: 'company', sample: '00001', required: false },
];

/**
 * The values a person's papers show on «تعديل»: what they print, and — when they print any part of
 * the salary — the gross the parts are counted from, the one figure of it that is typed in.
 */
export const shownValueKeys = (placeholders: readonly string[]): string[] => {
  const keys = new Set(placeholders);
  if (placeholders.some(isGrossPart)) keys.add(GROSS_SALARY_KEY);
  return [...keys];
};

export const CATALOG_KEYS = new Set(CONTRACT_VARIABLE_CATALOG.map((v) => v.key));

export const isRequiredVariable = (key: string): boolean =>
  CONTRACT_VARIABLE_CATALOG.find((v) => v.key === key)?.required ?? false;

/**
 * A29 — is this one of the COMPANY's facts (`source: 'company'`, `company.name` included)? They are
 * never typed per person: «عقد جديد» and the candidate's and employee's paper values do not offer
 * them, and the resolver ignores an override of one.
 */
export const isCompanyFact = (key: string): boolean =>
  CONTRACT_VARIABLE_CATALOG.find((v) => v.key === key)?.source === 'company';
