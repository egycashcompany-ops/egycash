// «بيانات الشركة في أوراق التعيين» (A29) for the integration suites that print the owner's papers.
//
// The contract's first party is REQUIRED since the company's facts left the code: a suite that
// generates the owner's contract saves them first, through the API, as HR would on the card. Every
// value is invented; the figures are the reserved synthetic shapes (zeros and an index).
import request from 'supertest';
import { expect } from 'vitest';
import { type Express } from 'express';
import { type HiringPaperSettingsDto, type HiringPaperSettingsValues } from '@ecms/contracts';

export const HIRING_PAPER_SETTINGS_PATH = '/api/v1/hr/contract-templates/hiring-paper-settings';

/** Invented facts: the contract's first party, form 1's establishment and the payroll bank. */
export const INVENTED_PAPER_FACTS: HiringPaperSettingsValues = {
  headOfficeAddress: 'شارع التجربة، حي العينة، المدينة',
  legalRepresentativeName: 'المستشار التجريبي',
  signatoryName: 'منير سامح التجريبي',
  insuranceNumber: '0000002',
  insuredBasicWage: '0003',
  insuranceAddress: '12 شارع العينة، المدينة',
  payrollBankName: 'بنك التجربة الوطني',
  payrollBankCode: '00004',
};

/** Save `facts` (the invented set by default) over whatever is saved, with the version read. */
export const savePaperFacts = async (
  app: Express,
  token: string,
  facts: Partial<HiringPaperSettingsValues> = {},
): Promise<HiringPaperSettingsDto> => {
  const read = await request(app)
    .get(HIRING_PAPER_SETTINGS_PATH)
    .set('Authorization', `Bearer ${token}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const { version } = (read.body as { data: HiringPaperSettingsDto }).data;
  const res = await request(app)
    .put(HIRING_PAPER_SETTINGS_PATH)
    .set('Authorization', `Bearer ${token}`)
    .send({ ...INVENTED_PAPER_FACTS, ...facts, ...(version === null ? {} : { version }) });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: HiringPaperSettingsDto }).data;
};
