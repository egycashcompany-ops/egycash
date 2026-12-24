// What the workbook states wins; what it leaves blank is answered by the recruitment file.
import { describe, expect, it } from 'vitest';
import { completeFromApplicant, NO_PHONE } from './employee-from-applicant';
import { type EmployeePersonalData } from './employee.model';

const person = (over: Partial<EmployeePersonalData> = {}): EmployeePersonalData => ({
  fullNameAr: 'سامح رجب فؤاد',
  fullNameEn: null,
  searchName: '',
  nationalId: '29001010100001',
  birthDate: new Date('1990-01-01T00:00:00.000Z'),
  gender: 'female',
  nationality: 'Egyptian',
  placeOfBirth: null,
  photoFileId: null,
  maritalStatus: null,
  religion: null,
  nationalIdExpiry: null,
  dependentsCount: null,
  contact: {
    primaryPhone: NO_PHONE,
    secondaryPhone: null,
    email: null,
    preferredContactChannel: null,
  },
  officialAddress: null,
  currentAddress: null,
  military: null,
  education: null,
  experience: [],
  drivingLicenses: [],
  certifications: [],
  references: [],
  ...over,
});
const address = (city: string) =>
  ({ line1: 'شارع ١', city, governorate: city }) as EmployeePersonalData['currentAddress'];

const known = person({
  fullNameAr: 'سامح رجب',
  fullNameEn: 'Sameh Ragab',
  maritalStatus: 'single',
  religion: 'مسلم',
  contact: {
    primaryPhone: '01000000201',
    secondaryPhone: '01000000202',
    email: 'candidate@example.com',
    preferredContactChannel: null,
  },
  currentAddress: address('الجيزة'),
  drivingLicenses: [{ class: 'أولى', expiry: null }],
  certifications: ['إنجليزي'],
});

describe('hiring somebody from their recruitment file with the workbook’s data', () => {
  it('keeps everything the workbook states', () => {
    const stated = person({
      maritalStatus: 'married',
      contact: { ...person().contact, primaryPhone: '01000000299' },
      currentAddress: address('القاهرة'),
      drivingLicenses: [{ class: '—', expiry: new Date('2028-01-01T00:00:00.000Z') }],
    });
    const hired = completeFromApplicant(stated, known);
    expect(hired.fullNameAr).toBe('سامح رجب فؤاد');
    expect(hired.maritalStatus).toBe('married');
    expect(hired.contact.primaryPhone).toBe('01000000299');
    expect(hired.currentAddress?.city).toBe('القاهرة');
    expect(hired.drivingLicenses).toEqual(stated.drivingLicenses);
  });

  it('takes from the recruitment file what the workbook leaves blank', () => {
    const hired = completeFromApplicant(person({ certifications: ['خبرة سابقة'] }), known);
    expect(hired.fullNameEn).toBe('Sameh Ragab');
    // Searched by both names, not only the one the workbook carried.
    expect(hired.searchName.toLowerCase()).toContain('sameh ragab');
    expect(hired.contact).toEqual(known.contact);
    expect(hired.religion).toBe('مسلم');
    expect(hired.currentAddress?.city).toBe('الجيزة');
    expect(hired.certifications).toEqual(['خبرة سابقة', 'إنجليزي']);
  });

  it('leaves blank what neither knows', () => {
    const hired = completeFromApplicant(person(), person());
    expect(hired.contact.primaryPhone).toBe(NO_PHONE);
    expect(hired.education).toBeNull();
  });
});
