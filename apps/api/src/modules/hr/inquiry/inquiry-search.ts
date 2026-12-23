// What one search box means against each group. PURE.
//
// A name matches word by word and in any order it was typed in part («احمد حسن» finds «أحمد محمد
// حسن»). A number matches a code or a phone in part; a national ID only when all 14 digits are
// given, so nobody can work one out digit by digit.
import { type QueryFilter } from 'mongoose';
import { asciiDigits } from '@ecms/contracts';
import { escapeRegExp, normalizeArabic } from '../shared/arabic';
import { nameKey } from '../recruitment/past-applications/name-key';
import { type ApplicantDoc } from '../recruitment/applicants/applicant.model';
import { type EmployeeDoc } from '../employee-management/employees';
import { type PastApplicationDoc } from '../recruitment/past-applications/past-application.model';

const MIN_PHONE_DIGITS = 4;

const words = (text: string): RegExp[] =>
  text
    .split(' ')
    .filter((word) => word !== '')
    .map((word) => new RegExp(escapeRegExp(word), 'i'));

interface Term {
  names: RegExp[];
  code: RegExp;
  phone: RegExp | null;
  nationalId: string | null;
}

/** Null for a box nobody typed in. */
export const parseSearch = (raw: string | undefined): Term | null => {
  const text = asciiDigits(raw ?? '').trim();
  if (text === '') return null;
  // `+20 10…` and `0020 10…` are the local `010…` the records hold.
  const digits = text.replace(/[\s-]/g, '').replace(/^(\+|00)?20(?=1\d{9}$)/, '0');
  const isNumber = /^\d+$/.test(digits);
  return {
    names: words(normalizeArabic(text)),
    code: new RegExp(escapeRegExp(text), 'i'),
    phone: isNumber && digits.length >= MIN_PHONE_DIGITS ? new RegExp(escapeRegExp(digits)) : null,
    nationalId: isNumber && digits.length === 14 ? digits : null,
  };
};

const allWords = (field: string, names: readonly RegExp[]): Record<string, unknown>[] =>
  names.length === 0 ? [] : [{ $and: names.map((word) => ({ [field]: word })) }];

export const applicantSearch = (raw: string | undefined): QueryFilter<ApplicantDoc> => {
  const term = parseSearch(raw);
  if (term === null) return {};
  return {
    $or: [
      ...allWords('searchName', term.names),
      { code: term.code },
      ...(term.phone === null
        ? []
        : [{ 'contact.primaryPhone': term.phone }, { 'contact.secondaryPhone': term.phone }]),
      ...(term.nationalId === null ? [] : [{ nationalId: term.nationalId }]),
    ],
  } as QueryFilter<ApplicantDoc>;
};

export const employeeSearch = (
  raw: string | undefined,
  /** Applications the same search finds: an employee is also found by what they applied with. */
  applicantIds: readonly ApplicantDoc['_id'][],
): QueryFilter<EmployeeDoc> => {
  const term = parseSearch(raw);
  if (term === null) return {};
  return {
    $or: [
      ...allWords('personal.searchName', term.names),
      { code: term.code },
      ...(term.phone === null
        ? []
        : [
            { 'personal.contact.primaryPhone': term.phone },
            { 'personal.contact.secondaryPhone': term.phone },
          ]),
      ...(term.nationalId === null ? [] : [{ 'personal.nationalId': term.nationalId }]),
      ...(applicantIds.length === 0 ? [] : [{ applicantId: { $in: [...applicantIds] } }]),
    ],
  } as QueryFilter<EmployeeDoc>;
};

/** The old sheets hold a name and no number, so a number finds nobody there. */
export const pastSearch = (raw: string | undefined): QueryFilter<PastApplicationDoc> => {
  if (parseSearch(raw) === null) return {};
  const names = words(nameKey(raw ?? ''));
  return (
    names.length === 0 ? { _id: { $in: [] } } : { $and: names.map((word) => ({ nameKey: word })) }
  ) as QueryFilter<PastApplicationDoc>;
};
