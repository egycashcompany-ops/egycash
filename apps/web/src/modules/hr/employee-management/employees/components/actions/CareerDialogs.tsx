// Career personnel actions (frozen design §8): Promotion, Transfer, Salary change, Manager
// change. Each dialog shows a from → to preview, submits through the permission-grouped
// endpoints, and supports effective dating. Salary fields render only for holders of
// `employee.manageCompensation`.
import { useState } from 'react';
import { type EmployeeDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../../platform/localization/useT';
import { useCan } from '../../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../../store';
import { Checkbox, Field, Input } from '../../../../../../shared/ui/form';
import { SearchableSelect } from '../../../../../../shared/ui/SearchableSelect';
import { MoneyInput } from '../../../../../../shared/ui/MoneyInput';
import { toast } from '../../../../../../shared/ui/toast/toast-store';
import { localized, orgUnitLabel } from '../../../../../../shared/lib/format';
import {
  useBranchOptions,
  useDepartmentOptions,
  useJobTitleReferenceOptions,
  useSectionOptions,
} from '../../../../../organization/shared/references';
import { useCompensationAction, useEmploymentAction } from '../../api/employee-queries';
import { jobTitlesPlacedFirst } from '../../lib/placement-filters';
import { DirectManager } from '../DirectManager';
import { ActionDialog, useActionCommonFields } from './ActionDialog';
import { EmployeeSearch, type PickedEmployee } from './EmployeeSearch';
import { useReportsQuestion } from './ReportsQuestion';

interface DialogProps {
  employee: EmployeeDto;
  open: boolean;
  onClose: () => void;
}

export const PromotionDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const can = useCan();
  const { data: jobTitles = [] } = useJobTitleReferenceOptions();
  const action = useEmploymentAction(employee.id);
  const { fields, common } = useActionCommonFields(employee.id);
  const [jobTitleId, setJobTitleId] = useState('');
  const [salary, setSalary] = useState('');
  const [reason, setReason] = useState('');
  const canComp = can('employee.manageCompensation');
  const reports = useReportsQuestion(employee.id, {
    asks: open && jobTitleId !== '',
    move: { type: 'promotion', jobTitleId },
  });

  const submit = async (): Promise<void> => {
    if (jobTitleId === '') {
      toast.error(t('employees.actions.promotion.titleRequired'));
      return;
    }
    if (reports.problem !== null) {
      toast.error(t(reports.problem));
      return;
    }
    try {
      await action.mutateAsync({
        type: 'promotion',
        jobTitleId,
        ...(canComp && salary.trim() !== ''
          ? { salary: { amount: Number(salary), currency: 'EGP' } }
          : {}),
        ...(reports.decision === undefined ? {} : { reports: reports.decision }),
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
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
      title={t('employees.actions.promotion.title')}
      overlap={{ employeeId: employee.id, type: 'promotion' }}
      submitting={action.isPending}
      onSubmit={() => void submit()}
    >
      <Field label={t('employees.actions.promotion.newTitle')} required>
        <SearchableSelect
          value={jobTitleId}
          onChange={setJobTitleId}
          options={jobTitles
            .filter((jt) => jt.id !== employee.employment.jobTitleId)
            .map((jt) => ({ value: jt.id, label: localized(jt.name, locale) }))}
          ariaLabel={t('employees.actions.promotion.newTitle')}
        />
      </Field>
      {reports.panel}
      {canComp && (
        <Field label={t('employees.actions.promotion.newSalary')} hint={t('offers.form.optional')}>
          <MoneyInput value={salary} onChange={(next) => setSalary(next)} />
        </Field>
      )}
      <Field label={t('employees.actions.reason')} hint={t('offers.form.optional')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </Field>
      {fields}
    </ActionDialog>
  );
};

export const TransferDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const action = useEmploymentAction(employee.id);
  const { fields, common } = useActionCommonFields(employee.id);
  const [branchId, setBranchId] = useState(employee.employment.branchId);
  const [departmentId, setDepartmentId] = useState(employee.employment.departmentId);
  const [sectionId, setSectionId] = useState(employee.employment.sectionId ?? '');
  // «إمكانية تعديل المسمي الوظيفي أيضاً» — the job held in the new placement; the current one
  // until HR picks another.
  const [jobTitleId, setJobTitleId] = useState(employee.employment.jobTitleId);
  const [reason, setReason] = useState('');
  const { data: branches = [] } = useBranchOptions();
  const { data: departments = [] } = useDepartmentOptions(branchId);
  const { data: sections = [] } = useSectionOptions(departmentId === '' ? undefined : departmentId);
  const { data: jobTitles = [] } = useJobTitleReferenceOptions();
  // The catalog offers active titles only. A title retired since the employee took it is still
  // the one they hold, so it stays on the list, by the name their record carries, instead of the
  // list showing its first title as if it were theirs.
  const heldTitleRetired = !jobTitles.some((jt) => jt.id === employee.employment.jobTitleId);
  // The jobs placed under the chosen department or section first, the rest after under their own
  // heading — none hidden: where the structure puts a job does not gate a move (ADR-038).
  const placedFirst = jobTitlesPlacedFirst(
    jobTitles,
    departments.find((d) => d.id === departmentId),
    sections.find((sec) => sec.id === sectionId),
  );
  const seconded =
    employee.placement.operatingBranch !== null &&
    employee.placement.operatingBranch.id !== employee.employment.branchId;

  const changedBranch = branchId !== employee.employment.branchId;
  const changedDept = departmentId !== employee.employment.departmentId;
  const changedSection = sectionId !== (employee.employment.sectionId ?? '');
  const changedJob = jobTitleId !== employee.employment.jobTitleId;
  const changed = changedBranch || changedDept || changedSection || changedJob;
  // What the transfer says of the new place, for the question and for the action itself. Each part is
  // named only when it changed: a branch left alone keeps a seconded person where they work.
  const placement = {
    ...(changedBranch ? { branchId } : {}),
    ...(changedDept || changedBranch ? { departmentId } : {}),
    ...(changedSection || changedDept || changedBranch ? { sectionId } : {}),
    ...(changedJob ? { jobTitleId } : {}),
  };
  const reports = useReportsQuestion(employee.id, {
    // A new branch empties the department until one is chosen.
    asks: open && changed && departmentId !== '',
    move: { type: 'transfer', ...placement },
  });

  const submit = async (): Promise<void> => {
    if (!changed) {
      toast.error(t('employees.actions.transfer.nothingChanged'));
      return;
    }
    if (reports.problem !== null) {
      toast.error(t(reports.problem));
      return;
    }
    try {
      await action.mutateAsync({
        type: 'transfer',
        ...placement,
        ...(placement.sectionId === '' ? { sectionId: null } : {}),
        ...(reports.decision === undefined ? {} : { reports: reports.decision }),
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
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
      title={t('employees.actions.transfer.title')}
      overlap={{ employeeId: employee.id, type: 'transfer' }}
      description={t('employees.actions.transfer.codeHint')}
      submitting={action.isPending}
      onSubmit={() => void submit()}
    >
      <Field
        label={t('employees.columns.branch')}
        required
        // A seconded person's operating branch follows a new appointment branch (the API does it).
        {...(seconded && branchId !== employee.employment.branchId
          ? { warning: t('employees.actions.transfer.endsSecondment') }
          : {})}
      >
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
      <Field label={t('offers.form.jobTitle')} required hint={t('employees.actions.transfer.jobTitleHint')}>
        <SearchableSelect
          value={jobTitleId}
          onChange={setJobTitleId}
          options={[
            // A retired title the employee still holds stays theirs to keep.
            ...(heldTitleRetired
              ? [
                  {
                    value: employee.employment.jobTitleId,
                    label: employee.placement.jobTitle === null ? '—' : localized(employee.placement.jobTitle.name, locale),
                  },
                ]
              : []),
            ...placedFirst.jobs.map((jt) => ({ value: jt.id, label: localized(jt.name, locale) })),
          ]}
          optionHeading={(id) => (placedFirst.others.has(id) ? t('employees.jobTitles.others') : undefined)}
          ariaLabel={t('offers.form.jobTitle')}
        />
      </Field>
      {reports.panel}
      <Field label={t('employees.actions.reason')} hint={t('offers.form.optional')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </Field>
      {fields}
    </ActionDialog>
  );
};

export const SalaryChangeDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const action = useCompensationAction(employee.id);
  const { fields, common } = useActionCommonFields(employee.id);
  const [salary, setSalary] = useState(String(employee.employment.salary?.amount ?? ''));
  const [reason, setReason] = useState('');

  const submit = async (): Promise<void> => {
    if (salary.trim() === '' || Number.isNaN(Number(salary))) {
      toast.error(t('employees.actions.salary.amountRequired'));
      return;
    }
    try {
      await action.mutateAsync({
        type: 'salaryChange',
        salary: { amount: Number(salary), currency: employee.employment.salary?.currency ?? 'EGP' },
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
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
      title={t('employees.actions.salary.title')}
      overlap={{ employeeId: employee.id, type: 'salaryChange' }}
      submitting={action.isPending}
      onSubmit={() => void submit()}
    >
      <Field label={t('employees.actions.salary.current')}>
        <p className="text-sm text-slate-500" dir="ltr">
          {employee.compensationVisible
            ? (employee.employment.salary?.amount ?? '—')
            : t('employees.compensation.hidden')}
        </p>
      </Field>
      <Field label={t('employees.actions.salary.new')} required>
        <MoneyInput value={salary} onChange={(next) => setSalary(next)} />
      </Field>
      <Field label={t('employees.actions.reason')} hint={t('offers.form.optional')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </Field>
      {fields}
    </ActionDialog>
  );
};

/**
 * «تغيير المدير»: one employee named as this person's manager, whatever the org chart says
 * («تبعية خاصة»), or back to the chart. Any employee may be named, with an account or without.
 */
export const ManagerChangeDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const action = useEmploymentAction(employee.id);
  const { fields, common } = useActionCommonFields(employee.id);
  const personal = employee.reporting?.source === 'personal';
  const [named, setNamed] = useState<PickedEmployee | null>(null);
  const [toChart, setToChart] = useState(false);

  const submit = async (): Promise<void> => {
    if (named === null && !toChart) {
      toast.error(t('employees.actions.manager.required'));
      return;
    }
    try {
      await action.mutateAsync({
        type: 'managerChange',
        managerEmployeeId: toChart ? null : (named?.id ?? null),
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
      title={t('employees.actions.manager.title')}
      overlap={{ employeeId: employee.id, type: 'managerChange' }}
      description={t('employees.actions.manager.hint')}
      submitting={action.isPending}
      onSubmit={() => void submit()}
    >
      <Field label={t('employees.actions.manager.current')}>
        <div className="text-sm text-slate-500 dark:text-slate-400">
          {employee.reporting === null ? '—' : <DirectManager reporting={employee.reporting} />}
        </div>
      </Field>
      {!toChart && (
        <Field label={t('employees.actions.manager.new')} required>
          <EmployeeSearch
            value={named}
            onChange={setNamed}
            exclude={employee.id}
            label={t('employees.reports.search')}
          />
        </Field>
      )}
      {(personal || employee.employment.managerId !== null) && (
        <Checkbox
          checked={toChart}
          onChange={(e) => setToChart(e.target.checked)}
          label={t('employees.actions.manager.toChart')}
        />
      )}
      {fields}
    </ActionDialog>
  );
};

/** The picker's value for «the appointment branch» — never an id, so it cannot collide with one. */
const SAME_AS_APPOINTMENT = 'appointment';

/**
 * «تغيير فرع التشغيل»: the branch the employee works at, apart from the one they are appointed to.
 * The appointment branch, the code and the number stay; choosing the appointment branch again ends
 * the secondment (the API takes null for it).
 */
export const OperatingBranchDialog = ({ employee, open, onClose }: DialogProps): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const action = useEmploymentAction(employee.id);
  const { effectiveDate, fields, common } = useActionCommonFields(employee.id);
  const appointment = employee.employment.branchId;
  const current = employee.placement.operatingBranch?.id ?? appointment;
  const [choice, setChoice] = useState(current === appointment ? SAME_AS_APPOINTMENT : current);
  const [reason, setReason] = useState('');
  const { data: branches = [] } = useBranchOptions();
  const appointmentName =
    employee.placement.branch === null ? '—' : localized(employee.placement.branch.name, locale);
  // A branch closed since the secondment began is still where the person works: it stays on the
  // list by the name their record carries, as a retired job title does in the transfer.
  const currentClosed = current !== appointment && !branches.some((b) => b.id === current);

  const target = choice === SAME_AS_APPOINTMENT ? null : choice;
  const reports = useReportsQuestion(employee.id, {
    asks: open && (target ?? appointment) !== current,
    move: { type: 'operatingBranchChange', operatingBranchId: target ?? '' },
  });

  const submit = async (): Promise<void> => {
    // Only today's branch is known here: a dated change is checked against its own day when it applies.
    if (effectiveDate === '' && (target ?? appointment) === current) {
      toast.error(t('employees.actions.operatingBranch.nothingChanged'));
      return;
    }
    if (reports.problem !== null) {
      toast.error(t(reports.problem));
      return;
    }
    try {
      await action.mutateAsync({
        type: 'operatingBranchChange',
        operatingBranchId: target,
        ...(reports.decision === undefined ? {} : { reports: reports.decision }),
        ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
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
      title={t('employees.actions.operatingBranch.title')}
      overlap={{ employeeId: employee.id, type: 'operatingBranchChange' }}
      description={t('employees.actions.operatingBranch.hint')}
      submitting={action.isPending}
      onSubmit={() => void submit()}
    >
      <Field label={t('employees.actions.operatingBranch.current')}>
        <p className="text-sm text-slate-500">
          {current === appointment || employee.placement.operatingBranch === null
            ? t('employees.actions.operatingBranch.same', { branch: appointmentName })
            : localized(employee.placement.operatingBranch.name, locale)}
        </p>
      </Field>
      <Field label={t('employees.actions.operatingBranch.new')} required>
        <SearchableSelect
          value={choice}
          onChange={setChoice}
          options={[
            {
              value: SAME_AS_APPOINTMENT,
              label: t('employees.actions.operatingBranch.same', { branch: appointmentName }),
            },
            ...(currentClosed && employee.placement.operatingBranch !== null
              ? [{ value: current, label: localized(employee.placement.operatingBranch.name, locale) }]
              : []),
            ...branches
              .filter((b) => b.id !== appointment)
              .map((b) => ({ value: b.id, label: localized(b.name, locale) })),
          ]}
          ariaLabel={t('employees.actions.operatingBranch.new')}
        />
      </Field>
      {reports.panel}
      <Field label={t('employees.actions.reason')} hint={t('offers.form.optional')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </Field>
      {fields}
    </ActionDialog>
  );
};
