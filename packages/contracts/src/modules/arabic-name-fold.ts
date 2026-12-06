// The Arabic fold the crew rules read names with — one fold, so the department test and the job
// title rule (docs/12-planning/atm-crew-board.md §18) cannot read one spelling two ways. MOVED
// UNCHANGED from `atm-departments.ts` (`isAtmDepartmentName`'s own); `crew-job-titles.ts` reads job
// titles with it. Internal to the contracts package: `index.ts` does not export this file.

/** Diacritics and tatweel dropped, the hamza forms, final ya and ta marbuta folded. */
export const foldArabic = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
