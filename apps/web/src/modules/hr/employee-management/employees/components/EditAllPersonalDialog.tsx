// «تعديل كل البيانات» — the Super Admin's whole-record edit of an employee's personal data
// (`employee.overridePersonal`). Unlike `EditPersonalDialog`, nothing here is required and an emptied
// field is CLEARED: the value is deleted from the record, and the audit entry names the field without
// keeping its value. The national ID is shown masked only, so it is kept unless a new number is typed
// or «حذف الرقم» is pressed.
import { useState, type ReactNode } from 'react';
import {
  CONTACT_CHANNELS,
  EDUCATION_LEVELS,
  GENDERS,
  MARITAL_STATUSES,
  MILITARY_STATUSES,
  parseNationalId,
  type Address,
  type EmployeeDto,
  type OverrideEmployeePersonal,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Button } from '../../../../../shared/ui/Button';
import { Field, Input, Select } from '../../../../../shared/ui/form';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { useOverrideEmployeePersonal } from '../api/employee-queries';

interface AddressForm {
  line1: string;
  line2: string;
  city: string;
  governorate: string;
  postalCode: string;
}
interface ExperienceRow {
  employer: string;
  position: string;
  from: string;
  to: string;
  leavingReason: string;
}
interface LicenseRow {
  class: string;
  expiry: string;
}
interface ReferenceRow {
  name: string;
  relationship: string;
  phone: string;
}
interface PersonalForm {
  fullNameAr: string;
  fullNameEn: string;
  birthDate: string;
  gender: string;
  nationality: string;
  placeOfBirth: string;
  maritalStatus: string;
  religion: string;
  nationalIdExpiry: string;
  dependentsCount: string;
  primaryPhone: string;
  secondaryPhone: string;
  email: string;
  preferredContactChannel: string;
  officialAddress: AddressForm;
  currentAddress: AddressForm;
  militaryStatus: string;
  militaryCertificateRef: string;
  militaryCompletedAt: string;
  educationLevel: string;
  institution: string;
  specialization: string;
  graduationYear: string;
  grade: string;
  experience: ExperienceRow[];
  drivingLicenses: LicenseRow[];
  certifications: string[];
  references: ReferenceRow[];
}
type TextKey = {
  [K in keyof PersonalForm]: PersonalForm[K] extends string ? K : never;
}[keyof PersonalForm];
type RowKey = 'experience' | 'drivingLicenses' | 'references';

const str = (v: string | number | null | undefined): string =>
  v === null || v === undefined ? '' : String(v);
const day = (v: string | null | undefined): string =>
  v === null || v === undefined ? '' : v.slice(0, 10);
const addressForm = (a: Address | null): AddressForm => ({
  line1: str(a?.line1),
  line2: str(a?.line2),
  city: str(a?.city),
  governorate: str(a?.governorate),
  postalCode: str(a?.postalCode),
});
const EMPTY_ADDRESS: AddressForm = {
  line1: '',
  line2: '',
  city: '',
  governorate: '',
  postalCode: '',
};

const formOf = (e: EmployeeDto): PersonalForm => {
  const p = e.personal;
  return {
    fullNameAr: p.fullNameAr,
    fullNameEn: str(p.fullNameEn),
    birthDate: day(p.birthDate),
    gender: str(p.gender),
    nationality: p.nationality,
    placeOfBirth: str(p.placeOfBirth),
    maritalStatus: str(p.maritalStatus),
    religion: str(p.religion),
    nationalIdExpiry: day(p.nationalIdExpiry),
    dependentsCount: str(p.dependentsCount),
    primaryPhone: p.contact.primaryPhone,
    secondaryPhone: str(p.contact.secondaryPhone),
    email: str(p.contact.email),
    preferredContactChannel: str(p.contact.preferredContactChannel),
    officialAddress: addressForm(p.officialAddress),
    currentAddress: addressForm(p.currentAddress),
    militaryStatus: str(p.military?.status),
    militaryCertificateRef: str(p.military?.certificateRef),
    militaryCompletedAt: day(p.military?.completedAt),
    educationLevel: str(p.education?.level),
    institution: str(p.education?.institution),
    specialization: str(p.education?.specialization),
    graduationYear: str(p.education?.graduationYear),
    grade: str(p.education?.grade),
    experience: p.experience.map((x) => ({
      employer: x.employer,
      position: str(x.position),
      from: day(x.from),
      to: day(x.to),
      leavingReason: str(x.leavingReason),
    })),
    drivingLicenses: p.drivingLicenses.map((d) => ({ class: d.class, expiry: day(d.expiry) })),
    certifications: [...p.certifications],
    references: p.references.map((r) => ({
      name: r.name,
      relationship: str(r.relationship),
      phone: str(r.phone),
    })),
  };
};

