// The contact people of a record: their rows in its form, and the list its page shows. Administrative
// Affairs' supplier (as IT's vendor form writes them), shared since a client of Marketing's has the
// same. Every word is the caller's, by its catalog key; `mark` is the module's own for its specs.
import { useT } from '../../platform/localization/useT';
import {
  CONTACT_MAX,
  EMPTY_CONTACT,
  type ContactPerson,
  type ContactRow,
} from '../lib/contact-people';
import { Button } from './Button';
import { PlusIcon, TrashIcon } from './icons';
import { Field, Input } from './form';

/** The catalog keys of what the rows say. */
export interface ContactWords {
  title: string;
  add: string;
  none: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  remove: string;
}

export const ContactPeopleFields = ({
  rows,
  onChange,
  max,
  words,
  mark,
  nameMissing,
  emailRefusal,
}: {
  rows: readonly ContactRow[];
  onChange: (rows: ContactRow[]) => void;
  /** The most rows the record takes. */
  max: number;
  words: ContactWords;
  /** `data-<mark>`, holding the row's index. */
  mark: string;
  nameMissing: (index: number) => boolean;
  /** What is wrong with a row's e-mail, in the reader's words. */
  emailRefusal: (index: number) => string | undefined;
}): JSX.Element => {
  const t = useT();
  const set = (index: number, key: keyof ContactRow, value: string): void =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  return (
    <fieldset className="border-t border-slate-200 pt-4 dark:border-slate-800">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          {t(words.title)}
        </h3>
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<PlusIcon className="h-4 w-4" />}
          disabled={rows.length >= max}
          onClick={() => onChange([...rows, { ...EMPTY_CONTACT }])}
        >
          {t(words.add)}
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t(words.none)}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => (
            // The index IS the identity: embedded rows have no id, and the list is only ever
            // appended to or spliced, never reordered (IT's vendor form).
            <li
              key={index}
              className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
              {...{ [`data-${mark}`]: index }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t(words.name)} required missing={nameMissing(index)}>
                  <Input
                    value={row.name}
                    maxLength={CONTACT_MAX.name}
                    onChange={(e) => set(index, 'name', e.target.value)}
                  />
                </Field>
                <Field label={t(words.role)}>
                  <Input
                    value={row.role}
                    maxLength={CONTACT_MAX.role}
                    onChange={(e) => set(index, 'role', e.target.value)}
                  />
                </Field>
                <Field label={t(words.phone)}>
                  <Input
                    dir="ltr"
                    value={row.phone}
                    maxLength={CONTACT_MAX.phone}
                    onChange={(e) => set(index, 'phone', e.target.value)}
                  />
                </Field>
                <Field label={t(words.email)} error={emailRefusal(index)}>
                  <Input
                    type="email"
                    dir="ltr"
                    value={row.email}
                    maxLength={CONTACT_MAX.email}
                    error={emailRefusal(index) !== undefined}
                    onChange={(e) => set(index, 'email', e.target.value)}
                  />
                </Field>
              </div>
              <div className="mt-2 flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<TrashIcon className="h-4 w-4" />}
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  {t(words.remove)}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
};

/** The people as the record's page lists them; `none` when it holds none. */
export const ContactPeopleList = ({
  people,
  none,
  mark,
}: {
  people: readonly ContactPerson[];
  /** The catalog key of what an empty list says. */
  none: string;
  mark: string;
}): JSX.Element => {
  const t = useT();
  if (people.length === 0) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">{t(none)}</p>;
  }
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {people.map((contact, i) => (
        <li key={`${contact.name}-${String(i)}`} className="py-2" {...{ [`data-${mark}`]: '' }}>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{contact.name}</p>
          {contact.role !== null && (
            <p className="text-xs text-slate-500 dark:text-slate-400">{contact.role}</p>
          )}
          {(contact.phone !== null || contact.email !== null) && (
            <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-600 dark:text-slate-300">
              {contact.phone !== null && <span dir="ltr">{contact.phone}</span>}
              {contact.email !== null && <span dir="ltr">{contact.email}</span>}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
};
