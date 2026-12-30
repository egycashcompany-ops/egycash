// Exit + Rehire personnel actions (frozen design §8). Exit: typed (resignation / termination /
// end of contract / retirement / death), reason required for termination, an EXPLICIT
// rehire-eligibility decision, automatic login suspension (D3 — stated, not optional), and a
// direct-reports decision when the employee manages others (F1). Rehire: same employee number
// and file — terms from an accepted offer (returning through a fresh recruitment cycle) or
// entered directly; requires employee.rehireOverride when the exit said not eligible (D2).
// «تعديل انتهاء الخدمة» corrects an exit already recorded: its type, its last day and its reason.
import { useState } from 'react';
import {
  cairoYmd,
  EMPLOYEE_EXIT_TYPES,
  type EmployeeDto,
  type EmployeeExitType,
  type EmploymentType,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../../../platform/localization/useT';
import { useCan } from '../../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../../store';
import { Field, Checkbox, Input, Select, Textarea } from '../../../../../../shared/ui/form';
import { SearchableSelect } from '../../../../../../shared/ui/SearchableSelect';
import { MoneyInput } from '../../../../../../shared/ui/MoneyInput';
import { toast } from '../../../../../../shared/ui/toast/toast-store';
import { formatDate, localized, orgUnitLabel } from '../../../../../../shared/lib/format';
import {
  useBranchOptions,
  useDepartmentOptions,
  useJobTitleReferenceOptions,
  useSectionOptions,
} from '../../../../../organization/shared/references';
import { OfferPicker } from '../OfferPicker';
import { useCorrectExit, useExitAction, useRehireAction } from '../../api/employee-queries';
import { jobTitlesPlacedFirst } from '../../lib/placement-filters';
import { ActionDialog, useActionCommonFields } from './ActionDialog';
import { useReportsQuestion } from './ReportsQuestion';

interface DialogProps {
  employee: EmployeeDto;
  open: boolean;
  onClose: () => void;
}

const ExitTypeField = ({
  value,
  onChange,
}: {
  value: EmployeeExitType;
  onChange: (type: EmployeeExitType) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Field label={t('employees.actions.exit.type')} required>
      <Select value={value} onChange={(e) => onChange(e.target.value as EmployeeExitType)}>
        {EMPLOYEE_EXIT_TYPES.map((x) => (
          <option key={x} value={x}>
            {t(`employees.exitType.${x}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
};

const ExitReasonField = ({
  type,
  value,
  onChange,
}: {
  type: EmployeeExitType;
  value: string;
  onChange: (reason: string) => void;
}): JSX.Element => {
  const t = useT();
  const required = type === 'termination';
  return (
    <Field
      label={t('employees.actions.reason')}
      required={required}
      hint={required ? undefined : t('offers.form.optional')}
    >
      <Textarea rows={2} maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
};

export const ExitDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const action = useExitAction(employee.id);
  const { fields, common } = useActionCommonFields(employee.id);
  const reports = useReportsQuestion(employee.id, { asks: open, move: null });
  const [type, setType] = useState<EmployeeExitType>('resignation');
  const [reason, setReason] = useState('');
  const [eligibleForRehire, setEligibleForRehire] = useState(true);

  const submit = async (): Promise<void> => {
    if (type === 'termination' && reason.trim() === '') {
      toast.error(t('employees.actions.reasonRequired'));
      return;
    }
    if (reports.problem !== null) {
      toast.error(t(reports.problem));
      return;
    }
    try {
      await action.mutateAsync({
        type,
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
        eligibleForRehire,
        ...(reports.decision === undefined || 'follow' in reports.decision
          ? {}
          : { reports: reports.decision }),
        version: employee.version,
        ...common,
      });
      toast.success(t('employees.actions.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={t('employees.actions.exit.title')}
      description={t('employees.actions.exit.loginNote')}
      submitting={action.isPending}
      // The exit TYPE is chosen inside this dialog, so the warning follows the current pick —
      // though every exit type writes the same fields, so in practice it never changes.
      overlap={{ employeeId: employee.id, type }}
      danger
      onSubmit={() => void submit()}
    >
      <ExitTypeField value={type} onChange={setType} />
      <ExitReasonField type={type} value={reason} onChange={setReason} />
      <Checkbox
        checked={eligibleForRehire}
        onChange={(e) => setEligibleForRehire(e.target.checked)}
        label={t('employees.actions.exit.eligibleForRehire')}
      />

      {reports.panel}
      {fields}
    </ActionDialog>
  );
};

export const CorrectExitDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const action = useCorrectExit(employee.id);
  // As it was opened: saving over what somebody else changed since is refused, not sent as if read.
  const [{ exit, version }] = useState(employee);
  const recorded = {
    type: exit?.type ?? 'resignation',
    date: exit === null ? '' : cairoYmd(new Date(exit.effectiveDate)),
    reason: exit?.reason?.trim() ?? '',
  };
  const [type, setType] = useState<EmployeeExitType>(recorded.type);
  const [date, setDate] = useState(recorded.date);
  const [reason, setReason] = useState(recorded.reason);
  const today = cairoYmd(new Date());
  const hired = cairoYmd(new Date(employee.hiredAt));

  // The server refuses each of these; said here in words, before anything is sent.
  const problem = (): string | null => {
    if (date === '') return t('employees.actions.exitCorrection.dateRequired');
    if (date !== recorded.date && date > today) return t('employees.actions.exitCorrection.future');
    if (date !== recorded.date && date < hired) {
      return t('employees.actions.exitCorrection.beforeHire', {
        date: formatDate(employee.hiredAt, locale),
      });
    }
    if (type === 'termination' && reason.trim() === '') {
      return t('employees.actions.reasonRequired');
    }
    return type === recorded.type && date === recorded.date && reason.trim() === recorded.reason
      ? t('employees.actions.exitCorrection.same')
      : null;
  };

  const submit = async (): Promise<void> => {
    const refused = problem();
    if (refused !== null) {
      toast.error(refused);
      return;
    }
    try {
      await action.mutateAsync({
        type: 'exitCorrection',
        exitType: type,
        exitDate: new Date(date),
        exitReason: reason.trim() === '' ? null : reason.trim(),
        version,
      });
      toast.success(t('employees.actions.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={t('employees.actions.exitCorrection.title')}
      description={t('employees.actions.exitCorrection.body')}
      submitting={action.isPending}
      submitLabel={t('common.save')}
      onSubmit={() => void submit()}
      overlap={{ employeeId: employee.id, type: 'exitCorrection' }}
    >
      <ExitTypeField value={type} onChange={setType} />
      <Field label={t('employees.actions.exit.lastDay')} required>
        <Input
          type="date"
          min={hired}
          max={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <ExitReasonField type={type} value={reason} onChange={setReason} />
    </ActionDialog>
  );
};

export const RehireDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const can = useCan();
  const action = useRehireAction(employee.id);
  const { fields, common } = useActionCommonFields(employee.id);
  const [mode, setMode] = useState<'offer' | 'direct'>('direct');
  const [jobOfferId, setJobOfferId] = useState<{ id: string; code: string } | null>(null);
  const [reactivateLogin, setReactivateLogin] = useState(true);
  // Direct terms.
  const [branchId, setBranchId] = useState(employee.employment.branchId);
  const [departmentId, setDepartmentId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [jobTitleId, setJobTitleId] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('fullTime');
  const [probationMonths, setProbationMonths] = useState('3');
  const [startDate, setStartDate] = useState('');
  const [salary, setSalary] = useState('');
  const { data: branches = [] } = useBranchOptions(open);
  const { data: departments = [] } = useDepartmentOptions(branchId, open);
  const { data: sections = [] } = useSectionOptions(departmentId === '' ? undefined : departmentId, open);
  const { data: jobTitles = [] } = useJobTitleReferenceOptions(open);
  // The jobs placed under the chosen department or section first, the rest after under their own
  // heading — none hidden: where the structure puts a job does not gate a hire (ADR-038).
  const placedFirst = jobTitlesPlacedFirst(
    jobTitles,
    departments.find((d) => d.id === departmentId),
    sections.find((sec) => sec.id === sectionId),
  );
  const canComp = can('employee.manageCompensation');

  const submit = async (): Promise<void> => {
    try {
      if (mode === 'offer') {
        if (jobOfferId === null) {
          toast.error(t('employees.actions.rehire.offerRequired'));
          return;
        }
        await action.mutateAsync({
          type: 'rehire',
          jobOfferId: jobOfferId.id,
          reactivateLogin,
          version: employee.version,
          ...common,
        });
      } else {
        if (departmentId === '' || jobTitleId === '' || startDate === '') {
          toast.error(t('employees.actions.rehire.termsRequired'));
          return;
        }
        await action.mutateAsync({
          type: 'rehire',
          terms: {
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
          reactivateLogin,
          version: employee.version,
          ...common,
        });
      }
      toast.success(t('employees.actions.rehire.done'));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={t('employees.actions.rehire.title')}
      description={t('employees.actions.rehire.body', { number: employee.employeeNumber })}
      submitting={action.isPending}
      overlap={{ employeeId: employee.id, type: 'rehire' }}
      onSubmit={() => void submit()}
    >
      {employee.exit !== null && !employee.exit.eligibleForRehire && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {t('employees.actions.rehire.overrideWarning')}
        </p>
      )}
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" checked={mode === 'direct'} onChange={() => setMode('direct')} />
          {t('employees.actions.rehire.direct')}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={mode === 'offer'} onChange={() => setMode('offer')} />
          {t('employees.actions.rehire.fromOffer')}
        </label>
      </div>

      {mode === 'offer' ? (
        <div className="space-y-2">
          <OfferPicker onSelect={(o) => setJobOfferId({ id: o.id, code: o.code ?? o.id })} />
          {jobOfferId !== null && (
            <p className="text-sm">
              {t('employees.actions.rehire.pickedOffer')}{' '}
              <span className="font-mono text-xs" dir="ltr">{jobOfferId.code}</span>
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('employees.columns.branch')} required>
              <SearchableSelect
                value={branchId}
                onChange={(next) => {
                  if (next === branchId) return;
                  setBranchId(next);
                  setDepartmentId('');
                  setSectionId('');
                }}
                options={branches.map((b) => ({ value: b.id, label: localized(b.name, locale) }))}
                ariaLabel={t('employees.columns.branch')}
              />
            </Field>
            <Field label={t('offers.form.department')} required>
              <SearchableSelect
                value={departmentId}
                onChange={(next) => {
                  if (next === departmentId) return;
                  setDepartmentId(next);
                  setSectionId('');
                }}
                options={departments.map((d) => ({ value: d.id, label: orgUnitLabel(d, locale) }))}
                disabled={branchId === ''}
                ariaLabel={t('offers.form.department')}
              />
            </Field>
            <Field label={t('employees.actions.transfer.section')} hint={t('offers.form.optional')}>
              <SearchableSelect
                value={sectionId}
                onChange={setSectionId}
                options={sections.map((sec) => ({ value: sec.id, label: orgUnitLabel(sec, locale) }))}
                placeholder={t('employees.actions.transfer.noSection')}
                disabled={departmentId === ''}
                ariaLabel={t('employees.actions.transfer.section')}
              />
            </Field>
            <Field label={t('offers.form.jobTitle')} required>
              <SearchableSelect
                value={jobTitleId}
                onChange={setJobTitleId}
                options={placedFirst.jobs.map((jt) => ({ value: jt.id, label: localized(jt.name, locale) }))}
                optionHeading={(id) => (placedFirst.others.has(id) ? t('employees.jobTitles.others') : undefined)}
                ariaLabel={t('offers.form.jobTitle')}
              />
            </Field>
            <Field label={t('offers.form.employmentType')} required>
              <Select value={employmentType} onChange={(e) => setEmploymentType(e.target.value as EmploymentType)}>
                <option value="fullTime">{t('offers.employmentType.fullTime')}</option>
                <option value="partTime">{t('offers.employmentType.partTime')}</option>
                <option value="contract">{t('offers.employmentType.contract')}</option>
                <option value="temporary">{t('offers.employmentType.temporary')}</option>
              </Select>
            </Field>
            <Field label={t('offers.form.probation')} required>
              <Input type="number" min={0} max={24} value={probationMonths} onChange={(e) => setProbationMonths(e.target.value)} dir="ltr" />
            </Field>
            <Field label={t('offers.form.startDate')} required>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            {canComp && (
              <Field label={t('offers.form.salary')} hint={t('offers.form.optional')}>
                <MoneyInput value={salary} onChange={(next) => setSalary(next)} />
              </Field>
            )}
          </div>
        </>
      )}

      {employee.userId !== null && (
        <Checkbox
          checked={reactivateLogin}
          onChange={(e) => setReactivateLogin(e.target.checked)}
          label={t('employees.actions.rehire.reactivateLogin')}
        />
      )}
      {fields}
    </ActionDialog>
  );
};
