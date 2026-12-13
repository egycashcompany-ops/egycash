// The three row editors the relatives form is built from (SEC-2b, design §4.1).
//
// Thirteen blocks, three shapes — the father's row and the maternal grandfather's are the same
// editor with a different heading, and so are the brothers', the uncles' and the aunts'. Written
// once here rather than thirteen times on the page, because thirteen copies of a row that holds
// somebody's national ID is thirteen places for the masking to be got wrong.
//
// EVERY FIELD IS OPTIONAL EXCEPT THE NAME, which is the form's own instruction: «وكذا كتابة
// المتوفيين إن وجد» means a row may be a dead uncle nobody holds a card for, and a required
// national ID would be filled with a dash.
//
// MASKED VALUES ARE READ-ONLY. A reader without `licenceRelatives.viewSensitive` is handed
// «290*******4567» by the server, and letting them type into that box would save the asterisks
// over a real number. So the box is disabled and says why — the honest shape for a field whose
// value this reader is not allowed to see.
import {
  type SecurityRelativeCouple,
  type SecurityRelativeWithBirth,
  type SecurityRelativeWithId,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Checkbox, Field, Input } from '../../../shared/ui/form';

/** A national-ID box that refuses to be typed into when what it holds is a mask. */
const NationalIdInput = ({
  value,
  masked,
  onChange,
  label,
  name,
}: {
  value: string | null;
  masked: boolean;
  onChange: (next: string | null) => void;
  label: string;
  name: string;
}): JSX.Element => {
  const t = useT();
  return (
    <Field label={label} hint={masked ? t('security.relatives.maskedHint') : undefined}>
      <Input
        data-relative-field={name}
        value={value ?? ''}
        disabled={masked}
        inputMode="numeric"
        maxLength={14}
        onChange={(event) => {
          const next = event.target.value.replace(/\D/gu, '');
          onChange(next === '' ? null : next);
        }}
      />
    </Field>
  );
};

const DeceasedBox = ({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Checkbox
      label={t('security.relatives.deceased')}
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
};

const EMPTY_BIRTH: SecurityRelativeWithBirth = {
  name: '',
  birth: null,
  job: null,
  residence: null,
  deceased: false,
};

export const EMPTY_WITH_ID: SecurityRelativeWithId = {
  name: '',
  nationalId: null,
  job: null,
  residence: null,
  deceased: false,
};

export const EMPTY_COUPLE: SecurityRelativeCouple = {
  name: '',
  nationalId: null,
  husbandName: null,
  husbandNationalId: null,
  husbandJob: null,
  residence: null,
  deceased: false,
};

export { EMPTY_BIRTH };

/** A row with a BIRTH cell: the parents, both grandfathers, the wife, each child. */
export const BirthRow = ({
  row,
  nameLabel,
  jobLabel,
  onChange,
}: {
  row: SecurityRelativeWithBirth;
  nameLabel: string;
  jobLabel: string;
  onChange: (next: SecurityRelativeWithBirth) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="grid gap-2 sm:grid-cols-4">
      <Field label={nameLabel}>
        <Input
          data-relative-field="name"
          value={row.name}
          onChange={(event) => onChange({ ...row, name: event.target.value })}
        />
      </Field>
      <Field label={t('security.relatives.birth')} hint={t('security.relatives.birthHint')}>
        <Input
          data-relative-field="birth"
          value={row.birth ?? ''}
          onChange={(event) =>
            onChange({ ...row, birth: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <Field label={jobLabel}>
        <Input
          data-relative-field="job"
          value={row.job ?? ''}
          onChange={(event) =>
            onChange({ ...row, job: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <Field
        label={t('security.relatives.residence')}
        hint={t('security.relatives.residenceHint')}
      >
        <Input
          data-relative-field="residence"
          value={row.residence ?? ''}
          onChange={(event) =>
            onChange({ ...row, residence: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <div className="sm:col-span-4">
        <DeceasedBox
          checked={row.deceased}
          onChange={(deceased) => onChange({ ...row, deceased })}
        />
      </div>
    </div>
  );
};

/** A row with a NATIONAL ID cell: the brothers and both kinds of uncle. */
export const IdRow = ({
  row,
  nameLabel,
  masked,
  onChange,
}: {
  row: SecurityRelativeWithId;
  nameLabel: string;
  masked: boolean;
  onChange: (next: SecurityRelativeWithId) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="grid gap-2 sm:grid-cols-4">
      <Field label={nameLabel}>
        <Input
          data-relative-field="name"
          value={row.name}
          onChange={(event) => onChange({ ...row, name: event.target.value })}
        />
      </Field>
      <NationalIdInput
        label={t('security.relatives.nationalId')}
        name="nationalId"
        value={row.nationalId}
        masked={masked}
        onChange={(nationalId) => onChange({ ...row, nationalId })}
      />
      <Field label={t('security.relatives.currentJob')}>
        <Input
          data-relative-field="job"
          value={row.job ?? ''}
          onChange={(event) =>
            onChange({ ...row, job: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <Field
        label={t('security.relatives.residence')}
        hint={t('security.relatives.residenceHint')}
      >
        <Input
          data-relative-field="residence"
          value={row.residence ?? ''}
          onChange={(event) =>
            onChange({ ...row, residence: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <div className="sm:col-span-4">
        <DeceasedBox
          checked={row.deceased}
          onChange={(deceased) => onChange({ ...row, deceased })}
        />
      </div>
    </div>
  );
};

/** The row that names TWO people: a sister or an aunt, and her husband. */
export const CoupleRow = ({
  row,
  nameLabel,
  husbandLabel,
  masked,
  onChange,
}: {
  row: SecurityRelativeCouple;
  nameLabel: string;
  husbandLabel: string;
  masked: boolean;
  onChange: (next: SecurityRelativeCouple) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <Field label={nameLabel}>
        <Input
          data-relative-field="name"
          value={row.name}
          onChange={(event) => onChange({ ...row, name: event.target.value })}
        />
      </Field>
      <NationalIdInput
        label={t('security.relatives.nationalId')}
        name="nationalId"
        value={row.nationalId}
        masked={masked}
        onChange={(nationalId) => onChange({ ...row, nationalId })}
      />
      <Field
        label={t('security.relatives.residence')}
        hint={t('security.relatives.residenceHint')}
      >
        <Input
          data-relative-field="residence"
          value={row.residence ?? ''}
          onChange={(event) =>
            onChange({ ...row, residence: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <Field label={husbandLabel}>
        <Input
          data-relative-field="husbandName"
          value={row.husbandName ?? ''}
          onChange={(event) =>
            onChange({
              ...row,
              husbandName: event.target.value === '' ? null : event.target.value,
            })
          }
        />
      </Field>
      <NationalIdInput
        label={t('security.relatives.husbandNationalId')}
        name="husbandNationalId"
        value={row.husbandNationalId}
        masked={masked}
        onChange={(husbandNationalId) => onChange({ ...row, husbandNationalId })}
      />
      <Field label={t('security.relatives.husbandJob')}>
        <Input
          data-relative-field="husbandJob"
          value={row.husbandJob ?? ''}
          onChange={(event) =>
            onChange({ ...row, husbandJob: event.target.value === '' ? null : event.target.value })
          }
        />
      </Field>
      <div className="sm:col-span-3">
        <DeceasedBox
          checked={row.deceased}
          onChange={(deceased) => onChange({ ...row, deceased })}
        />
      </div>
    </div>
  );
};