const BLANK_FORM: PersonalForm = {
  fullNameAr: '',
  fullNameEn: '',
  birthDate: '',
  gender: '',
  nationality: '',
  placeOfBirth: '',
  maritalStatus: '',
  religion: '',
  nationalIdExpiry: '',
  dependentsCount: '',
  primaryPhone: '',
  secondaryPhone: '',
  email: '',
  preferredContactChannel: '',
  officialAddress: EMPTY_ADDRESS,
  currentAddress: EMPTY_ADDRESS,
  militaryStatus: '',
  militaryCertificateRef: '',
  militaryCompletedAt: '',
  educationLevel: '',
  institution: '',
  specialization: '',
  graduationYear: '',
  grade: '',
  experience: [],
  drivingLicenses: [],
  certifications: [],
  references: [],
};

const text = (v: string): string | null => (v.trim() === '' ? null : v.trim());
const date = (v: string): Date | null => (v === '' ? null : new Date(v));
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));
const blank = (row: object): boolean =>
  Object.values(row).every((v) => typeof v !== 'string' || v.trim() === '');
const addressOut = (a: AddressForm): OverrideEmployeePersonal['officialAddress'] => ({
  line1: text(a.line1),
  line2: text(a.line2),
  city: text(a.city),
  governorate: text(a.governorate),
  postalCode: text(a.postalCode),
});

const Section = ({ title, children }: { title: string; children: ReactNode }): JSX.Element => (
  <section className="space-y-3">
    <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h3>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
  </section>
);

