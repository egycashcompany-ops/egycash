// Produce one of the packet's four letters «توليد ورقة ترخيص» (SEC-2a).
//
// THE FORM IS THE PACKET'S ONE RULE, made visible: three of the four letters carry a signature
// under the row, so they name one person; the fourth is the batch sheet, and the owner's own has
// nine ruled lines. The server refuses a second person on a signed letter with a 400, and
// `withKind` below is what stops a clerk meeting that refusal — switching to a signed letter
// keeps the first person picked and drops the rest, rather than sending them and being told off.
//
// The people are picked from the security register itself (`useSecurityEmployees`), searched by
// name or code, because that is the list the clerk is working from. Somebody who has LEFT is not
// offered: the server refuses a letter for them (422), and the reason is about the person rather
// than the form.
import { useEffect, useMemo, useState } from 'react';
import {
  SECURITY_LICENCE_LETTER_KINDS,
  SECURITY_LICENCE_LETTER_MAX_ROWS,
  isSinglePersonLetter,
  type Locale,
  type SecurityLicenceLetterDto,
  type SecurityLicenceLetterKind,
} from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Field, Input, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { useGenerateLicenceLetter, useSecurityEmployees } from '../api/security-queries';
import { toReaderNumeral } from '../../../shared/lib/format';

export interface LetterFormState {
  kind: SecurityLicenceLetterKind;
  /** In the order the clerk picked them — «م» on the sheet is that order. */
  picked: string[];
  search: string;
}

export const EMPTY_LETTER_FORM: LetterFormState = {
  kind: 'companyRequest',
  picked: [],
  search: '',
};

/**
 * Switching the letter KIND.
 *
 * A signed letter names one person, so the picked list is cut to the FIRST one — the first the
 * clerk chose, not an arbitrary survivor. Switching back to the batch sheet keeps whoever is
 * picked: nothing was lost, so nothing is restored.
 *
 * Pure, with a spec, because it is the one rule in this dialog that could be read either way and
 * the one a future edit is most likely to get wrong.
 */
export const withKind = (
  form: LetterFormState,
  next: SecurityLicenceLetterKind,
): LetterFormState => ({
  ...form,
  kind: next,
  picked: isSinglePersonLetter(next) ? form.picked.slice(0, 1) : form.picked,
});

/** Picking somebody, or un-picking them — a signed letter replaces rather than adds. */
export const withPicked = (form: LetterFormState, employeeId: string): LetterFormState => {
  if (form.picked.includes(employeeId)) {
    return { ...form, picked: form.picked.filter((id) => id !== employeeId) };
  }
  if (isSinglePersonLetter(form.kind)) return { ...form, picked: [employeeId] };
  if (form.picked.length >= SECURITY_LICENCE_LETTER_MAX_ROWS) return form;
  return { ...form, picked: [...form.picked, employeeId] };
};

export const LicenceLetterDialog = ({
  open,
  onClose,
  onGenerated,
}: {
  open: boolean;
  onClose: () => void;
  /** The letter that was produced — the page opens it for printing. */
  onGenerated: (letter: SecurityLicenceLetterDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [form, setForm] = useState<LetterFormState>(EMPTY_LETTER_FORM);
  const [error, setError] = useState<string | null>(null);
  const generate = useGenerateLicenceLetter();

  useEffect(() => {
    if (open) {
      setForm(EMPTY_LETTER_FORM);
      setError(null);
    }
  }, [open]);

  // Only people who still work here: a letter for a leaver is refused by the server, and offering
  // them would be offering a refusal.
  const employees = useSecurityEmployees(
    {
      page: 1,
      pageSize: 25,
      sortBy: 'name',
      sortDir: 'asc',
      status: 'employed',
      ...(form.search.trim() === '' ? {} : { search: form.search.trim() }),
    },
    open,
  );

  const rows = employees.data?.items ?? [];
  const pickedRows = useMemo(
    () => form.picked.map((id) => rows.find((row) => row.employeeId === id)),
    [form.picked, rows],
  );

  const submit = async (): Promise<void> => {
    setError(null);
    try {
      const letter = await generate.mutateAsync({ kind: form.kind, employeeIds: form.picked });
      toast.success(t('security.licenceLetters.generated'));
      onGenerated(letter);
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('security.licenceLetters.generate')}
      description={t('security.licenceLetters.dialogHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={generate.isPending}
            disabled={form.picked.length === 0}
            onClick={() => void submit()}
          >
            {t('security.licenceLetters.generateAction')}
          </Button>
        </>
      }
    >
      {error !== null && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </p>
      )}
      <div className="space-y-4">
        <Field label={t('security.licenceLetters.columns.kind')} required>
          <Select
            value={form.kind}
            data-letter-kind
            onChange={(e) =>
              setForm((prev) => withKind(prev, e.target.value as SecurityLicenceLetterKind))
            }
          >
            {SECURITY_LICENCE_LETTER_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`security.licenceLetters.kind.${kind}`)}
              </option>
            ))}
          </Select>
        </Field>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t(
            isSinglePersonLetter(form.kind)
              ? 'security.licenceLetters.onePersonHint'
              : 'security.licenceLetters.manyPeopleHint',
          )}
        </p>

        <Field label={t('security.licenceLetters.search')}>
          <Input
            value={form.search}
            onChange={(e) => setForm((prev) => ({ ...prev, search: e.target.value }))}
            placeholder={t('security.licenceLetters.searchHint')}
          />
        </Field>

        {/* The order matters on the paper, so the picked list is shown in it. */}
        {form.picked.length > 0 && (
          <div className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700">
            <div className="mb-1 text-xs text-slate-500 dark:text-slate-400">
              {t('security.licenceLetters.picked')}
            </div>
            <ol className="space-y-1" data-letter-picked>
              {pickedRows.map((row, index) => (
                <li key={form.picked[index]} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    <span className="tabular-nums text-slate-400">
                      {toReaderNumeral(index + 1, locale)}.
                    </span>{' '}
                    {row?.fullNameAr ?? form.picked[index]}
                    {row !== undefined && (
                      <span className="ms-1 text-xs tabular-nums text-slate-400">{row.code}</span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 rounded px-1 text-xs text-slate-400 hover:text-red-600"
                    aria-label={t('common.remove')}
                    onClick={() =>
                      setForm((prev) => withPicked(prev, form.picked[index] as string))
                    }
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div
          className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700"
          data-letter-candidates
        >
          {rows.length === 0 ? (
            <p className="p-3 text-sm text-slate-500 dark:text-slate-400">
              {t('security.licenceLetters.nobody')}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700">
              {rows.map((row) => {
                const on = form.picked.includes(row.employeeId);
                return (
                  <li key={row.employeeId}>
                    <button
                      type="button"
                      data-letter-candidate={row.employeeId}
                      aria-pressed={on}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm ${
                        on
                          ? 'bg-brand-50 text-brand-800 dark:bg-brand-950/40 dark:text-brand-200'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      onClick={() => setForm((prev) => withPicked(prev, row.employeeId))}
                    >
                      <span className="truncate">{row.fullNameAr}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-400">
                        {row.code}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
};
