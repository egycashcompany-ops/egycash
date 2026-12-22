// Who: a new person's code and name, or someone already on the machine. Nothing is greyed out: «Next»
// can always be pressed, and says at the field what is missing.
import { useRef, useState, type FormEvent } from 'react';
import { type HrFpMachineDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { toReaderDigits } from '../../../../../shared/lib/format';
import { Badge } from '../../../../../shared/ui/Badge';
import { Button } from '../../../../../shared/ui/Button';
import { Field, Input } from '../../../../../shared/ui/form';
import { SearchInput } from '../../../../../shared/ui/SearchInput';
import { Initial, Segmented } from '../../../../it/components/fp-ui';
import { useRegistrationPeople } from '../fingerprint-registration-api';
import { idOk, nameFits } from '../lib/registration';

export interface Person {
  id: string;
  name: string | null;
  /** Not on the machine yet: added when the finger is asked for. */
  isNew: boolean;
}

const LISTED = 50;

export const PersonStep = ({
  machine,
  person,
  onPerson,
}: {
  machine: HrFpMachineDto;
  person: Person | null;
  onPerson: (p: Person) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const [mode, setMode] = useState<'new' | 'existing'>(
    person === null || person.isNew ? 'new' : 'existing',
  );
  const [id, setId] = useState(person?.isNew === true ? person.id : '');
  const [name, setName] = useState(person?.isNew === true ? (person.name ?? '') : '');
  const [search, setSearch] = useState('');
  const [tried, setTried] = useState(false);
  const idBox = useRef<HTMLInputElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const people = useRegistrationPeople(machine.key, search);
  // By ID, so a code in use is known on a machine with more people than one list holds.
  const sameId = useRegistrationPeople(machine.key, idOk(id) ? id : '');
  const holder = idOk(id) ? (sameId.data?.find((p) => p.id === id) ?? null) : null;

  const idError =
    holder !== null
      ? t('attendance.fpReg.why.idTaken', { name: holder.name ?? t('it.fp.noName') })
      : tried && !idOk(id)
        ? t(id === '' ? 'attendance.fpReg.why.id' : 'attendance.fpReg.why.idBad')
        : undefined;
  const nameError = !nameFits(name)
    ? t('it.fp.m.nameTooLong')
    : tried && name.trim() === ''
      ? t('attendance.fpReg.why.name')
      : undefined;

  const next = (e: FormEvent): void => {
    e.preventDefault();
    setTried(true);
    if (!idOk(id) || holder !== null) idBox.current?.focus();
    else if (name.trim() === '' || !nameFits(name)) nameBox.current?.focus();
    else onPerson({ id, name: name.trim(), isNew: true });
  };

  return (
    <div className="mx-auto max-w-md">
      <h2 className="fpr-ask">{t('attendance.fpReg.ask.person')}</h2>
      <div className="mt-5 flex justify-center">
        <Segmented
          label={t('attendance.fpReg.ask.person')}
          value={mode}
          onChange={setMode}
          items={[
            { id: 'new', label: t('it.fp.m.enrol.new') },
            { id: 'existing', label: t('it.fp.m.enrol.existing') },
          ]}
        />
      </div>

      {mode === 'new' ? (
        <form className="mt-6 space-y-4" onSubmit={next} noValidate>
          <Field label={t('attendance.fpReg.code')} htmlFor="fpr-id" error={idError}>
            <Input
              ref={idBox}
              id="fpr-id"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={id}
              onChange={(e) => setId(e.target.value.replace(/\D/g, '').slice(0, 9))}
            />
          </Field>
          {holder !== null && !holder.locked && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onPerson({ id: holder.id, name: holder.name, isNew: false })}
            >
              {t('it.fp.m.enrol.why.useExisting', {
                name: holder.name ?? toReaderDigits(holder.id, locale),
              })}
            </Button>
          )}
          <Field label={t('it.fp.m.enrol.name')} htmlFor="fpr-name" error={nameError}>
            <Input
              ref={nameBox}
              id="fpr-name"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <button type="submit" className="fpo-cta w-full justify-center">
            {t('attendance.fpReg.next')}
          </button>
        </form>
      ) : (
        <div className="mt-6">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t('attendance.fpReg.search')}
            ariaLabel={t('attendance.fpReg.search')}
          />
          <ul className="mt-3 max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
            {(people.data ?? []).slice(0, LISTED).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={p.locked}
                  onClick={() => onPerson({ id: p.id, name: p.name, isNew: false })}
                  className="flex w-full items-center gap-3 px-4 py-3 text-start enabled:hover:bg-[var(--fp-br-soft)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Initial name={p.name} />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {p.name ?? t('it.fp.noName')}
                  </span>
                  {p.locked && <Badge size="sm">{t('attendance.fpReg.adminLocked')}</Badge>}
                  <bdi className="fpo-sub fpo-num">{toReaderDigits(p.id, locale)}</bdi>
                </button>
              </li>
            ))}
            {people.data?.length === 0 && (
              <li className="px-4 py-4 text-center">{t('it.fp.people.none')}</li>
            )}
            {people.isError && (
              <li className="fp-bad px-4 py-4 text-center">{t('attendance.fpReg.peopleFailed')}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
