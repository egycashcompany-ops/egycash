// Direct Employee Registration (frozen design D4) — onboard the existing workforce or a walk-in
// hire WITHOUT a recruitment pipeline. Reuses the shared national-id OCR binding (capture →
// review → populate) and the same identity/contact shapes the applicant form uses; employment
// terms are entered directly. Tenured staff may enter straight at `active`; new hires default
// to probation-first (D1). The server runs the national-id person guard (an exited match must
// be REHIRED on the same employee number).
//
// THE CODE COMES FIRST — «عايز أول حاجة قبل الاسم الكامل (عربي) تبقي كود الموظف». HR types it; the
// last code issued is stated under the box («xxx2862», the number without its branch); its first
// three digits ARE the branch, so the branch is read off the code rather than picked, and the
// department and section lists narrow to that branch. A job title, once picked, fills in the
// department and section most of that branch's people with the title sit in.
//
// THE DEPARTMENT, THE SECTION AND THE JOB ARE TYPED INTO — «عايز الإدارة والمسمي الوظيفي والقسم يكون
// قابل للبحث فى الأختيارات من خلال Input ميبقاش فقط Selection من Dropdown». A box filters as it is
// typed into; the job list keeps the branch's own titles first, as the old list's groups did.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  EMPLOYEE_CODE_PATTERN,
  maskEmployeeCodeBranch,
  type CredentialsDeliveryResultDto,
  type DirectRegisterEmployee,
  type EmploymentType,
  type Locale,
  type MaritalStatus,
  parseNationalId,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useCan } from '../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../store';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { Button } from '../../../../../shared/ui/Button';
import { Combobox } from '../../../../../shared/ui/Combobox';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Field, Input, Select } from '../../../../../shared/ui/form';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { localized, orgUnitLabel } from '../../../../../shared/lib/format';
import { ApplicantNationalIdOcr } from '../../../recruitment/applicants/components/ApplicantNationalIdOcr';
import {
  useBranchOptions,
  useDepartmentOptions,
  useJobTitleReferenceOptions,
  useSectionOptions,
} from '../../../../organization/shared/references';
import {
  useEmployeeCodeCheck,
  useJobTitlePlacements,
  useLastEmployeeCode,
  useRegisterEmployeeDirect,
  useRehireCheck,
} from '../api/employee-queries';
import { ExternalEmployeeDialog } from '../components/ExternalEmployeeDialog';
import { SalaryCard } from '../components/SalaryCard';
import {
  branchOfCode,
  idsMatching,
  orderTitlesForBranch,
  placementForTitle,
} from '../lib/register-code';
import { jobTitlesPlacedFirst } from '../lib/placement-filters';
import { DELIVERY_CHANNEL_LABEL_KEYS } from '../lib/delivery-channel';

const MARITAL: MaritalStatus[] = ['single', 'married', 'divorced', 'widowed'];
const EMPLOYMENT_TYPES: EmploymentType[] = ['fullTime', 'partTime', 'contract', 'temporary'];

