// Applicant create/edit form (manual entry + OCR assist). Reuses the shared form primitives.
//
// Validation is LIVE: a field is checked when you leave it, so the mistake is named next to the
// field that made it rather than in a list at the bottom after a failed save. Saving re-checks
// everything and jumps to the first bad field. The rules live in `applicant-validation.ts` and
// come from `@ecms/contracts` — the same predicates the API validates with, so the form never
// accepts something the server will reject.
//
// Builds a RegisterApplicant (create) or UpdateApplicant (edit) payload; identity number /
// nationality are create-only (edits to the National ID go through the verify-identity flow).
import { useState } from 'react';
import {
  CONTACT_CHANNELS,
  EDUCATION_LEVELS,
  EGYPT_GOVERNORATES,
  MARITAL_STATUSES,
  MILITARY_STATUSES,
  NATIONALITY_EGYPTIAN,
  NATIONALITY_LABELS,
  RELIGIONS,
  asciiDigits,
  citiesOfGovernorate,
  findGovernorate,
  isQuadrupleName,
  normalizeEgyptianPhone,
  normalizeReligion,
  parseNationalId,
  type Address,
  type ApplicantDto,
  type RegisterApplicant,
  type UpdateApplicant,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { formatDate } from '../../../../../shared/lib/format';
import { validationDetails } from '../../../../../shared/lib/errors';
import { CardBody } from '../../../../../shared/ui/Card';
import { MoneyInput } from '../../../../../shared/ui/MoneyInput';
import { Button } from '../../../../../shared/ui/Button';
import { Combobox } from '../../../../../shared/ui/Combobox';
import { Field, Input, Select, Checkbox, Form, FormActions } from '../../../../../shared/ui/form';
import { SearchableSelect } from '../../../../../shared/ui/SearchableSelect';
import {
  BadgeIcon,
  BriefcaseIcon,
  ClipboardIcon,
  PhoneIcon,
  PinIcon,
  PlusIcon,
  ShieldIcon,
  StarIcon,
  TrashIcon,
  TruckIcon,
  UserIcon,
  UsersIcon,
} from '../../../../../shared/ui/icons';
import {
  FormSection,
  FormSectionNav,
  type FormSectionItem,
} from '../../../../../shared/ui/FormSection';
import {
  transliterateArabicName,
  type NationalIdPhotos,
  type NationalIdReviewData,
} from '../../../../../shared/national-id';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import {
  ApplicantNationalIdOcr,
  cardFilesToRegister,
  type ScannedCardFile,
} from './ApplicantNationalIdOcr';
import {
  firstErrorField,
  validateField,
  validateForm,
  type AddressForm,
  type FieldErrors,
  type FieldName,
  type FormState,
} from './applicant-validation';

const emptyAddress = (): AddressForm => ({
  line1: '',
  line2: '',
  city: '',
  governorate: '',
  postalCode: '',
});

const GOVERNORATE_NAMES = EGYPT_GOVERNORATES.map((g) => g.ar);

/** The catalog list, plus a place typed in that the catalog does not hold, so it stays shown. */
const withTyped = (options: readonly string[], value: string): string[] =>
  value.trim() === '' || options.includes(value) ? [...options] : [value, ...options];

/** A governorate spelled any way the data might carry it, rendered as the catalog spells it.
 *  Empty when the catalog does not know it — callers decide what an unknown place means. */
const toCatalogGovernorate = (value: string): string => findGovernorate(value)?.ar ?? '';

/** Reading a STORED address: an unrecognised governorate is kept verbatim. A record written
 *  before the catalog existed must not be blanked by the act of opening it for editing. */
const storedGovernorate = (value: string): string => toCatalogGovernorate(value) || value.trim();

const fromDto = (a: ApplicantDto): FormState => ({
  fullNameAr: a.fullNameAr,
  fullNameEn: a.fullNameEn ?? '',
  nationalId: '',
  nationality: a.nationality,
  maritalStatus: a.maritalStatus ?? '',
  religion: a.religion ?? '',
  motherName: a.motherName ?? '',
  nationalIdExpiry: a.nationalIdExpiry === null ? '' : a.nationalIdExpiry.slice(0, 10),
  dependentsCount: a.dependentsCount === null ? '' : String(a.dependentsCount),
  primaryPhone: a.contact.primaryPhone,
  secondaryPhone: a.contact.secondaryPhone ?? '',
  email: a.contact.email ?? '',
  preferredContactChannel: a.contact.preferredContactChannel ?? '',
  officialAddress:
    a.officialAddress === null
      ? emptyAddress()
      : {
          ...emptyAddress(),
          ...a.officialAddress,
          governorate: storedGovernorate(a.officialAddress.governorate),
          line2: a.officialAddress.line2 ?? '',
          postalCode: a.officialAddress.postalCode ?? '',
        },
  currentAddress:
    a.currentAddress === null
      ? emptyAddress()
      : {
          ...emptyAddress(),
          ...a.currentAddress,
          governorate: storedGovernorate(a.currentAddress.governorate),
          line2: a.currentAddress.line2 ?? '',
          postalCode: a.currentAddress.postalCode ?? '',
        },
  expectedSalaryAmount: a.expectedSalary === null ? '' : String(a.expectedSalary.amount),
  expectedSalaryCurrency: a.expectedSalary?.currency ?? 'EGP',
  earliestStartDate: a.earliestStartDate === null ? '' : a.earliestStartDate.slice(0, 10),
  willingToRelocate: a.willingToRelocate,
  willingToTravel: a.willingToTravel,
  willingToShiftWork: a.willingToShiftWork,
  educationLevel: a.education?.level ?? '',
  educationInstitution: a.education?.institution ?? '',
  educationSpecialization: a.education?.specialization ?? '',
  educationGraduationYear:
    a.education?.graduationYear === undefined ? '' : String(a.education.graduationYear),
  educationGrade: a.education?.grade ?? '',
  militaryStatus: a.military?.status ?? '',
  militaryCompletedAt:
    a.military?.completedAt === undefined ? '' : a.military.completedAt.slice(0, 10),
  experience: a.experience.map((e) => ({
    employer: e.employer,
    position: e.position ?? '',
    from: e.from === undefined ? '' : e.from.slice(0, 10),
    to: e.to === undefined ? '' : e.to.slice(0, 10),
    leavingReason: e.leavingReason ?? '',
  })),
  drivingLicenses: a.drivingLicenses.map((l) => ({
    class: l.class,
    expiry: l.expiry === undefined ? '' : l.expiry.slice(0, 10),
  })),
  references: a.references.map((r) => ({
    name: r.name,
    relationship: r.relationship ?? '',
    phone: r.phone ?? '',
  })),
  certifications: a.certifications.join(', '),
});

const emptyForm = (): FormState => ({
  fullNameAr: '',
  fullNameEn: '',
  nationalId: '',
  nationality: NATIONALITY_EGYPTIAN,
  maritalStatus: '',
  religion: '',
  motherName: '',
  nationalIdExpiry: '',
  dependentsCount: '',
  primaryPhone: '',
  secondaryPhone: '',
  email: '',
  preferredContactChannel: '',
  officialAddress: emptyAddress(),
  currentAddress: emptyAddress(),
  expectedSalaryAmount: '',
  expectedSalaryCurrency: 'EGP',
  earliestStartDate: '',
  willingToRelocate: false,
  willingToTravel: false,
  willingToShiftWork: false,
  educationLevel: '',
  educationInstitution: '',
  educationSpecialization: '',
  educationGraduationYear: '',
  educationGrade: '',
  militaryStatus: '',
  militaryCompletedAt: '',
  experience: [],
  drivingLicenses: [],
  references: [],
  certifications: '',
});

const str = (v: string): string | undefined => (v.trim() === '' ? undefined : v.trim());
const num = (v: string): number | undefined => (v.trim() === '' ? undefined : Number(v));

/** Folds the spellings a card and a catalog disagree on: hamzas, alef maqsura, ta marbuta. */
const foldArabic = (v: string): string =>
  v
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The catalog city of `governorate` named in a card's address line, if any. Whole words only, and
 * the longest name wins (so «قنا الجديدة» beats «قنا»); the governorate's own capital counts only
 * when no other city of it is named, since a line usually ends with the governorate's name.
 */
export const cityInAddressLine = (governorate: string, line: string): string | undefined => {
  const text = ` ${foldArabic(line)} `;
  const named = citiesOfGovernorate(governorate)
    .filter((c) => text.includes(` ${foldArabic(c)} `))
    .sort((a, b) => b.length - a.length);
  return named.find((c) => foldArabic(c) !== foldArabic(governorate)) ?? named[0];
};

/**
 * The governorate a card's address line ends with, if any — matched as whole words against the
 * catalog, the one named LAST winning (a line reads street, district, city, governorate).
 */
export const placeInAddressLine = (line: string): { governorate: string } | undefined => {
  const text = ` ${foldArabic(line)} `;
  let best: { governorate: string; at: number } | undefined;
  for (const g of EGYPT_GOVERNORATES) {
    const at = text.lastIndexOf(` ${foldArabic(g.ar)} `);
    if (at >= 0 && (best === undefined || at > best.at)) best = { governorate: g.ar, at };
  }
  return best === undefined ? undefined : { governorate: best.governorate };
};

// A partial address is kept — none of its parts is required (only name, phone, National ID are).
const buildAddress = (a: AddressForm): Address | undefined => {
  if ([a.line1, a.city, a.governorate, a.line2].every((v) => v.trim() === '')) return undefined;
  return {
    line1: a.line1.trim(),
    city: a.city.trim(),
    governorate: a.governorate.trim(),
    ...(str(a.line2) === undefined ? {} : { line2: a.line2.trim() }),
    ...(str(a.postalCode) === undefined ? {} : { postalCode: a.postalCode.trim() }),
  };
};

const buildCommon = (f: FormState): Record<string, unknown> => {
  const official = buildAddress(f.officialAddress);
  const current = buildAddress(f.currentAddress);
  const experience = f.experience
    .filter((e) => e.employer.trim() !== '')
    .map((e) => ({
      employer: e.employer.trim(),
      ...(str(e.position) ? { position: e.position.trim() } : {}),
      ...(str(e.from) ? { from: e.from } : {}),
      ...(str(e.to) ? { to: e.to } : {}),
      ...(str(e.leavingReason) ? { leavingReason: e.leavingReason.trim() } : {}),
    }));
  const drivingLicenses = f.drivingLicenses
    .filter((l) => l.class.trim() !== '')
    .map((l) => ({ class: l.class.trim(), ...(str(l.expiry) ? { expiry: l.expiry } : {}) }));
  const references = f.references
    .filter((r) => r.name.trim() !== '')
    .map((r) => ({
      name: r.name.trim(),
      ...(str(r.relationship) ? { relationship: r.relationship.trim() } : {}),
      ...(str(r.phone) ? { phone: r.phone.trim() } : {}),
    }));
  const certifications = f.certifications
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c !== '');
  return {
    fullNameAr: f.fullNameAr.trim(),
    ...(str(f.fullNameEn) ? { fullNameEn: f.fullNameEn.trim() } : {}),
    contact: {
      primaryPhone: f.primaryPhone.trim(),
      ...(str(f.secondaryPhone) ? { secondaryPhone: f.secondaryPhone.trim() } : {}),
      ...(str(f.email) ? { email: f.email.trim() } : {}),
      ...(f.preferredContactChannel === ''
        ? {}
        : { preferredContactChannel: f.preferredContactChannel }),
    },
    ...(official === undefined ? {} : { officialAddress: official }),
    ...(current === undefined ? {} : { currentAddress: current }),
    ...(num(f.expectedSalaryAmount) === undefined
      ? {}
      : {
          expectedSalary: {
            amount: num(f.expectedSalaryAmount),
            currency: f.expectedSalaryCurrency,
          },
        }),
    ...(str(f.earliestStartDate) ? { earliestStartDate: f.earliestStartDate } : {}),
    willingToRelocate: f.willingToRelocate,
    willingToTravel: f.willingToTravel,
    willingToShiftWork: f.willingToShiftWork,
    ...(f.educationLevel === ''
      ? {}
      : {
          education: {
            level: f.educationLevel,
            ...(str(f.educationInstitution) ? { institution: f.educationInstitution.trim() } : {}),
            ...(str(f.educationSpecialization)
              ? { specialization: f.educationSpecialization.trim() }
              : {}),
            ...(num(f.educationGraduationYear) === undefined
              ? {}
              : { graduationYear: num(f.educationGraduationYear) }),
            ...(str(f.educationGrade) ? { grade: f.educationGrade.trim() } : {}),
          },
        }),
    ...(f.militaryStatus === ''
      ? {}
      : {
          military: {
            status: f.militaryStatus,
            ...(str(f.militaryCompletedAt) ? { completedAt: f.militaryCompletedAt } : {}),
          },
        }),
    ...(experience.length > 0 ? { experience } : {}),
    ...(drivingLicenses.length > 0 ? { drivingLicenses } : {}),
    ...(references.length > 0 ? { references } : {}),
    ...(certifications.length > 0 ? { certifications } : {}),
  };
};