export const EditAllPersonalDialog = ({
  employee,
  open,
  onClose,
}: {
  employee: EmployeeDto;
  open: boolean;
  onClose: () => void;
}): JSX.Element | null => {
  const t = useT();
  const save = useOverrideEmployeePersonal(employee.id);
  const [f, setF] = useState<PersonalForm>(() => formOf(employee));
  // The number itself never reaches the browser: '' keeps it, a typed number replaces it.
  const [nationalId, setNationalId] = useState('');
  const [deleteNationalId, setDeleteNationalId] = useState(false);
  const [triedSave, setTriedSave] = useState(false);
  const masked = employee.personal.nationalIdMasked;

  if (!open) return null;

  // A typed number must be a real Egyptian ID: said under the box once all 14 digits are in (or on
  // save), and never sent — the server would refuse it anyway, with a less helpful message.
  const nationalIdInvalid =
    !deleteNationalId && nationalId.trim() !== '' && parseNationalId(nationalId.trim()) === null;
  const showNationalIdError = nationalIdInvalid && (triedSave || nationalId.trim().length >= 14);

  const set = <K extends keyof PersonalForm>(key: K, value: PersonalForm[K]): void =>
    setF((prev) => ({ ...prev, [key]: value }));
  const setAddress = (
    key: 'officialAddress' | 'currentAddress',
    field: keyof AddressForm,
    value: string,
  ): void => setF((prev) => ({ ...prev, [key]: { ...prev[key], [field]: value } }));
  const setRow = <K extends RowKey>(
    key: K,
    index: number,
    patch: Partial<PersonalForm[K][number]>,
  ): void =>
    setF((prev) => ({
      ...prev,
      [key]: (prev[key] as PersonalForm[K][number][]).map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    }));
  const dropRow = (key: RowKey | 'certifications', index: number): void =>
    setF((prev) => ({ ...prev, [key]: (prev[key] as unknown[]).filter((_, i) => i !== index) }));

  // A valid new number fills what it encodes, where those boxes are empty.
  const onNationalId = (value: string): void => {
    setNationalId(value);
    const parts = parseNationalId(value.trim());
    if (parts === null) return;
    setF((prev) => ({
      ...prev,
      birthDate:
        prev.birthDate === '' ? parts.birthDate.toISOString().slice(0, 10) : prev.birthDate,
      gender: prev.gender === '' ? parts.gender : prev.gender,
      placeOfBirth: prev.placeOfBirth === '' ? parts.governorate : prev.placeOfBirth,
    }));
  };

  const emptyEverything = (): void => {
    setF(BLANK_FORM);
    setNationalId('');
    if (masked !== null) setDeleteNationalId(true);
  };

  const submit = async (): Promise<void> => {
    setTriedSave(true);
    if (nationalIdInvalid) {
      toast.error(t('applicants.validation.nationalId'));
      return;
    }
    const experience = f.experience.filter((r) => !blank(r));
    const drivingLicenses = f.drivingLicenses.filter((r) => !blank(r));
    const references = f.references.filter((r) => !blank(r));
    const certifications = f.certifications.map((c) => c.trim()).filter((c) => c !== '');
    if (
      experience.some((r) => r.employer.trim() === '') ||
      drivingLicenses.some((r) => r.class.trim() === '') ||
      references.some((r) => r.name.trim() === '')
    ) {
      toast.error(t('employees.personal.rowNeedsName'));
      return;
    }
    const nationalIdPart: Pick<OverrideEmployeePersonal, 'nationalId'> = deleteNationalId
      ? { nationalId: null }
      : nationalId.trim() === ''
        ? {}
        : { nationalId: nationalId.trim() };
    const body: OverrideEmployeePersonal = {
      fullNameAr: text(f.fullNameAr),
      fullNameEn: text(f.fullNameEn),
      ...nationalIdPart,
      birthDate: date(f.birthDate),
      gender:
        f.gender === '' ? null : (f.gender as NonNullable<OverrideEmployeePersonal['gender']>),
      nationality: text(f.nationality),
      placeOfBirth: text(f.placeOfBirth),
      maritalStatus:
        f.maritalStatus === ''
          ? null
          : (f.maritalStatus as NonNullable<OverrideEmployeePersonal['maritalStatus']>),
      religion: text(f.religion),
      nationalIdExpiry: date(f.nationalIdExpiry),
      dependentsCount: num(f.dependentsCount),
      contact: {
        primaryPhone: text(f.primaryPhone),
        secondaryPhone: text(f.secondaryPhone),
        email: text(f.email),
        preferredContactChannel:
          f.preferredContactChannel === ''
            ? null
            : (f.preferredContactChannel as NonNullable<
                OverrideEmployeePersonal['contact']['preferredContactChannel']
              >),
      },
      officialAddress: addressOut(f.officialAddress),
      currentAddress: addressOut(f.currentAddress),
      military:
        f.militaryStatus === ''
          ? null
          : {
              status: f.militaryStatus as NonNullable<
                OverrideEmployeePersonal['military']
              >['status'],
              certificateRef: text(f.militaryCertificateRef),
              completedAt: date(f.militaryCompletedAt),
            },
      education:
        f.educationLevel === ''
          ? null
          : {
              level: f.educationLevel as NonNullable<
                OverrideEmployeePersonal['education']
              >['level'],
              institution: text(f.institution),
              specialization: text(f.specialization),
              graduationYear: num(f.graduationYear),
              grade: text(f.grade),
            },
      experience: experience.map((r) => ({
        employer: r.employer.trim(),
        position: text(r.position),
        from: date(r.from),
        to: date(r.to),
        leavingReason: text(r.leavingReason),
      })),
      drivingLicenses: drivingLicenses.map((r) => ({
        class: r.class.trim(),
        expiry: date(r.expiry),
      })),
      certifications,
      references: references.map((r) => ({
        name: r.name.trim(),
        relationship: text(r.relationship),
        phone: text(r.phone),
      })),
      version: employee.version,
    };
    try {
      await save.mutateAsync(body);
      toast.success(t('employees.personal.updated'));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  const textBox = (
    key: TextKey,
    label: string,
    opts: { dir?: 'ltr'; type?: string; max?: number } = {},
  ): JSX.Element => (
    <Field label={label}>
      <Input
        value={f[key]}
        onChange={(e) => set(key, e.target.value)}
        type={opts.type ?? 'text'}
        maxLength={opts.max ?? 200}
        {...(opts.dir === undefined ? {} : { dir: opts.dir })}
      />
    </Field>
  );
  const choice = (
    key: TextKey,
    label: string,
    values: readonly string[],
    prefix: string,
  ): JSX.Element => (
    <Field label={label}>
      <Select value={f[key]} onChange={(e) => set(key, e.target.value)}>
        <option value="">—</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {t(`${prefix}.${v}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
  const addressBoxes = (key: 'officialAddress' | 'currentAddress'): JSX.Element[] =>
    (['line1', 'line2', 'city', 'governorate', 'postalCode'] as const).map((field) => (
      <Field key={field} label={t(`applicants.form.${field}`)}>
        <Input
          value={f[key][field]}
          onChange={(e) => setAddress(key, field, e.target.value)}
          maxLength={300}
        />
      </Field>
    ));
  const removeButton = (onClick: () => void): JSX.Element => (
    <div className="flex items-end">
      <Button size="sm" variant="ghost" onClick={onClick}>
        {t('common.remove')}
      </Button>
    </div>
  );
  const addButton = (onClick: () => void): JSX.Element => (
    <div className="flex items-end">
      <Button size="sm" variant="secondary" onClick={onClick}>
        {t('applicants.form.addRow')}
      </Button>
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={t('employees.personal.editAllTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={emptyEverything} disabled={save.isPending}>
            {t('employees.personal.emptyAll')}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button loading={save.isPending} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t('employees.personal.editAllHint')}
        </p>

        <Section title={t('employees.personal.identity')}>
          {textBox('fullNameAr', t('applicants.form.fullNameAr'))}
          {textBox('fullNameEn', t('applicants.form.fullNameEn'), { dir: 'ltr' })}
          <Field
            label={t('applicants.form.nationalId')}
            {...(showNationalIdError ? { error: t('applicants.validation.nationalId') } : {})}
          >
            {deleteNationalId ? (
              <div className="flex items-center gap-2">
                <span className="text-sm text-rose-600 dark:text-rose-400">
                  {t('employees.personal.nationalIdWillDelete')}
                </span>
                <Button size="sm" variant="ghost" onClick={() => setDeleteNationalId(false)}>
                  {t('employees.personal.nationalIdKeep')}
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  value={nationalId}
                  onChange={(e) => onNationalId(e.target.value)}
                  dir="ltr"
                  maxLength={14}
                  placeholder={masked ?? ''}
                />
                {masked !== null && (
                  <Button size="sm" variant="ghost" onClick={() => setDeleteNationalId(true)}>
                    {t('employees.personal.nationalIdDelete')}
                  </Button>
                )}
              </div>
            )}
          </Field>
          {textBox('birthDate', t('applicants.detail.birthDate'), { type: 'date' })}
          {choice('gender', t('applicants.detail.gender'), GENDERS, 'applicants.gender')}
          {textBox('nationality', t('applicants.form.nationality'), { max: 100 })}
          {textBox('placeOfBirth', t('employees.personal.placeOfBirth'), { max: 100 })}
          {choice(
            'maritalStatus',
            t('applicants.form.maritalStatus'),
            MARITAL_STATUSES,
            'applicants.marital',
          )}
          {textBox('religion', t('applicants.form.religion'), { max: 100 })}
          {textBox('nationalIdExpiry', t('applicants.form.nationalIdExpiry'), { type: 'date' })}
          {textBox('dependentsCount', t('applicants.form.dependents'), {
            type: 'number',
            dir: 'ltr',
            max: 2,
          })}
        </Section>

        <Section title={t('applicants.form.contact')}>
          {textBox('primaryPhone', t('applicants.form.primaryPhone'), { dir: 'ltr', max: 30 })}
          {textBox('secondaryPhone', t('applicants.form.secondaryPhone'), { dir: 'ltr', max: 30 })}
          {textBox('email', t('applicants.form.email'), { dir: 'ltr', type: 'email' })}
          {choice(
            'preferredContactChannel',
            t('applicants.form.preferredChannel'),
            CONTACT_CHANNELS,
            'applicants.contactChannel',
          )}
        </Section>

        <Section title={t('applicants.form.officialAddress')}>
          {addressBoxes('officialAddress')}
        </Section>
        <Section title={t('applicants.form.currentAddress')}>
          {addressBoxes('currentAddress')}
        </Section>

        <Section title={t('applicants.form.education')}>
          {choice(
            'educationLevel',
            t('applicants.form.educationLevel'),
            EDUCATION_LEVELS,
            'applicants.education',
          )}
          {textBox('institution', t('applicants.form.institution'))}
          {textBox('specialization', t('applicants.form.specialization'))}
          {textBox('graduationYear', t('applicants.form.graduationYear'), {
            type: 'number',
            dir: 'ltr',
            max: 4,
          })}
          {textBox('grade', t('applicants.form.grade'), { max: 50 })}
        </Section>

        <Section title={t('applicants.form.military')}>
          {choice(
            'militaryStatus',
            t('applicants.form.militaryStatus'),
            MILITARY_STATUSES,
            'applicants.military',
          )}
          {textBox('militaryCertificateRef', t('employees.personal.certificateRef'), { max: 100 })}
          {textBox('militaryCompletedAt', t('applicants.form.completedAt'), { type: 'date' })}
        </Section>

        <Section title={t('applicants.form.experience')}>
          {f.experience.map((r, i) => (
            <div
              key={i}
              className="col-span-full grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6"
            >
              <Field label={t('applicants.form.employer')}>
                <Input
                  value={r.employer}
                  onChange={(e) => setRow('experience', i, { employer: e.target.value })}
                  maxLength={200}
                />
              </Field>
              <Field label={t('applicants.form.position')}>
                <Input
                  value={r.position}
                  onChange={(e) => setRow('experience', i, { position: e.target.value })}
                  maxLength={200}
                />
              </Field>
              <Field label={t('employees.personal.from')}>
                <Input
                  type="date"
                  value={r.from}
                  onChange={(e) => setRow('experience', i, { from: e.target.value })}
                />
              </Field>
              <Field label={t('employees.personal.to')}>
                <Input
                  type="date"
                  value={r.to}
                  onChange={(e) => setRow('experience', i, { to: e.target.value })}
                />
              </Field>
              <Field label={t('applicants.form.leavingReason')}>
                <Input
                  value={r.leavingReason}
                  onChange={(e) => setRow('experience', i, { leavingReason: e.target.value })}
                  maxLength={500}
                />
              </Field>
              {removeButton(() => dropRow('experience', i))}
            </div>
          ))}
          {addButton(() =>
            set('experience', [
              ...f.experience,
              { employer: '', position: '', from: '', to: '', leavingReason: '' },
            ]),
          )}
        </Section>

        <Section title={t('applicants.form.licenses')}>
          {f.drivingLicenses.map((r, i) => (
            <div key={i} className="col-span-full grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={t('applicants.form.licenseClass')}>
                <Input
                  value={r.class}
                  onChange={(e) => setRow('drivingLicenses', i, { class: e.target.value })}
                  maxLength={50}
                />
              </Field>
              <Field label={t('employees.personal.expiry')}>
                <Input
                  type="date"
                  value={r.expiry}
                  onChange={(e) => setRow('drivingLicenses', i, { expiry: e.target.value })}
                />
              </Field>
              {removeButton(() => dropRow('drivingLicenses', i))}
            </div>
          ))}
          {addButton(() =>
            set('drivingLicenses', [...f.drivingLicenses, { class: '', expiry: '' }]),
          )}
        </Section>

        <Section title={t('applicants.form.certifications')}>
          {f.certifications.map((c, i) => (
            <div key={i} className="flex items-end gap-2">
              <Field label={t('applicants.form.certifications')}>
                <Input
                  value={c}
                  onChange={(e) =>
                    set(
                      'certifications',
                      f.certifications.map((x, j) => (j === i ? e.target.value : x)),
                    )
                  }
                  maxLength={200}
                />
              </Field>
              {removeButton(() => dropRow('certifications', i))}
            </div>
          ))}
          {addButton(() => set('certifications', [...f.certifications, '']))}
        </Section>

        <Section title={t('applicants.form.references')}>
          {f.references.map((r, i) => (
            <div key={i} className="col-span-full grid grid-cols-1 gap-3 sm:grid-cols-4">
              <Field label={t('applicants.form.refName')}>
                <Input
                  value={r.name}
                  onChange={(e) => setRow('references', i, { name: e.target.value })}
                  maxLength={200}
                />
              </Field>
              <Field label={t('applicants.form.relationship')}>
                <Input
                  value={r.relationship}
                  onChange={(e) => setRow('references', i, { relationship: e.target.value })}
                  maxLength={100}
                />
              </Field>
              <Field label={t('applicants.form.phone')}>
                <Input
                  value={r.phone}
                  onChange={(e) => setRow('references', i, { phone: e.target.value })}
                  dir="ltr"
                  maxLength={30}
                />
              </Field>
              {removeButton(() => dropRow('references', i))}
            </div>
          ))}
          {addButton(() =>
            set('references', [...f.references, { name: '', relationship: '', phone: '' }]),
          )}
        </Section>
      </div>
    </Dialog>
  );
};