export const DirectRegisterPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const can = useCan();
  const register = useRegisterEmployeeDirect();

  // Identity + contact.
  // «موظف خارجى» — a person the company did not hire, registered in four boxes of their own.
  const [externalOpen, setExternalOpen] = useState(false);
  const [credentials, setCredentials] = useState<{
    id: string;
    username: string;
    delivery: CredentialsDeliveryResultDto[];
  } | null>(null);
  const [fullNameAr, setFullNameAr] = useState('');
  const [fullNameEn, setFullNameEn] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [maritalStatus, setMaritalStatus] = useState('');
  const [religion, setReligion] = useState('');
  const [nationalIdExpiry, setNationalIdExpiry] = useState('');
  const [dependents, setDependents] = useState('');
  const [primaryPhone, setPrimaryPhone] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [email, setEmail] = useState('');
  const [insuranceNumber, setInsuranceNumber] = useState('');
  // The Employee Code, typed — and the branch it names.
  const [code, setCode] = useState('');
  // Employment terms.
  const [departmentId, setDepartmentId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [jobTitleId, setJobTitleId] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('fullTime');
  const [probationMonths, setProbationMonths] = useState('3');
  const [startDate, setStartDate] = useState('');
  const [hiringDate, setHiringDate] = useState('');
  const [salary, setSalary] = useState('');
  const [entryStatus, setEntryStatus] = useState<'probation' | 'active'>('probation');

  const { data: branches = [] } = useBranchOptions();
  // «أول لما أكتب الكود تعرف على طول الفرع بتاعه»: the first three digits are a branch's code.
  const codeBranch = branchOfCode(code, branches);
  const branchId = codeBranch?.id ?? '';
  // Another branch read off the code: what was picked under the old one does not belong to it.
  const [placedIn, setPlacedIn] = useState(branchId);
  if (placedIn !== branchId) {
    setPlacedIn(branchId);
    setDepartmentId('');
    setSectionId('');
  }
  const lastCode = useLastEmployeeCode();
  const codeShaped = EMPLOYEE_CODE_PATTERN.test(code);
  const codeCheck = useEmployeeCodeCheck(code);
  const checked = codeShaped && codeCheck.data?.code === code ? codeCheck.data : undefined;
  const codeError =
    code.length >= 3 && codeBranch === undefined && branches.length > 0
      ? t('employees.register.codeNoBranch', { prefix: code.slice(0, 3) })
      : checked?.takenBy != null
        ? t('employees.register.codeTaken', { code: checked.takenBy })
        : undefined;
  const codeHint = [
    lastCode.data?.code != null
      ? t('employees.register.lastCode', { code: maskEmployeeCodeBranch(lastCode.data.code) })
      : null,
    codeBranch === undefined ? null : t('employees.register.codeBranch', { branch: localized(codeBranch.name, locale) }),
  ]
    .filter((line): line is string => line !== null)
    .join(' · ');

  const departmentsQuery = useDepartmentOptions(branchId === '' ? undefined : branchId);
  const sectionsQuery = useSectionOptions(departmentId === '' ? undefined : departmentId);
  const jobTitlesQuery = useJobTitleReferenceOptions();
  const departments = departmentsQuery.data ?? [];
  const sections = sectionsQuery.data ?? [];
  const jobTitles = jobTitlesQuery.data ?? [];
  // Where each job title's people already sit in this branch — job titles belong to no department,
  // so this is read off the employees, and only ever pre-fills what HR may still change.
  const { data: placements = [] } = useJobTitlePlacements(branchId);
  const { here: titlesHere, elsewhere: titlesElsewhere } = orderTitlesForBranch(jobTitles, placements);
  // Once a department is chosen, the jobs placed under it (or under its chosen section) come first
  // and the rest follow under their own heading — none hidden (ADR-038). Each part keeps the
  // branch's own order above.
  const placedFirst = jobTitlesPlacedFirst(
    [...titlesHere, ...titlesElsewhere],
    departments.find((d) => d.id === departmentId),
    sections.find((sec) => sec.id === sectionId),
  );
  // The boxes commit ids and read as names; «…» while the catalog that names one is still loading.
  // What is typed is matched against the name alone (`idsMatching`).
  const [departmentTyped, setDepartmentTyped] = useState('');
  const [sectionTyped, setSectionTyped] = useState('');
  const [jobTitleTyped, setJobTitleTyped] = useState('');
  const departmentLabel = (d: (typeof departments)[number]): string => orgUnitLabel(d, locale);
  const sectionLabel = (sec: (typeof sections)[number]): string => orgUnitLabel(sec, locale);
  const jobTitleLabel = (jt: (typeof jobTitles)[number]): string => localized(jt.name, locale);
  const nameIn =
    <T extends { id: string }>(items: readonly T[], label: (item: T) => string) =>
    (id: string): string => {
      const item = items.find((x) => x.id === id);
      return item === undefined ? '…' : label(item);
    };
  const pickJobTitle = (id: string): void => {
    setJobTitleId(id);
    const placed = placementForTitle(id, placements, departments);
    if (placed === null) return;
    setDepartmentId(placed.departmentId);
    setSectionId(placed.sectionId);
  };
  const canComp = can('employee.manageCompensation');

  // Rehire guard preview (F2): an exited match must be rehired, not re-registered.
  const rehireMatch = useRehireCheck(nationalId);

  const submit = async (): Promise<void> => {
    // The code is the first thing on the form and the first thing checked: a code that names no
    // branch, or whose number somebody already holds, is refused here rather than by the server.
    if (!codeShaped || codeBranch === undefined || checked === undefined || checked.takenBy !== null) {
      toast.error(t('employees.register.codeRequired'));
      return;
    }
    // The National ID is required to create an employee, so it is guarded here with the other
    // two: reaching the server to be told would cost a round-trip and land the message on the
    // form rather than the field.
    if (
      fullNameAr.trim().length < 2 ||
      primaryPhone.trim() === '' ||
      parseNationalId(nationalId.trim()) === null
    ) {
      toast.error(t('employees.register.identityRequired'));
      return;
    }
    if (branchId === '' || departmentId === '' || jobTitleId === '' || startDate === '') {
      toast.error(t('employees.register.employmentRequired'));
      return;
    }
    const body: DirectRegisterEmployee = {
      personal: {
        identity: {
          fullNameAr: fullNameAr.trim(),
          ...(fullNameEn.trim() === '' ? {} : { fullNameEn: fullNameEn.trim() }),
          // Sent even when blank, so a missing one is reported against THIS field rather than as
          // a form-level "Required" with nothing to attach it to. `NationalIdSchema` trims and
          // folds Arabic-Indic digits, so whitespace is rejected by the same rule as a bad number.
          nationalId: nationalId.trim(),
          nationality: 'Egyptian',
          ...(maritalStatus === '' ? {} : { maritalStatus: maritalStatus as MaritalStatus }),
          ...(religion.trim() === '' ? {} : { religion: religion.trim() }),
          ...(nationalIdExpiry === '' ? {} : { nationalIdExpiry: new Date(nationalIdExpiry) }),
          ...(dependents === '' ? {} : { dependentsCount: Number(dependents) }),
        },
        contact: {
          primaryPhone: primaryPhone.trim(),
          ...(secondaryPhone.trim() === '' ? {} : { secondaryPhone: secondaryPhone.trim() }),
          ...(email.trim() === '' ? {} : { email: email.trim() }),
        },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId,
        departmentId,
        sectionId: sectionId === '' ? null : sectionId,
        branchId,
        managerId: null,
        employmentType,
        salary: canComp && salary.trim() !== '' ? { amount: Number(salary), currency: 'EGP' } : null,
        allowances: [],
        benefits: [],
        probationMonths: Number(probationMonths) || 0,
        startDate: new Date(startDate),
      },
      ...(hiringDate === '' ? {} : { hiringDate: new Date(hiringDate) }),
      ...(insuranceNumber.trim() === '' ? {} : { insurance: { insuranceNumber: insuranceNumber.trim() } }),
      entryStatus,
      code,
    };
    try {
      const created = await register.mutateAsync(body);
      toast.success(t('employees.register.done', { code: created.code }));
      if (created.provisionedLogin !== null) {
        // §12 R3: credentials were DELIVERED to the employee — show the per-channel outcome.
        setCredentials({ id: created.id, ...created.provisionedLogin });
        return;
      }
      navigate(`/employees/${created.id}`);
    } catch {
      // surfaced globally
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('employees.register.title')}
        breadcrumbs={[
          { label: t('employees.module.title'), to: '/employees' },
          { label: t('employees.register.title') },
        ]}
        actions={
          <Button size="sm" variant="secondary" onClick={() => setExternalOpen(true)}>
            {t('employees.external.title')}
          </Button>
        }
      />

      <ExternalEmployeeDialog
        open={externalOpen}
        onClose={() => setExternalOpen(false)}
        onRegistered={(employee) => navigate(`/employees/${employee.id}`)}
      />

      <div className="space-y-4">
        <Card>
          <CardHeader title={t('employees.register.ocrTitle')} />
          <CardBody>
            <ApplicantNationalIdOcr
              onConfirm={(d) => {
                setFullNameAr(d.fullNameAr);
                setFullNameEn(d.fullNameEn);
                setNationalId(d.nationalId);
                if (d.maritalStatus !== '') setMaritalStatus(d.maritalStatus);
                setReligion(d.religion);
                setNationalIdExpiry(d.nationalIdExpiry);
              }}
            />
          </CardBody>
        </Card>

        {rehireMatch.data != null && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {rehireMatch.data.status === 'exited'
              ? t('employees.register.rehireMatch', { code: rehireMatch.data.code })
              : t('employees.register.employedMatch', { code: rehireMatch.data.code })}
            {rehireMatch.data.status === 'exited' && (
              <Button
                size="sm"
                variant="secondary"
                className="ms-3"
                onClick={() => navigate(`/employees/${rehireMatch.data?.employeeId ?? ''}`)}
              >
                {t('employees.register.openProfile')}
              </Button>
            )}
          </div>
        )}

        <Card>
          <CardHeader title={t('employees.personal.identity')} />
          <CardBody>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field
                label={t('employees.register.code')}
                required
                hint={codeHint === '' ? undefined : codeHint}
                error={codeError}
              >
                <Input
                  rule="integer"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={12}
                  data-register-code="true"
                />
              </Field>
              <Field label={t('applicants.form.fullNameAr')} required>
                <Input value={fullNameAr} onChange={(e) => setFullNameAr(e.target.value)} maxLength={200} />
              </Field>
              <Field label={t('applicants.form.fullNameEn')}>
                <Input value={fullNameEn} onChange={(e) => setFullNameEn(e.target.value)} maxLength={200} dir="ltr" />
              </Field>
              <Field label={t('applicants.form.nationalId')} required>
                <Input value={nationalId} onChange={(e) => setNationalId(e.target.value)} maxLength={14} dir="ltr" />
              </Field>
              <Field label={t('applicants.form.maritalStatus')}>
                <Select value={maritalStatus} onChange={(e) => setMaritalStatus(e.target.value)}>
                  <option value="">—</option>
                  {MARITAL.map((m) => (
                    <option key={m} value={m}>
                      {t(`applicants.marital.${m}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('applicants.form.religion')}>
                <Input value={religion} onChange={(e) => setReligion(e.target.value)} maxLength={100} />
              </Field>
              <Field label={t('applicants.form.nationalIdExpiry')}>
                <Input type="date" value={nationalIdExpiry} onChange={(e) => setNationalIdExpiry(e.target.value)} />
              </Field>
              <Field label={t('applicants.form.dependents')}>
                <Input type="number" min={0} max={50} value={dependents} onChange={(e) => setDependents(e.target.value)} dir="ltr" />
              </Field>
              <Field label={t('applicants.form.primaryPhone')} required>
                <Input value={primaryPhone} onChange={(e) => setPrimaryPhone(e.target.value)} dir="ltr" maxLength={30} />
              </Field>
              <Field label={t('applicants.form.secondaryPhone')}>
                <Input value={secondaryPhone} onChange={(e) => setSecondaryPhone(e.target.value)} dir="ltr" maxLength={30} />
              </Field>
              <Field label={t('applicants.form.email')}>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" maxLength={200} />
              </Field>
              <Field label={t('employees.insurance.number')}>
                <Input
                  rule="integer"
                  value={insuranceNumber}
                  onChange={(e) => setInsuranceNumber(e.target.value)}
                  maxLength={32}
                  data-insurance-number="true"
                />
              </Field>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('employees.detail.employment')} />
          <CardBody>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Read off the code, never picked: the code's first three digits ARE the branch. */}
              <Field label={t('offers.form.branch')} required hint={t('employees.register.branchFromCode')}>
                <Select value={branchId} disabled>
                  <option value="">{t('employees.register.typeCodeFirst')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {localized(b.name, locale)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('offers.form.department')} required>
                <Combobox
                  value={departmentId}
                  options={idsMatching(departments, departmentLabel, departmentTyped)}
                  optionLabel={nameIn(departments, departmentLabel)}
                  onSearch={setDepartmentTyped}
                  disabled={branchId === ''}
                  onChange={(id) => {
                    setDepartmentTyped('');
                    // The box reports a re-pick of the department already held, as a native list
                    // did not; only a real change throws the section under it away.
                    if (id === departmentId) return;
                    setDepartmentId(id);
                    setSectionId('');
                  }}
                  placeholder={branchId === '' ? t('employees.register.typeCodeFirst') : t('common.select')}
                  emptyText={t(departmentsQuery.isLoading ? 'common.loading' : 'common.noResults')}
                  clearLabel={t('common.clear')}
                  ariaLabel={t('offers.form.department')}
                />
              </Field>
              <Field label={t('employees.actions.transfer.section')}>
                {/* Empty is a real answer here — a department-level placement — so it reads as one. */}
                <Combobox
                  value={sectionId}
                  options={idsMatching(sections, sectionLabel, sectionTyped)}
                  optionLabel={nameIn(sections, sectionLabel)}
                  onSearch={setSectionTyped}
                  disabled={departmentId === ''}
                  onChange={(id) => {
                    setSectionTyped('');
                    setSectionId(id);
                  }}
                  placeholder={t('employees.actions.transfer.noSection')}
                  emptyText={t(sectionsQuery.isLoading ? 'common.loading' : 'common.noResults')}
                  clearLabel={t('common.clear')}
                  ariaLabel={t('employees.actions.transfer.section')}
                />
              </Field>
              {/* The titles this branch already has people in come first, most-held first, and the
                  hint says so — unless a department is chosen, when its placed jobs lead and the
                  others go under their own heading. */}
              <Field
                label={t('offers.form.jobTitle')}
                required
                hint={
                  titlesHere.length > 0 && placedFirst.others.size === 0
                    ? t('employees.register.titlesHereFirst')
                    : undefined
                }
              >
                <Combobox
                  value={jobTitleId}
                  options={idsMatching(placedFirst.jobs, jobTitleLabel, jobTitleTyped)}
                  optionLabel={nameIn(jobTitles, jobTitleLabel)}
                  optionHeading={(id) => (placedFirst.others.has(id) ? t('employees.jobTitles.others') : undefined)}
                  onSearch={setJobTitleTyped}
                  disabled={branchId === ''}
                  onChange={(id) => {
                    setJobTitleTyped('');
                    // A re-pick of the job already held must not put back the department and
                    // section it once filled in over what HR has changed since.
                    if (id !== jobTitleId) pickJobTitle(id);
                  }}
                  placeholder={branchId === '' ? t('employees.register.typeCodeFirst') : t('common.select')}
                  emptyText={t(jobTitlesQuery.isLoading ? 'common.loading' : 'common.noResults')}
                  clearLabel={t('common.clear')}
                  ariaLabel={t('offers.form.jobTitle')}
                />
              </Field>
              <Field label={t('offers.form.employmentType')} required>
                <Select value={employmentType} onChange={(e) => setEmploymentType(e.target.value as EmploymentType)}>
                  {EMPLOYMENT_TYPES.map((et) => (
                    <option key={et} value={et}>
                      {t(`offers.employmentType.${et}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('offers.form.probation')} required>
                <Input type="number" min={0} max={24} value={probationMonths} onChange={(e) => setProbationMonths(e.target.value)} dir="ltr" />
              </Field>
              <Field label={t('offers.form.startDate')} required>
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label={t('employees.register.hiringDate')} hint={t('employees.register.hiringDateHint')}>
                <Input type="date" value={hiringDate} onChange={(e) => setHiringDate(e.target.value)} />
              </Field>
              <Field label={t('employees.register.entryStatus')} hint={t('employees.register.entryStatusHint')}>
                <Select value={entryStatus} onChange={(e) => setEntryStatus(e.target.value as 'probation' | 'active')}>
                  <option value="probation">{t('employees.status.probation')}</option>
                  <option value="active">{t('employees.status.active')}</option>
                </Select>
              </Field>
            </div>
          </CardBody>
        </Card>

        {/* «اعملها سكشن لوحدها» — the salary is its own section, after the employment terms. */}
        {canComp && <SalaryCard value={salary} onChange={setSalary} />}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => navigate('/employees')}>
            {t('common.cancel')}
          </Button>
          <Button loading={register.isPending} onClick={() => void submit()}>
            {t('employees.register.submit')}
          </Button>
        </div>
      </div>
      {credentials !== null && (
        <Dialog
          open
          onClose={() => navigate(`/employees/${credentials.id}`)}
          title={t('employees.register.credentialsTitle')}
          description={t('employees.register.credentialsHint')}
        >
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-400">{t('employees.account.username')}</dt>
              <dd className="mt-1 select-all font-mono" dir="ltr">{credentials.username}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">{t('employees.account.deliveryTitle')}</dt>
              <dd className="mt-1">
                <ul className="space-y-0.5">
                  {credentials.delivery.map((d) => (
                    <li key={d.channel}>
                      {t(DELIVERY_CHANNEL_LABEL_KEYS[d.channel])}
                      {': '}
                      {d.ok
                        ? t('employees.account.deliverySent')
                        : (d.detail ?? t('employees.account.deliveryFailed'))}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
          <div className="mt-5 flex justify-end">
            <Button onClick={() => navigate(`/employees/${credentials.id}`)}>
              {t('common.continue')}
            </Button>
          </div>
        </Dialog>
      )}
    </PageContainer>
  );
};
