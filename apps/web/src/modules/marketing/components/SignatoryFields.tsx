// Who signs a contract for the client: a row each, a name and what they are. After the shared contact
// people, which carry a phone and an e-mail this has no use for.
import { MARKETING_CONTRACT_MAX_SIGNATORIES, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Field, Input } from '../../../shared/ui/form';
import { PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { EMPTY_SIGNATORY, SIGNATORY_MAX, type SignatoryRow } from '../lib/contract-form';

const P = 'marketing.contracts.signatories';

/** One signatory's two boxes. */
export const SignatoryBoxes = ({
  row,
  onChange,
  required,
  missing,
}: {
  row: SignatoryRow;
  onChange: (row: SignatoryRow) => void;
  /** The name is asked for whatever the other box holds. */
  required: boolean;
  missing: boolean;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label={t(`${P}.name`)} required={required} missing={missing}>
        <Input
          value={row.name}
          maxLength={SIGNATORY_MAX}
          onChange={(e) => onChange({ ...row, name: e.target.value })}
        />
      </Field>
      <Field label={t(`${P}.role`)}>
        <Input
          value={row.role}
          maxLength={SIGNATORY_MAX}
          onChange={(e) => onChange({ ...row, role: e.target.value })}
        />
      </Field>
    </div>
  );
};

export const SignatoryFields = ({
  rows,
  onChange,
  nameMissing,
}: {
  rows: readonly SignatoryRow[];
  onChange: (rows: SignatoryRow[]) => void;
  nameMissing: (index: number) => boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <fieldset className="border-t border-slate-200 pt-4 dark:border-slate-800">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          {t(`${P}.client`)}
        </h3>
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<PlusIcon className="h-4 w-4" />}
          disabled={rows.length >= MARKETING_CONTRACT_MAX_SIGNATORIES}
          onClick={() => onChange([...rows, { ...EMPTY_SIGNATORY }])}
        >
          {t(`${P}.add`)}
        </Button>
      </div>
      {rows.length >= MARKETING_CONTRACT_MAX_SIGNATORIES && (
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
          {t(`${P}.full`, { max: formatNumber(MARKETING_CONTRACT_MAX_SIGNATORIES, locale) })}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.none`)}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => (
            // The index is the identity: a row has no id, and is only appended or taken out.
            <li
              key={index}
              className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
              data-contract-signatory={index}
            >
              <SignatoryBoxes
                row={row}
                required
                missing={nameMissing(index)}
                onChange={(next) => onChange(rows.map((item, i) => (i === index ? next : item)))}
              />
              <div className="mt-2 flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<TrashIcon className="h-4 w-4" />}
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  {t(`${P}.remove`)}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
};
