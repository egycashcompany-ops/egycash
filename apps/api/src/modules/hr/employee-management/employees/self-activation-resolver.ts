// HR's answer to «who is this, and do they have a login» for «تفعيل الحساب» on the sign-in screen.
//
// Registered into the platform at boot (`registerSelfActivationResolver`), the same direction as
// the applicant portal's identity resolver: the platform owns credentials and knows nothing about
// employees, HR owns the workforce and knows nothing about password hashes. This file is the only
// place the three fields an employee types are compared to a personnel record.
//
// WHAT IT WILL AND WILL NOT CONFIRM. It answers `phoneMismatch` only when the code AND the
// national ID both matched a current employee — the owner's ruling of 29 November, so somebody
// whose number changed is told to use the registered one or see HR. Every other failure is one
// flat `refused`: an unknown code, a national ID that does not match, and somebody who has left
// are indistinguishable from outside, which is what stops the screen being used to ask whether a
// person works here.
//
// DIGITS ARE READ AS DIGITS. «٠١٠١٢٣٤٥٦٧٨», «0101234567 8», «+20 101 234 5678» and
// «0020101234 5678» are the same mobile, and an employee typing their own number on an Arabic
// keyboard must not be refused for it. The comparison is on normalized digits, never on the
// stored string.
import { EMPLOYED_STATUSES, type EmployeeStatus } from '@ecms/contracts';
import {
  type SelfActivationOutcome,
  type SelfActivationQuery,
} from '../../../../platform/auth';
import { EmployeeModel } from './employee.model';
import { employeeService } from './employee.service';

const REFUSED: SelfActivationOutcome = { kind: 'refused' };

/** Arabic-Indic and Eastern Arabic-Indic numerals to ASCII, everything else dropped. */
export const digitsOf = (value: string): string => {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch >= '0' && ch <= '9') out += ch;
    else if (code >= 0x0660 && code <= 0x0669) out += String(code - 0x0660); // ٠-٩
    else if (code >= 0x06f0 && code <= 0x06f9) out += String(code - 0x06f0); // ۰-۹
  }
  return out;
};

/**
 * The last nine digits of a mobile — what makes «01012345678», «+201012345678» and
 * «00201012345678» one number without this file having to know Egypt's dialling plan.
 *
 * Nine rather than ten: an Egyptian mobile is 01X plus eight digits, so the last nine are the
 * whole subscriber number including the network digit, and every prefix a person might type
 * (none, 0, 20, +20, 0020) sits in front of it. Two different people would have to share nine
 * trailing digits to collide, and the national ID has to match as well.
 */
export const phoneTail = (value: string): string => {
  const digits = digitsOf(value);
  return digits.length <= 9 ? digits : digits.slice(-9);
};

const samePhone = (typed: string, stored: string | null): boolean => {
  if (stored === null) return false;
  const a = phoneTail(typed);
  const b = phoneTail(stored);
  return a !== '' && a === b;
};

export const resolveEmployeeSelfActivation = async (
  query: SelfActivationQuery,
): Promise<SelfActivationOutcome> => {
  const code = query.employeeCode.trim();
  if (code === '') return REFUSED;

  // Case-insensitively, because a code is printed on a card and typed by a person («emp-0007»).
  const employee = await EmployeeModel.findOne({
    code: new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'iu'),
    isDeleted: false,
  }).exec();
  if (employee === null) return REFUSED;
  if (!(EMPLOYED_STATUSES as readonly EmployeeStatus[]).includes(employee.status)) return REFUSED;

  // The national ID is checked FIRST and on its own: the phone message below is only allowed to
  // appear once this has matched, so a wrong national ID can never be told apart from a wrong code.
  const storedNationalId = digitsOf(employee.personal.nationalId ?? '');
  const typedNationalId = digitsOf(query.nationalId);
  if (storedNationalId === '' || storedNationalId !== typedNationalId) return REFUSED;

  // Either number the company holds for them. The secondary is as registered as the primary, and
  // an employee who gave the office two numbers should not be refused for picking the other one.
  const contact = employee.personal.contact;
  if (!samePhone(query.phone, contact.primaryPhone) && !samePhone(query.phone, contact.secondaryPhone)) {
    return { kind: 'phoneMismatch' };
  }

  // Idempotent: returns null when a login already exists, which is not a failure here — the
  // platform still has to decide whether that account may be activated, and refuses it if it
  // already has a password.
  await employeeService.ensureLoginFor(employee, null);
  const userId = employee.userId;
  return userId === null ? REFUSED : { kind: 'ready', userId: String(userId) };
};
