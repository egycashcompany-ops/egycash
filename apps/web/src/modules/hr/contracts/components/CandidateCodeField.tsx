// «كود الموظف» on «عقد جديد» — typed, as «تسجيل موظف» asks for it: the last code issued is stated
// under the box («xxx3069»), and a code that names another branch or is already held says so as it is
// typed. Saved when the box is left. Left empty, the first print takes the next code.
//
// The first three digits are the hiring branch's code, so they stand beside the box and only the
// number after them is typed.
import { useEffect, useState } from 'react';
import {
  EMPLOYEE_CODE_PATTERN,
  employeeCodeBranchPrefix,
  maskEmployeeCodeBranch,
  type CandidateDraftDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Field, Input } from '../../../../shared/ui/form';
import { localized } from '../../../../shared/lib/format';
import { useCandidateCodeCheck, useContractLastEmployeeCode } from '../api/contract-queries';

/** Pure: the digits the branch gives, or none when its code is not three digits. */
export const fixedPrefix = (branchCode: string): string => (/^\d{3}$/.test(branchCode) ? branchCode : '');

/** Pure: the whole code for what is in the box. A whole code typed or pasted there counts once. */
export const codeFromBox = (prefix: string, typed: string): string => {
  if (typed === '') return '';
  const whole = prefix !== '' && typed.startsWith(prefix) && EMPLOYEE_CODE_PATTERN.test(typed);
  return whole ? typed : `${prefix}${typed}`;
};

export const CandidateCodeField = ({
  offerId,
  draft,
  disabled,
  onType,
  onSave,
}: {
  offerId: string;
  draft: CandidateDraftDto;
  disabled: boolean;
  /** Every keystroke, so the page never prints or hires under a code that is not the one shown. */
  onType: (code: string) => void;
  onSave: (code: string | null) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const saved = draft.employeeCode ?? '';
  const [code, setCode] = useState(saved);
  const [left, setLeft] = useState(false);

  // The first print fills an empty box with the code it took.
  useEffect(() => {
    setCode(saved);
    onType(saved);
  }, [saved]);

  // A hired candidate's code is settled: it is shown as issued, even if the branch's code changed.
  const prefix = disabled ? employeeCodeBranchPrefix(saved) : fixedPrefix(draft.branch.code);
  const shaped = EMPLOYEE_CODE_PATTERN.test(code);
  const changed = code !== saved;
  const lastCode = useContractLastEmployeeCode().data?.code ?? null;
  const check = useCandidateCodeCheck(offerId, !disabled && changed ? code : '');
  const use = check.data?.code === code ? check.data : undefined;
  const branch = localized(draft.branch.name, locale);
  const wrongBranch = code.length >= 3 && employeeCodeBranchPrefix(code) !== draft.branch.code;

  const error = !changed
    ? undefined
    : wrongBranch
      ? t('contracts.candidate.codeWrongBranch', { prefix: draft.branch.code, branch })
      : use != null && use.takenBy !== null
        ? t('employees.register.codeTaken', { code: use.takenBy })
        : use?.keptForAnother === true
          ? t('contracts.candidate.codeKept')
          : left && code !== '' && !shaped
            ? t('contracts.candidate.codeShape')
            : undefined;

  const hint = [
    lastCode === null
      ? null
      : t('employees.register.lastCode', { code: maskEmployeeCodeBranch(lastCode) }),
    t('contracts.candidate.codeStartsWith', { prefix: draft.branch.code, branch }),
    code === '' ? t('contracts.candidate.codeAtPrint') : null,
  ]
    .filter((part) => part !== null)
    .join(' · ');

  return (
    <Field label={t('contracts.candidate.employeeCode')} hint={disabled ? undefined : hint} error={error}>
      <div className="flex items-center gap-2" dir="ltr">
        {prefix !== '' && (
          <span
            className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium dark:bg-slate-800"
            data-code-prefix="true"
          >
            {prefix}
          </span>
        )}
        <Input
          rule="integer"
          value={code.slice(prefix.length)}
          disabled={disabled}
          maxLength={12 - prefix.length}
          aria-label={t('contracts.candidate.employeeCode')}
          onChange={(e) => {
            const next = codeFromBox(prefix, e.target.value);
            setLeft(false);
            setCode(next);
            onType(next);
          }}
          onBlur={() => {
            setLeft(true);
            if (!changed || error !== undefined) return;
            if (code === '') onSave(null);
            else if (shaped) onSave(code);
          }}
          data-candidate-code="true"
        />
      </div>
    </Field>
  );
};
