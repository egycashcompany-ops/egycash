// What an applicant told the company about themselves. Only what was filled in is drawn.
import { type ReactNode } from 'react';
import { type ApplicantDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import {
  formatDate,
  formatMoney,
  governorateLabel,
  nationalityLabel,
} from '../../../../shared/lib/format';

export const ApplicantFacts = ({ applicant: a }: { applicant: ApplicantDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const ltr = (value: string | null): ReactNode => (value === null ? null : <bdi>{value}</bdi>);
  const address = a.currentAddress ?? a.officialAddress;
  const facts: [string, ReactNode][] = [
    [t('applicants.form.primaryPhone'), ltr(a.contact.primaryPhone)],
    [t('applicants.form.secondaryPhone'), ltr(a.contact.secondaryPhone)],
    [t('applicants.form.email'), ltr(a.contact.email)],
    [t('applicants.form.nationalId'), ltr(a.nationalIdMasked)],
    [t('applicants.form.fullNameEn'), a.fullNameEn],
    [t('applicants.detail.birthDate'), a.birthDate && formatDate(a.birthDate, locale)],
    [t('applicants.detail.gender'), a.gender && t(`applicants.gender.${a.gender}`)],
    [t('applicants.form.nationality'), nationalityLabel(a.nationality, locale)],
    [
      t('applicants.form.maritalStatus'),
      a.maritalStatus && t(`applicants.marital.${a.maritalStatus}`),
    ],
    [
      t('applicants.form.currentAddress'),
      address &&
        [
          address.line1,
          address.city,
          address.governorate === '' ? '' : governorateLabel(address.governorate, locale),
        ]
          .filter((part) => part !== '')
          .join('، '),
    ],
    [t('applicants.form.education'), a.education && t(`applicants.education.${a.education.level}`)],
    [t('applicants.form.military'), a.military && t(`applicants.military.${a.military.status}`)],
    [t('applicants.form.experience'), a.experience.map((e) => e.employer).join('، ')],
    [
      t('applicants.form.expectedSalary'),
      a.expectedSalary && formatMoney(a.expectedSalary.amount, a.expectedSalary.currency, locale),
    ],
    [
      t('applicants.form.earliestStart'),
      a.earliestStartDate && formatDate(a.earliestStartDate, locale),
    ],
  ];
  return (
    <section className="iq-panel">
      <header className="iq-head">
        <h2 className="iq-h2">{t('inquiry.details')}</h2>
      </header>
      <div className="iq-body">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {facts
            .filter(([, value]) => value !== null && value !== '')
            .map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className="mt-0.5 break-words text-sm text-slate-800 dark:text-slate-100">
                  {value}
                </dd>
              </div>
            ))}
        </dl>
      </div>
    </section>
  );
};
