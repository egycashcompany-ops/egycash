// Handing a weapon over, and taking it back (SEC-7).
//
// THE DAY IS TYPED, NOT STAMPED, and it defaults to today rather than being fixed to it. The first
// thing this register will hold is a sheet dated 2021 entered in 2026; a dialog that stamped
// «today» would turn every historical handover into this morning's, and the screen would tell the
// reader a weapon has been out for a day when it has been out for five years.
//
// ONLY PEOPLE WHO STILL WORK HERE are offered. The server refuses a leaver, and offering somebody
// whose selection is going to be refused is offering a refusal.
import { useEffect, useState } from 'react';
import { type Locale, type SecurityWeaponDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { Input } from '../../../shared/ui/form';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate } from '../../../shared/lib/format';
import {
  useHandOverWeapon,
  useReturnWeapon,
  useSecurityEmployees,
} from '../api/security-queries';

/** Today in the Cairo calendar as `yyyy-mm-dd` — the default day, never a floor. */
const todayYmd = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const WeaponHandoverDialog = ({
  open,
  weapon,
  onClose,
}: {
  open: boolean;
  /** The weapon being moved. Its `holder` decides which of the two acts this dialog performs. */
  weapon: SecurityWeaponDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState('');
  const [at, setAt] = useState(todayYmd());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const handOver = useHandOverWeapon();
  const takeBack = useReturnWeapon();

  // «في العهدة» → this dialog takes it back; «في الخزينة» → it hands it over.
  const returning = weapon?.holder != null;

  useEffect(() => {
    if (open) {
      setSearch('');
      setPicked('');
      setAt(todayYmd());
      setNote('');
      setError(null);
    }
  }, [open, weapon]);

  const employees = useSecurityEmployees(
    {
      page: 1,
      pageSize: 25,
      sortBy: 'name',
      sortDir: 'asc',
      status: 'employed',
      ...(search.trim() === '' ? {} : { search: search.trim() }),
    },
    open && !returning,
  );

  const submit = async (): Promise<void> => {
    if (weapon === null) return;
    setError(null);
    const body = { at, note: note.trim() === '' ? null : note.trim(), version: weapon.version };
    try {
      if (returning) {
        await takeBack.mutateAsync({ id: weapon.id, body });
        toast.success(t('security.weapons.returned'));
      } else {
        await handOver.mutateAsync({ id: weapon.id, body: { ...body, employeeId: picked } });
        toast.success(t('security.weapons.handedOver'));
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale));
    }
  };

  const ready = at !== '' && (returning || picked !== '');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={returning ? t('security.weapons.return') : t('security.weapons.handover')}
      {...(weapon === null ? {} : { description: `${weapon.model} — ${weapon.serial}` })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={handOver.isPending || takeBack.isPending}
            disabled={!ready}
            onClick={() => void submit()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {returning ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('security.weapons.returningFrom')}{' '}
            <span className="font-medium">
              {weapon?.holder?.employeeNameAr ?? weapon?.holder?.employeeCode}
            </span>
            {weapon?.holder != null && (
              <>
                {' — '}
                {t('security.weapons.columns.since')} {formatDate(weapon.holder.since, locale)}
              </>
            )}
          </p>
        ) : (
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={t('security.employees.searchPlaceholder')}
              aria-label={t('security.employees.searchPlaceholder')}
            />
            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
              {(employees.data?.items ?? []).map((person) => (
                <button
                  key={person.employeeId}
                  type="button"
                  onClick={() => setPicked(person.employeeId)}
                  className={
                    picked === person.employeeId
                      ? 'flex w-full items-center justify-between px-3 py-2 text-start text-sm bg-brand-50 dark:bg-brand-950'
                      : 'flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800'
                  }
                >
                  <span>{person.fullNameAr}</span>
                  <span className="font-mono text-xs text-slate-500" dir="ltr">
                    {person.code}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        <label className="block space-y-1">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {returning ? t('security.weapons.returnedOn') : t('security.weapons.columns.since')}
          </span>
          {/* A RETURN CANNOT PRECEDE THE HANDOVER, and the picker says so rather than letting the
              server say it after the save. The server still refuses it — a typed URL is not a
              picker — but the reader never reaches that refusal by clicking. */}
          <Input
            type="date"
            dir="ltr"
            value={at}
            {...(returning && weapon?.holder != null ? { min: weapon.holder.since } : {})}
            onChange={(e) => setAt(e.target.value)}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {t('security.weapons.columns.notes')}
          </span>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error !== null && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  );
};
