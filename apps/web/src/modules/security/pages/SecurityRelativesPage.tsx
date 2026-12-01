// «نموذج اقارب طالب الترخيص» — the fifth paper of the licence packet (SEC-2b, design §4.1).
//
// The owner: «أنا عايزه يملا بيانات الوثيقة إلكترونياً بس تظهرلى بالشكل دا» — typed here as a
// structured form, printed in his layout. So this screen is a form and not a register, and
// «طباعة النموذج» is where the paper comes out.
//
// THE MOST SENSITIVE SCREEN IN THE MODULE. It holds the national IDs of a guard's brothers, his
// uncles and his sisters' husbands — people who do not work for this company and never will. Three
// things follow, and all three are visible in this file:
//
//   · it is behind `licenceRelatives.view`, which is NOT the employee register's key: a clerk who
//     may read a guard's security file does not get here (§4.1 point 2);
//   · numbers arrive MASKED unless the reader holds `licenceRelatives.viewSensitive`, and a masked
//     box is read-only — typing into «290*******4567» would save the asterisks over a real number;
//   · printing demands the sensitive key, so the button is simply absent for a reader who could
//     not read the numbers on screen. A refusal is not something to discover by pressing.
//
// HIS OWN SEVEN CELLS ARE READ-ONLY, because they are HR's. The form prints what the employee
// record holds, and a box here would invite a clerk to type a national ID that disagrees with it
// — onto a police document.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type SaveSecurityLicenceRelatives,
  type SecurityLicenceRelativesForm,
  type SecurityRelativeCouple,
  type SecurityRelativeWithBirth,
  type SecurityRelativeWithId,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { toast } from '../../../shared/ui/toast/toast-store';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import * as api from '../api/security-api';
import {
  useLicenceRelatives,
  useSaveLicenceRelatives,
  useSecurityEmployees,
} from '../api/security-queries';
import {
  BirthRow,
  CoupleRow,
  EMPTY_BIRTH,
  EMPTY_COUPLE,
  EMPTY_WITH_ID,
  IdRow,
} from '../components/RelativeRows';

const DASH = '—';

/** His thirteen blocks, in his order — the same order the printed paper runs in. */
const EMPTY_FORM: SecurityLicenceRelativesForm = {
  father: null,
  mother: null,
  paternalGrandfather: null,
  maternalGrandfather: null,
  wife: null,
  children: [],
  brothers: [],
  sisters: [],
  maternalAunts: [],
  paternalAunts: [],
  paternalUncles: [],
  maternalUncles: [],
};