export const ApplicantForm = ({
  mode,
  initial,
  internalSourceId,
  submitting,
  presetRequisitionId,
  presetBranchId,
  onSubmit,
  onCancel,
}: {
  mode: 'create' | 'edit';
  initial?: ApplicantDto;
  /**
   * Where an internally-registered applicant is recorded as coming from. Configured once on the
   * intake-form page instead of re-picked on every registration — see PR "recruitment form".
   */
  internalSourceId: string | null;
  submitting: boolean;
  /** Supplied by context (URL) for create — the future Requisitions screen deep-links here. */
  presetRequisitionId?: string | undefined;
  presetBranchId?: string | undefined;
  onSubmit: (body: RegisterApplicant | UpdateApplicant) => Promise<void>;
  onCancel: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const [f, setF] = useState<FormState>(initial === undefined ? emptyForm() : fromDto(initial));
  const [errors, setErrors] = useState<{ field?: string; message: string }[]>([]);
  const [fieldErr, setFieldErr] = useState<FieldErrors>({});

  const [extracted, setExtracted] = useState(false);

  const set = (patch: Partial<FormState>): void => setF((prev) => ({ ...prev, ...patch }));
  const setAddr = (
    which: 'officialAddress' | 'currentAddress',
    patch: Partial<AddressForm>,
  ): void => setF((prev) => ({ ...prev, [which]: { ...prev[which], ...patch } }));

  /**
   * Tidy a phone the moment its field is left: "+20 10 1234-5678" and "٠١٠١٢٣٤٥٦٧٨" are the same
   * number as "01012345678", and the server stores the tidy form either way — so the field should
   * show what will actually be saved rather than leave the two disagreeing.
   */
  const tidyPhone = (which: 'primaryPhone' | 'secondaryPhone'): void =>
    setF((prev) => {
      const clean = normalizeEgyptianPhone(prev[which]);
      return clean === null || clean === prev[which] ? prev : { ...prev, [which]: clean };
    });

  /** Check one field and keep — or clear — its message. Called when the field loses focus. */
  const check = (name: FieldName, value: string): void =>
    setFieldErr((prev) => {
      const problem = validateField(name, value);
      if (problem === prev[name]) return prev;
      const next = { ...prev };
      if (problem === undefined) delete next[name];
      else next[name] = problem;
      return next;
    });

  /** Wire a text field: id for the jump-to-error scroll, red ring + message, on-blur check. */
  const bind = (
    name: FieldName,
    value: string,
  ): { id: string; error: boolean; onBlur: () => void } => ({
    id: name,
    error: fieldErr[name] !== undefined,
    onBlur: () => check(name, value),
  });
  const msg = (name: FieldName): string | undefined => {
    const key = fieldErr[name];
    return key === undefined ? undefined : t(key);
  };

  // Deterministic National-ID derivation (birth date / gender / governorate) — computed from the
  // number, never OCR'd. Recomputes live as the number is typed or extracted (§ value-objects).
  const derived = parseNationalId(f.nationalId.trim());

  // Setting the Arabic name auto-suggests an English transliteration ONLY while the English field
  // is still empty — never clobbering a value the user (or OCR) already provided. Editable after.
  const setArabicName = (value: string): void =>
    setF((prev) => ({
      ...prev,
      fullNameAr: value,
      fullNameEn: prev.fullNameEn.trim() === '' ? transliterateArabicName(value) : prev.fullNameEn,
    }));

  /** Populate the form from the reviewed National-ID data (after the user confirms the OCR review).
   *  Reviewed values win; empty fields leave the current form value untouched. */
  // The scanned card images, held only until the register call can name them: the applicant does
  // not exist while the scan runs, so the server files them once it does.
  const [cardFileIds, setCardFileIds] = useState<ScannedCardFile[]>([]);
  // The photos picked for each side, read or not: the card is kept even if nobody pressed «extract».
  const [cardPhotos, setCardPhotos] = useState<NationalIdPhotos>({ front: null, back: null });
  const [uploadingCards, setUploadingCards] = useState(false);

  const applyReview = (r: NationalIdReviewData): void => {
    setExtracted(true);
    setF((prev) => {
      // The card's governorate arrives as free text (or as an English name derived from the
      // number); resolve it to the catalog so the city list below it is the right one.
      // The address line names where the person LIVES; the governorate derived from the number is
      // where they were BORN. When the line names a governorate, it wins.
      const place = placeInAddressLine(r.addressLine);
      const governorate =
        place?.governorate ??
        (toCatalogGovernorate(r.governorate) || prev.officialAddress.governorate);
      const city = r.city.trim();
      return {
        ...prev,
        fullNameAr: r.fullNameAr.trim() === '' ? prev.fullNameAr : r.fullNameAr.trim(),
        fullNameEn: r.fullNameEn.trim() === '' ? prev.fullNameEn : r.fullNameEn.trim(),
        nationalId: r.nationalId.trim() === '' ? prev.nationalId : r.nationalId.trim(),
        ...(r.maritalStatus === '' ? {} : { maritalStatus: r.maritalStatus }),
        religion: normalizeReligion(r.religion) ?? prev.religion,
        nationalIdExpiry: r.nationalIdExpiry === '' ? prev.nationalIdExpiry : r.nationalIdExpiry,
        officialAddress: {
          ...prev.officialAddress,
          line1: r.addressLine.trim() === '' ? prev.officialAddress.line1 : r.addressLine.trim(),
          governorate,
          // Only keep the read city when the catalog agrees it belongs to that governorate;
          // otherwise leave the picker empty rather than store a place that does not exist.
          // A card rarely prints the city on a line of its own: when none was read, the city is
          // looked for inside the address line itself («… مركز فرشوط قنا» → فرشوط).
          city: citiesOfGovernorate(governorate).includes(city)
            ? city
            : (cityInAddressLine(governorate, r.addressLine) ?? prev.officialAddress.city),
        },
      };
    });
  };

  const submit = async (): Promise<void> => {
    const found = validateForm(f, mode);
    setFieldErr(found);
    const first = firstErrorField(found);
    if (first !== undefined) {
      const el = document.getElementById(first);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el as HTMLElement | null)?.focus?.({ preventScroll: true });
      return;
    }

    const common = buildCommon(f);
    // Every card photo picked is filed with the applicant, read or not: a side the scan already
    // uploaded is reused, a side never read is uploaded now. If that fails nothing is registered,
    // rather than an applicant saved without the card HR just gave.
    let cards: ScannedCardFile[] = [];
    if (mode === 'create') {
      setUploadingCards(true);
      try {
        cards = await cardFilesToRegister(cardPhotos, cardFileIds);
      } catch {
        toast.error(t('applicants.form.cardUploadFailed'));
        return;
      } finally {
        setUploadingCards(false);
      }
    }
    let body: RegisterApplicant | UpdateApplicant;
    if (mode === 'create') {
      const identity = {
        fullNameAr: f.fullNameAr.trim(),
        ...(str(f.fullNameEn) ? { fullNameEn: f.fullNameEn.trim() } : {}),
        // Sent even when blank. Omitting it makes Zod report a MISSING key, which arrives as a
        // form-level error with no field to attach to; sending the empty string makes it a
        // `nationalId` error, which `msg('nationalId')` renders under the input the person is
        // looking at. `NationalIdSchema` trims and folds digits, so whitespace fails the same way.
        nationalId: f.nationalId.trim(),
        nationality: f.nationality.trim() === '' ? NATIONALITY_EGYPTIAN : f.nationality.trim(),
        ...(f.maritalStatus === '' ? {} : { maritalStatus: f.maritalStatus }),
        ...(str(f.religion) ? { religion: f.religion.trim() } : {}),
        ...(str(f.motherName) ? { motherName: f.motherName.trim() } : {}),
        ...(str(f.nationalIdExpiry) ? { nationalIdExpiry: f.nationalIdExpiry } : {}),
        ...(num(f.dependentsCount) === undefined
          ? {}
          : { dependentsCount: num(f.dependentsCount) }),
      };
      const rest = Object.fromEntries(
        Object.entries(common).filter(([k]) => k !== 'fullNameAr' && k !== 'fullNameEn'),
      );
      body = {
        // Requisition is OPTIONAL — a direct intake has no linked Job Request; it is only sent
        // when provided by context (the future Requisitions screen deep-links here).
        ...(presetRequisitionId !== undefined && presetRequisitionId.trim() !== ''
          ? { jobRequisitionId: presetRequisitionId.trim() }
          : {}),
        ...(presetBranchId !== undefined && presetBranchId.trim() !== ''
          ? { branchId: presetBranchId.trim() }
          : {}),
        ...(cards.length === 0
          ? {}
          : {
              nationalIdCardFileIds: cards.map((c) => c.id),
              nationalIdCardSides: cards.map((c) => c.side),
            }),
        // With no internal source set up, the server files it as a direct registration.
        ...(internalSourceId === null ? {} : { sourceId: internalSourceId }),
        intakeChannel: 'internal',
        identity,
        ...rest,
      } as unknown as RegisterApplicant;
    } else {
      body = {
        ...common,
        ...(str(f.motherName) ? { motherName: f.motherName.trim() } : {}),
        version: initial?.version ?? 0,
      } as unknown as UpdateApplicant;
    }

    try {
      setErrors([]);
      await onSubmit(body);
    } catch (error) {
      setErrors(validationDetails(error));
    }
  };

  const sectionCls = 'grid grid-cols-1 gap-4 sm:grid-cols-2';

  /** Address block — governorate first, then the cities that belong to it (§ owner request). */
  const addressBlock = (which: 'officialAddress' | 'currentAddress'): JSX.Element => {
    const a = f[which];
    const cities = citiesOfGovernorate(a.governorate);
    return (
      <div key={which}>
        <p className="mb-2 text-sm font-medium text-slate-600 dark:text-slate-300">
          {t(`applicants.form.${which}`)}
        </p>
        <div className={sectionCls}>
          <Field label={t('applicants.form.governorate')} error={msg(`${which}.governorate`)}>
            <Combobox
              id={`${which}.governorate`}
              value={a.governorate}
              options={withTyped(GOVERNORATE_NAMES, a.governorate)}
              // A place the catalog does not hold can still be written down, as typed.
              onCreate={(typed) => setAddr(which, { governorate: typed.trim(), city: '' })}
              createLabel={(typed) => t('batches.incomplete.addPlace', { name: typed })}
              onChange={(governorate) =>
                // Only a real change invalidates the city; re-picking the same governorate
                // (or clearing the box and choosing it again) must not throw a valid city away.
                setAddr(
                  which,
                  governorate === a.governorate ? { governorate } : { governorate, city: '' },
                )
              }
              onBlur={() => check(`${which}.governorate`, a.governorate)}
              error={fieldErr[`${which}.governorate`] !== undefined}
              placeholder={t('applicants.form.selectGovernorate')}
              emptyText={t('common.noResults')}
              clearLabel={t('common.clear')}
            />
          </Field>
          <Field
            label={t('applicants.form.city')}
            error={msg(`${which}.city`)}
            hint={a.governorate === '' ? t('applicants.form.cityNeedsGovernorate') : undefined}
          >
            <Combobox
              id={`${which}.city`}
              value={a.city}
              options={withTyped(cities, a.city)}
              onCreate={(typed) => setAddr(which, { city: typed.trim() })}
              createLabel={(typed) => t('batches.incomplete.addPlace', { name: typed })}
              onChange={(city) => setAddr(which, { city })}
              onBlur={() => check(`${which}.city`, a.city)}
              error={fieldErr[`${which}.city`] !== undefined}
              disabled={a.governorate === ''}
              placeholder={t('applicants.form.selectCity')}
              emptyText={t('common.noResults')}
              clearLabel={t('common.clear')}
            />
          </Field>
          <Field label={t('applicants.form.line1')} error={msg(`${which}.line1`)}>
            <Input
              value={a.line1}
              onChange={(e) => setAddr(which, { line1: e.target.value })}
              {...bind(`${which}.line1`, a.line1)}
            />
          </Field>
          <Field label={t('applicants.form.line2')}>
            <Input value={a.line2} onChange={(e) => setAddr(which, { line2: e.target.value })} />
          </Field>
          <Field
            label={t('applicants.form.postalCode')}
            error={msg(`${which}.postalCode`)}
            hint={t('applicants.form.postalCodeHint')}
          >
            <Input
              value={a.postalCode}
              // Digits only, five of them: pasting a mixed string keeps its digits rather than
              // letting `maxLength` clip the letters first and swallow most of the number.
              onChange={(e) =>
                setAddr(which, {
                  postalCode: asciiDigits(e.target.value).replace(/\D/g, '').slice(0, 5),
                })
              }
              dir="ltr"
              inputMode="numeric"
              {...bind(`${which}.postalCode`, a.postalCode)}
            />
          </Field>
        </div>
      </div>
    );
  };

  const sectionNav: FormSectionItem[] = [
    {
      id: 'applicant-identity',
      label: t('applicants.form.identity'),
      icon: <UserIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-contact',
      label: t('applicants.form.contact'),
      icon: <PhoneIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-addresses',
      label: t('applicants.form.addresses'),
      icon: <PinIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-preferences',
      label: t('applicants.form.preferences'),
      icon: <StarIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-education',
      label: t('applicants.form.education'),
      icon: <ClipboardIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-military',
      label: t('applicants.form.military'),
      icon: <ShieldIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-experience',
      label: t('applicants.form.experience'),
      icon: <BriefcaseIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-references',
      label: t('applicants.form.references'),
      icon: <UsersIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-licenses',
      label: t('applicants.form.licenses'),
      icon: <TruckIcon className="h-4 w-4" />,
    },
    {
      id: 'applicant-certifications',
      label: t('applicants.form.certifications'),
      icon: <BadgeIcon className="h-4 w-4" />,
    },
  ];

  return (
    <Form onSubmit={() => void submit()} className="applicant-form !space-y-5">
      {errors.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          <p className="mb-1 font-medium">{t('applicants.form.serverErrors')}</p>
          <ul className="list-inside list-disc space-y-0.5">
            {errors.map((e, i) => (
              <li key={i}>{e.field !== undefined ? `${e.field}: ${e.message}` : e.message}</li>
            ))}
          </ul>
        </div>
      )}

      {mode === 'create' && (
        <>
          <ApplicantNationalIdOcr
            onConfirm={applyReview}
            onScanned={setCardFileIds}
            onPhotosChange={setCardPhotos}
          />
          {extracted && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
              {t('applicants.ocr.reviewBanner')}
            </p>
          )}
        </>
      )}

      <FormSectionNav items={sectionNav} />

      <FormSection
        id="applicant-identity"
        index={1}
        icon={<UserIcon className="h-5 w-5" />}
        title={t('applicants.form.identity')}
      >
        <CardBody className={sectionCls}>
          <Field
            label={t('applicants.form.fullNameAr')}
            required
            error={msg('fullNameAr')}
            // Advisory only. Every official form this company sends out is filled in with the
            // quadruple name, and a sheet that leaves with two parts comes back refused — but a
            // three-part name is somebody's real name, so this warns and never blocks.
            warning={
              f.fullNameAr.trim() !== '' && !isQuadrupleName(f.fullNameAr)
                ? t('applicants.form.fullNameArNotQuadruple')
                : undefined
            }
            hint={t('applicants.form.fullNameArHint')}
          >
            <Input
              value={f.fullNameAr}
              onChange={(e) =>
                mode === 'create'
                  ? setArabicName(e.target.value)
                  : set({ fullNameAr: e.target.value })
              }
              {...bind('fullNameAr', f.fullNameAr)}
            />
          </Field>
          <Field
            label={t('applicants.form.fullNameEn')}
            error={msg('fullNameEn')}
            hint={mode === 'create' ? t('applicants.form.fullNameEnHint') : undefined}
          >
            <Input
              value={f.fullNameEn}
              onChange={(e) => set({ fullNameEn: e.target.value })}
              dir="ltr"
              {...bind('fullNameEn', f.fullNameEn)}
            />
          </Field>
          {mode !== 'create' && (
            // Editing: the identity block below is read from the card at registration and is not
            // re-typed here — but the mother's name is entered by hand, so it stays editable.
            <Field
              label={t('applicants.form.motherName')}
              hint={t('applicants.form.motherNameHint')}
            >
              <Input
                value={f.motherName}
                onChange={(e) => set({ motherName: e.target.value })}
                maxLength={200}
              />
            </Field>
          )}
          {mode === 'create' && (
            <>
              <Field
                label={t('applicants.form.nationalId')}
                required
                error={msg('nationalId')}
                hint={t('applicants.form.nationalIdHint')}
              >
                <Input
                  value={f.nationalId}
                  onChange={(e) =>
                    set({ nationalId: asciiDigits(e.target.value).replace(/\D/g, '') })
                  }
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={14}
                  {...bind('nationalId', f.nationalId)}
                />
              </Field>
              <Field label={t('applicants.form.nationality')}>
                <SearchableSelect
                  value={f.nationality}
                  onChange={(nationality) => {
                    // The box can be emptied; a nationality is always held, so emptying keeps it.
                    if (nationality !== '') set({ nationality });
                  }}
                  options={Object.entries(NATIONALITY_LABELS).map(([value, label]) => ({
                    value,
                    label: locale === 'ar' ? label.ar : label.en,
                  }))}
                  ariaLabel={t('applicants.form.nationality')}
                />
              </Field>
              <Field label={t('applicants.form.maritalStatus')}>
                <Select
                  value={f.maritalStatus}
                  onChange={(e) =>
                    set({ maritalStatus: e.target.value as FormState['maritalStatus'] })
                  }
                >
                  <option value="">{t('applicants.form.unspecified')}</option>
                  {MARITAL_STATUSES.map((m) => (
                    <option key={m} value={m}>
                      {t(`applicants.marital.${m}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              {/* Asked for by the SECURITY CHECK form and by nothing else. Typed by hand: the OCR
                  seam does not carry it, so what is entered here is what the form prints. */}
              <Field
                label={t('applicants.form.motherName')}
                hint={t('applicants.form.motherNameHint')}
              >
                <Input
                  value={f.motherName}
                  onChange={(e) => set({ motherName: e.target.value })}
                  maxLength={200}
                />
              </Field>
              <Field label={t('applicants.form.religion')}>
                <Select value={f.religion} onChange={(e) => set({ religion: e.target.value })}>
                  <option value="">{t('applicants.form.unspecified')}</option>
                  {RELIGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  {/* A legacy value the catalog does not carry stays selectable rather than
                      silently turning into "unspecified" the next time the record is saved. */}
                  {f.religion !== '' && !RELIGIONS.some((r) => r === f.religion) && (
                    <option value={f.religion}>{f.religion}</option>
                  )}
                </Select>
              </Field>
              <Field label={t('applicants.form.nationalIdExpiry')}>
                <Input
                  type="date"
                  value={f.nationalIdExpiry}
                  onChange={(e) => set({ nationalIdExpiry: e.target.value })}
                  dir="ltr"
                />
              </Field>
              <Field label={t('applicants.form.dependents')} error={msg('dependentsCount')}>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={f.dependentsCount}
                  onChange={(e) => set({ dependentsCount: e.target.value })}
                  {...bind('dependentsCount', f.dependentsCount)}
                />
              </Field>
              {derived !== null && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40 sm:col-span-2">
                  <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {t('applicants.form.derivedFromNid')}
                  </p>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                    <div className="flex justify-between gap-2 sm:block">
                      <dt className="text-slate-500 dark:text-slate-400">
                        {t('applicants.detail.birthDate')}
                      </dt>
                      <dd className="font-medium text-slate-700 dark:text-slate-200">
                        {formatDate(derived.birthDate.toISOString(), locale)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 sm:block">
                      <dt className="text-slate-500 dark:text-slate-400">
                        {t('applicants.detail.gender')}
                      </dt>
                      <dd className="font-medium text-slate-700 dark:text-slate-200">
                        {t(`applicants.gender.${derived.gender}`)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 sm:block">
                      <dt className="text-slate-500 dark:text-slate-400">
                        {t('applicants.detail.governorate')}
                      </dt>
                      <dd className="font-medium text-slate-700 dark:text-slate-200">
                        {findGovernorate(derived.governorate)?.ar ?? derived.governorate}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </>
          )}
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-contact"
        index={2}
        icon={<PhoneIcon className="h-5 w-5" />}
        title={t('applicants.form.contact')}
      >
        <CardBody className={sectionCls}>
          <Field
            label={t('applicants.form.primaryPhone')}
            required
            error={msg('primaryPhone')}
            hint={t('applicants.form.phoneHint')}
          >
            <Input
              value={f.primaryPhone}
              onChange={(e) => set({ primaryPhone: e.target.value })}
              dir="ltr"
              inputMode="tel"
              {...bind('primaryPhone', f.primaryPhone)}
              onBlur={() => {
                tidyPhone('primaryPhone');
                check('primaryPhone', f.primaryPhone);
              }}
            />
          </Field>
          <Field label={t('applicants.form.secondaryPhone')} error={msg('secondaryPhone')}>
            <Input
              value={f.secondaryPhone}
              onChange={(e) => set({ secondaryPhone: e.target.value })}
              dir="ltr"
              inputMode="tel"
              {...bind('secondaryPhone', f.secondaryPhone)}
              onBlur={() => {
                tidyPhone('secondaryPhone');
                check('secondaryPhone', f.secondaryPhone);
              }}
            />
          </Field>
          <Field label={t('applicants.form.email')} error={msg('email')}>
            <Input
              type="email"
              value={f.email}
              onChange={(e) => set({ email: e.target.value })}
              dir="ltr"
              {...bind('email', f.email)}
            />
          </Field>
          <Field label={t('applicants.form.preferredChannel')}>
            <Select
              value={f.preferredContactChannel}
              onChange={(e) =>
                set({
                  preferredContactChannel: e.target.value as FormState['preferredContactChannel'],
                })
              }
            >
              <option value="">{t('applicants.form.unspecified')}</option>
              {CONTACT_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {t(`applicants.contactChannel.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-addresses"
        index={3}
        icon={<PinIcon className="h-5 w-5" />}
        title={t('applicants.form.addresses')}
      >
        <CardBody className="space-y-4">
          {(['officialAddress', 'currentAddress'] as const).map(addressBlock)}
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-preferences"
        index={4}
        icon={<StarIcon className="h-5 w-5" />}
        title={t('applicants.form.preferences')}
      >
        <CardBody className="space-y-4">
          <div className={sectionCls}>
            <Field label={t('applicants.form.expectedSalary')} error={msg('expectedSalaryAmount')}>
              <div className="flex gap-2">
                <MoneyInput
                  value={f.expectedSalaryAmount}
                  onChange={(next) => set({ expectedSalaryAmount: next })}
                  {...bind('expectedSalaryAmount', f.expectedSalaryAmount)}
                />
                <Input
                  className="w-24"
                  value={f.expectedSalaryCurrency}
                  onChange={(e) => set({ expectedSalaryCurrency: e.target.value })}
                  dir="ltr"
                />
              </div>
            </Field>
            <Field label={t('applicants.form.earliestStart')}>
              <Input
                type="date"
                value={f.earliestStartDate}
                onChange={(e) => set({ earliestStartDate: e.target.value })}
                dir="ltr"
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-4">
            <Checkbox
              label={t('applicants.form.willingRelocate')}
              checked={f.willingToRelocate}
              onChange={(e) => set({ willingToRelocate: e.target.checked })}
            />
            <Checkbox
              label={t('applicants.form.willingTravel')}
              checked={f.willingToTravel}
              onChange={(e) => set({ willingToTravel: e.target.checked })}
            />
            <Checkbox
              label={t('applicants.form.willingShift')}
              checked={f.willingToShiftWork}
              onChange={(e) => set({ willingToShiftWork: e.target.checked })}
            />
          </div>
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-education"
        index={5}
        icon={<ClipboardIcon className="h-5 w-5" />}
        title={t('applicants.form.education')}
      >
        <CardBody className={sectionCls}>
          <Field label={t('applicants.form.educationLevel')}>
            <Select
              value={f.educationLevel}
              onChange={(e) =>
                set({ educationLevel: e.target.value as FormState['educationLevel'] })
              }
            >
              <option value="">{t('applicants.form.unspecified')}</option>
              {EDUCATION_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`applicants.education.${l}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('applicants.form.institution')}>
            <Input
              value={f.educationInstitution}
              onChange={(e) => set({ educationInstitution: e.target.value })}
            />
          </Field>
          <Field label={t('applicants.form.specialization')}>
            <Input
              value={f.educationSpecialization}
              onChange={(e) => set({ educationSpecialization: e.target.value })}
            />
          </Field>
          <Field label={t('applicants.form.graduationYear')} error={msg('educationGraduationYear')}>
            <Input
              type="number"
              min={1950}
              max={2100}
              value={f.educationGraduationYear}
              onChange={(e) => set({ educationGraduationYear: e.target.value })}
              dir="ltr"
              {...bind('educationGraduationYear', f.educationGraduationYear)}
            />
          </Field>
          <Field label={t('applicants.form.grade')}>
            <Input
              value={f.educationGrade}
              onChange={(e) => set({ educationGrade: e.target.value })}
            />
          </Field>
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-military"
        index={6}
        icon={<ShieldIcon className="h-5 w-5" />}
        title={t('applicants.form.military')}
      >
        <CardBody className={sectionCls}>
          <Field label={t('applicants.form.militaryStatus')}>
            <Select
              value={f.militaryStatus}
              onChange={(e) =>
                set({ militaryStatus: e.target.value as FormState['militaryStatus'] })
              }
            >
              <option value="">{t('applicants.form.unspecified')}</option>
              {MILITARY_STATUSES.map((m) => (
                <option key={m} value={m}>
                  {t(`applicants.military.${m}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('applicants.form.completedAt')}>
            <Input
              type="date"
              value={f.militaryCompletedAt}
              onChange={(e) => set({ militaryCompletedAt: e.target.value })}
              dir="ltr"
            />
          </Field>
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-experience"
        index={7}
        icon={<BriefcaseIcon className="h-5 w-5" />}
        title={t('applicants.form.experience')}
        actions={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PlusIcon className="h-4 w-4" />}
            onClick={() =>
              set({
                experience: [
                  ...f.experience,
                  { employer: '', position: '', from: '', to: '', leavingReason: '' },
                ],
              })
            }
          >
            {t('applicants.form.addRow')}
          </Button>
        }
      >
        <CardBody className="space-y-3">
          {f.experience.length === 0 && (
            <p className="text-sm text-slate-400">{t('applicants.form.noRows')}</p>
          )}
          {f.experience.map((row, i) => (
            <div
              key={i}
              className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-5"
            >
              <Input
                placeholder={t('applicants.form.employer')}
                value={row.employer}
                onChange={(e) =>
                  set({
                    experience: f.experience.map((r, idx) =>
                      idx === i ? { ...r, employer: e.target.value } : r,
                    ),
                  })
                }
              />
              <Input
                placeholder={t('applicants.form.position')}
                value={row.position}
                onChange={(e) =>
                  set({
                    experience: f.experience.map((r, idx) =>
                      idx === i ? { ...r, position: e.target.value } : r,
                    ),
                  })
                }
              />
              <Input
                type="date"
                value={row.from}
                onChange={(e) =>
                  set({
                    experience: f.experience.map((r, idx) =>
                      idx === i ? { ...r, from: e.target.value } : r,
                    ),
                  })
                }
                dir="ltr"
              />
              <Input
                type="date"
                value={row.to}
                onChange={(e) =>
                  set({
                    experience: f.experience.map((r, idx) =>
                      idx === i ? { ...r, to: e.target.value } : r,
                    ),
                  })
                }
                dir="ltr"
              />
              <div className="flex gap-1">
                <Input
                  placeholder={t('applicants.form.leavingReason')}
                  value={row.leavingReason}
                  onChange={(e) =>
                    set({
                      experience: f.experience.map((r, idx) =>
                        idx === i ? { ...r, leavingReason: e.target.value } : r,
                      ),
                    })
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => set({ experience: f.experience.filter((_, idx) => idx !== i) })}
                  aria-label={t('common.remove')}
                >
                  <TrashIcon className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-references"
        index={8}
        icon={<UsersIcon className="h-5 w-5" />}
        title={t('applicants.form.references')}
        actions={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PlusIcon className="h-4 w-4" />}
            onClick={() =>
              set({ references: [...f.references, { name: '', relationship: '', phone: '' }] })
            }
          >
            {t('applicants.form.addRow')}
          </Button>
        }
      >
        <CardBody className="space-y-3">
          {f.references.length === 0 && (
            <p className="text-sm text-slate-400">{t('applicants.form.noRows')}</p>
          )}
          {f.references.map((row, i) => (
            <div
              key={i}
              className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-4"
            >
              <Input
                placeholder={t('applicants.form.refName')}
                value={row.name}
                onChange={(e) =>
                  set({
                    references: f.references.map((r, idx) =>
                      idx === i ? { ...r, name: e.target.value } : r,
                    ),
                  })
                }
              />
              <Input
                placeholder={t('applicants.form.relationship')}
                value={row.relationship}
                onChange={(e) =>
                  set({
                    references: f.references.map((r, idx) =>
                      idx === i ? { ...r, relationship: e.target.value } : r,
                    ),
                  })
                }
              />
              <Input
                placeholder={t('applicants.form.phone')}
                value={row.phone}
                onChange={(e) =>
                  set({
                    references: f.references.map((r, idx) =>
                      idx === i ? { ...r, phone: e.target.value } : r,
                    ),
                  })
                }
                dir="ltr"
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => set({ references: f.references.filter((_, idx) => idx !== i) })}
                aria-label={t('common.remove')}
              >
                <TrashIcon className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </CardBody>
      </FormSection>

      {/* Driving licences and certificates are separate records of separate things — a licence has
          a class and an expiry the Fleet module reads; a certificate is a line of prose. They used
          to share a card, which read as though one were a kind of the other. */}
      <FormSection
        id="applicant-licenses"
        index={9}
        icon={<TruckIcon className="h-5 w-5" />}
        title={t('applicants.form.licenses')}
        description={t('applicants.form.licensesHint')}
        actions={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PlusIcon className="h-4 w-4" />}
            onClick={() =>
              set({ drivingLicenses: [...f.drivingLicenses, { class: '', expiry: '' }] })
            }
          >
            {t('applicants.form.addRow')}
          </Button>
        }
      >
        <CardBody className="space-y-3">
          {f.drivingLicenses.length === 0 && (
            <p className="text-sm text-slate-400">{t('applicants.form.noRows')}</p>
          )}
          {f.drivingLicenses.map((row, i) => (
            <div
              key={i}
              className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-3"
            >
              <Input
                placeholder={t('applicants.form.licenseClass')}
                value={row.class}
                onChange={(e) =>
                  set({
                    drivingLicenses: f.drivingLicenses.map((r, idx) =>
                      idx === i ? { ...r, class: e.target.value } : r,
                    ),
                  })
                }
              />
              <Input
                type="date"
                value={row.expiry}
                onChange={(e) =>
                  set({
                    drivingLicenses: f.drivingLicenses.map((r, idx) =>
                      idx === i ? { ...r, expiry: e.target.value } : r,
                    ),
                  })
                }
                dir="ltr"
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  set({ drivingLicenses: f.drivingLicenses.filter((_, idx) => idx !== i) })
                }
                aria-label={t('common.remove')}
              >
                <TrashIcon className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </CardBody>
      </FormSection>

      <FormSection
        id="applicant-certifications"
        index={10}
        icon={<BadgeIcon className="h-5 w-5" />}
        title={t('applicants.form.certifications')}
      >
        <CardBody>
          <Field
            label={t('applicants.form.certifications')}
            hint={t('applicants.form.certificationsHint')}
          >
            <Input
              value={f.certifications}
              onChange={(e) => set({ certifications: e.target.value })}
            />
          </Field>
        </CardBody>
      </FormSection>

      {/* Kept in reach on a long form: the save bar sticks to the bottom of the screen. */}
      <div className="sticky bottom-3 z-20 rounded-2xl border border-slate-200 bg-white/90 px-4 py-2 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <FormActions>
          <Button variant="secondary" className="min-h-[44px] px-5" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            className="min-h-[44px] px-6"
            loading={submitting || uploadingCards}
          >
            {mode === 'create' ? t('applicants.form.submitCreate') : t('common.save')}
          </Button>
        </FormActions>
      </div>
    </Form>
  );
};
