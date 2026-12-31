// Shared by the register screen (the salary section) and the server (the salary variables a
// contract or a hiring form prints), so the two can never split the same gross differently.
// The salary, split the way the company pays it — from the one figure HR types, the gross.
//
//   الراتب الثابت    70% of the gross
//   حافز الانتظام    30% of the gross
//   الأجر التأميني   the gross ÷ 1.3
//
// Rounded to the piastre. The attendance bonus is the gross LESS the fixed part rather than its own
// 30%, so the two always add back up to the gross exactly: two separately rounded halves can be a
// piastre apart from the whole, and a salary paper whose parts do not sum is a salary paper somebody
// has to explain.
import { asciiDigits } from './value-objects.js';

export const FIXED_SHARE = 0.7;
export const INSURANCE_DIVISOR = 1.3;

/**
 * The gross as a printed paper's value (`{{salary.gross}}`) — the one figure of the salary typed in
 * for a person — and the values that follow from it: never typed, so that no paper can carry a part
 * that disagrees with its whole. «أجر/دخل الاشتراك» on «نموذج رقم (1)» is the insurance salary.
 */
export const GROSS_SALARY_KEY = 'salary.gross';
export const GROSS_PART_KEYS = [
  'salary.fixed',
  'salary.attendanceBonus',
  'salary.grossInWords',
  'salary.grossPounds',
  'salary.grossPiasters',
  'salary.insurancePounds',
  'salary.insurancePiasters',
] as const;
export type GrossPartKey = (typeof GROSS_PART_KEYS)[number];
export const isGrossPart = (key: string): key is GrossPartKey =>
  (GROSS_PART_KEYS as readonly string[]).includes(key);

const toPiastre = (value: number): number => Math.round(value * 100) / 100;

export interface SalaryBreakdown {
  gross: number;
  fixed: number;
  attendanceBonus: number;
  insurance: number;
}

/** Null when there is no usable gross — nothing typed, or not a positive number. */
export const salaryBreakdown = (gross: number | null): SalaryBreakdown | null => {
  if (gross === null || !Number.isFinite(gross) || gross <= 0) return null;
  const fixed = toPiastre(gross * FIXED_SHARE);
  return {
    gross,
    fixed,
    attendanceBonus: toPiastre(gross - fixed),
    insurance: toPiastre(gross / INSURANCE_DIVISOR),
  };
};

/** The amount a text holds — `8,350`, `٨٬٣٥٠٫٥`, «8350 جنيه» — or null when it holds none. */
export const amountOfText = (text: string): number | null => {
  const plain = asciiDigits(text)
    .replace(/[,٬\s]/g, '')
    .replace(/٫/g, '.');
  const found = /\d+(?:\.\d+)?/.exec(plain);
  return found === null ? null : Number(found[0]);
};