/** A block heading with its own «أضف» button — every repeating block has the same shape. */
const Block = ({
  title,
  onAdd,
  children,
}: {
  title: string;
  onAdd?: (() => void) | undefined;
  children: React.ReactNode;
}): JSX.Element => {
  const t = useT();
  return (
    <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {onAdd !== undefined && (
          <button
            type="button"
            data-add-row={title}
            className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            onClick={onAdd}
          >
            {t('security.relatives.addRow')}
          </button>
        )}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
};

export const SecurityRelativesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  const employeeId = sp.get('employeeId') ?? '';
  const [search, setSearch] = useState('');
  /**
   * The clerk's UNSAVED edits, or null while they have made none.
   *
   * Not `useState(server)` seeded by an effect: an effect does not run on the first render, so the
   * form would paint empty and fill a moment later — and a clerk who looked at that moment would
   * see somebody's family missing from their own file. Derived instead: no edits means «show what
   * the server said», and a save clears the edits so the screen follows the server again.
   */
  const [edited, setEdited] = useState<SecurityLicenceRelativesForm | null>(null);

  const mayEdit = can('licenceRelatives.edit');
  const maySeeNumbers = can('licenceRelatives.viewSensitive');

  const employees = useSecurityEmployees(
    {
      page: 1,
      pageSize: 25,
      sortBy: 'name',
      sortDir: 'asc',
      status: 'all',
      ...(search.trim() === '' ? {} : { search: search.trim() }),
    },
    employeeId === '',
  );

  const stored = useLicenceRelatives(employeeId);
  const save = useSaveLicenceRelatives(employeeId);

  const form = edited ?? stored.data?.form ?? EMPTY_FORM;
  const setForm = (next: (prev: SecurityLicenceRelativesForm) => SecurityLicenceRelativesForm) => {
    setEdited((prev) => next(prev ?? stored.data?.form ?? EMPTY_FORM));
  };

  const applicant = stored.data?.applicant;

  const pick = (id: string): void => {
    const next = new URLSearchParams(sp);
    next.set('employeeId', id);
    setSp(next, { replace: false });
  };

  const clear = (): void => {
    const next = new URLSearchParams(sp);
    next.delete('employeeId');
    setSp(next, { replace: false });
    setEdited(null);
  };

  const named = useMemo(
    () =>
      [
        form.father,
        form.mother,
        form.paternalGrandfather,
        form.maternalGrandfather,
        form.wife,
      ].filter((row) => row !== null).length +
      form.children.length +
      form.brothers.length +
      form.sisters.length +
      form.maternalAunts.length +
      form.paternalAunts.length +
      form.paternalUncles.length +
      form.maternalUncles.length,
    [form],
  );

  /**
   * A masked reader's numbers are sent back as they came.
   *
   * The boxes are disabled, so nothing in `form` was edited by them — but the masked STRING is
   * still in it, and saving that would write «290*******4567» over a real number. So a masked
   * reader's save drops every ID field and the server keeps what it has.
   */
  const payload = (): SaveSecurityLicenceRelatives => {
    if (maySeeNumbers) return form as SaveSecurityLicenceRelatives;
    const dropId = <T extends { nationalId: string | null }>(row: T): T => ({
      ...row,
      nationalId: null,
    });
    return {
      ...form,
      brothers: form.brothers.map(dropId),
      paternalUncles: form.paternalUncles.map(dropId),
      maternalUncles: form.maternalUncles.map(dropId),
      sisters: form.sisters.map((row) => ({ ...dropId(row), husbandNationalId: null })),
      maternalAunts: form.maternalAunts.map((row) => ({ ...dropId(row), husbandNationalId: null })),
      paternalAunts: form.paternalAunts.map((row) => ({ ...dropId(row), husbandNationalId: null })),
    } as SaveSecurityLicenceRelatives;
  };

  const submit = async (): Promise<void> => {
    try {
      await save.mutateAsync({ body: payload() });
      // Follow the server again: the refetch answers with this reader's own grants, so a masked
      // clerk gets the masks back rather than keeping whatever was in the boxes.
      setEdited(null);
      toast.success(t('security.relatives.saved'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const print = async (): Promise<void> => {
    // The tab is opened BEFORE the fetch, as the licence letters do it: a browser that sees a
    // window.open after an await treats it as a popup nobody asked for and blocks it.
    const win = openPrintWindow(t('common.loading'));
    if (win === null) {
      toast.error(t('security.relatives.popupBlocked'));
      return;
    }
    try {
      writePrintWindow(win, await api.getLicenceRelativesHtml(employeeId));
    } catch (error) {
      win.close();
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const single = (
    key: 'father' | 'mother' | 'paternalGrandfather' | 'maternalGrandfather' | 'wife',
    nameLabel: string,
    jobLabel: string,
  ): JSX.Element => (
    <Block title={nameLabel}>
      <BirthRow
        row={form[key] ?? EMPTY_BIRTH}
        nameLabel={nameLabel}
        jobLabel={jobLabel}
        onChange={(row: SecurityRelativeWithBirth) =>
          setForm((prev) => ({ ...prev, [key]: row.name.trim() === '' ? null : row }))
        }
      />
    </Block>
  );

  const idList = (
    key: 'brothers' | 'paternalUncles' | 'maternalUncles',
    nameLabel: string,
  ): JSX.Element => (
    <Block
      title={nameLabel}
      onAdd={
        mayEdit
          ? () => setForm((prev) => ({ ...prev, [key]: [...prev[key], EMPTY_WITH_ID] }))
          : undefined
      }
    >
      {form[key].length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('security.relatives.none')}</p>
      ) : (
        form[key].map((row, index) => (
          <IdRow
            key={index}
            row={row}
            nameLabel={nameLabel}
            masked={!maySeeNumbers}
            onChange={(next: SecurityRelativeWithId) =>
              setForm((prev) => ({
                ...prev,
                [key]: prev[key].map((old, at) => (at === index ? next : old)),
              }))
            }
          />
        ))
      )}
    </Block>
  );

  const coupleList = (
    key: 'sisters' | 'maternalAunts' | 'paternalAunts',
    nameLabel: string,
    husbandLabel: string,
  ): JSX.Element => (
    <Block
      title={nameLabel}
      onAdd={
        mayEdit
          ? () => setForm((prev) => ({ ...prev, [key]: [...prev[key], EMPTY_COUPLE] }))
          : undefined
      }
    >
      {form[key].length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('security.relatives.none')}</p>
      ) : (
        form[key].map((row, index) => (
          <CoupleRow
            key={index}
            row={row}
            nameLabel={nameLabel}
            husbandLabel={husbandLabel}
            masked={!maySeeNumbers}
            onChange={(next: SecurityRelativeCouple) =>
              setForm((prev) => ({
                ...prev,
                [key]: prev[key].map((old, at) => (at === index ? next : old)),
              }))
            }
          />
        ))
      )}
    </Block>
  );

  if (employeeId === '') {
    return (
      <PageContainer>
        <PageHeader title={t('security.relatives.title')} />
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t('security.relatives.subtitle')}
        </p>
        <section className="space-y-3" data-employee-picker>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('security.relatives.pickSomebody')}
          </p>
          <SearchInput value={search} onChange={setSearch} />
          <div className="max-h-96 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <ul className="divide-y divide-slate-100 dark:divide-slate-700">
              {(employees.data?.items ?? []).map((row) => (
                <li key={row.employeeId}>
                  <button
                    type="button"
                    data-pick-employee={row.employeeId}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                    onClick={() => pick(row.employeeId)}
                  >
                    <span className="truncate">{row.fullNameAr}</span>
                    <span className="shrink-0 text-xs tabular-nums text-slate-400">{row.code}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader title={t('security.relatives.title')} />

      {stored.isError && (
        <p
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          data-relatives-error
        >
          {stored.error instanceof Error ? stored.error.message : t('common.error')}
        </p>
      )}

      {/* His own seven cells, as the paper prints them — HR's, so read-only here. */}
      <section
        className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"
        data-applicant-row
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t('security.relatives.applicant')}</h2>
          <button
            type="button"
            data-change-employee
            className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            onClick={clear}
          >
            {t('security.relatives.changeEmployee')}
          </button>
        </div>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ['name', applicant?.fullNameAr],
              ['code', applicant?.code],
              ['birth', applicant?.birth],
              ['job', applicant?.job],
              ['residence', applicant?.residence],
              ['currentResidence', applicant?.currentResidence],
              ['maritalStatus', applicant?.maritalStatus],
              ['nationalId', applicant?.nationalId],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="flex gap-2">
              <dt className="text-slate-500 dark:text-slate-400">
                {t(`security.relatives.applicant.${key}`)}
              </dt>
              <dd className={key === 'nationalId' || key === 'code' ? 'tabular-nums' : ''}>
                {value === null || value === undefined || value === '' ? DASH : value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {t('security.relatives.applicantIsHr')}
        </p>
      </section>

      {!maySeeNumbers && (
        <p className="text-xs text-slate-500 dark:text-slate-400" data-masked-notice>
          {t('security.relatives.maskedNotice')}
        </p>
      )}

      <div className="space-y-3">
        {single('father', t('security.relatives.father'), t('security.relatives.hisJob'))}
        {single('mother', t('security.relatives.mother'), t('security.relatives.herJob'))}
        {single(
          'paternalGrandfather',
          t('security.relatives.paternalGrandfather'),
          t('security.relatives.hisJob'),
        )}
        {single(
          'maternalGrandfather',
          t('security.relatives.maternalGrandfather'),
          t('security.relatives.hisJob'),
        )}
        {single('wife', t('security.relatives.wife'), t('security.relatives.herJob'))}

        <Block
          title={t('security.relatives.children')}
          onAdd={
            mayEdit
              ? () => setForm((prev) => ({ ...prev, children: [...prev.children, EMPTY_BIRTH] }))
              : undefined
          }
        >
          {form.children.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('security.relatives.none')}
            </p>
          ) : (
            form.children.map((row, index) => (
              <BirthRow
                key={index}
                row={row}
                nameLabel={t('security.relatives.children')}
                jobLabel={t('security.relatives.job')}
                onChange={(next) =>
                  setForm((prev) => ({
                    ...prev,
                    children: prev.children.map((old, at) => (at === index ? next : old)),
                  }))
                }
              />
            ))
          )}
        </Block>

        {idList('brothers', t('security.relatives.brothers'))}
        {coupleList(
          'sisters',
          t('security.relatives.sisters'),
          t('security.relatives.sisterHusband'),
        )}
        {coupleList(
          'maternalAunts',
          t('security.relatives.maternalAunts'),
          t('security.relatives.auntHusband'),
        )}
        {coupleList(
          'paternalAunts',
          t('security.relatives.paternalAunts'),
          t('security.relatives.auntHusband'),
        )}
        {idList('paternalUncles', t('security.relatives.paternalUncles'))}
        {idList('maternalUncles', t('security.relatives.maternalUncles'))}
      </div>

      {/* His own note, where the clerk filling the form can read it. */}
      <p className="text-xs text-slate-500 dark:text-slate-400" data-form-note>
        {t('security.relatives.note')}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {mayEdit && (
          <button
            type="button"
            data-save-relatives
            disabled={save.isPending}
            className="rounded bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700 disabled:opacity-50"
            onClick={() => void submit()}
          >
            {t('security.relatives.save')}
          </button>
        )}
        {maySeeNumbers && stored.data?.id !== '' && (
          <button
            type="button"
            data-print-relatives
            className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            onClick={() => void print()}
          >
            {t('security.relatives.print')}
          </button>
        )}
        <span className="text-xs text-slate-500 dark:text-slate-400" data-named-count>
          {t('security.relatives.named', { count: named })}
        </span>
      </div>
    </PageContainer>
  );
};
