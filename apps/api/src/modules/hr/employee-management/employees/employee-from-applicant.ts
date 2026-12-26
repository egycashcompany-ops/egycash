// What a hire through the uploaded roster takes from the person's recruitment file.
//
// The workbook states the person as the company employs them; the recruitment file often knows more —
// the phone, the address, the experience. The rule is the one the import already keeps for somebody on
// file (`workforce-import/sync.ts`): what the workbook states wins, and a blank says nothing, so the
// recruitment file answers it.
import { normalizeArabic } from '../../shared/arabic';
import { type EmployeePersonalData } from './employee.model';

/** What the registry holds for somebody with no recorded phone — a gap, not a phone. */
export const NO_PHONE = 'N/A';

/** `stated` is the workbook's; `known` is the recruitment file's (`personalFromApplicant`). */
export const completeFromApplicant = (
  stated: EmployeePersonalData,
  known: EmployeePersonalData,
): EmployeePersonalData => {
  const fullNameEn = stated.fullNameEn ?? known.fullNameEn;
  return {
    ...stated,
    fullNameEn,
    searchName: normalizeArabic([stated.fullNameAr, fullNameEn ?? ''].join(' ')),
    photoFileId: stated.photoFileId ?? known.photoFileId,
    maritalStatus: stated.maritalStatus ?? known.maritalStatus,
    religion: stated.religion ?? known.religion,
    nationalIdExpiry: stated.nationalIdExpiry ?? known.nationalIdExpiry,
    dependentsCount: stated.dependentsCount ?? known.dependentsCount,
    contact: {
      primaryPhone:
        stated.contact.primaryPhone === NO_PHONE
          ? known.contact.primaryPhone
          : stated.contact.primaryPhone,
      secondaryPhone: stated.contact.secondaryPhone ?? known.contact.secondaryPhone,
      email: stated.contact.email ?? known.contact.email,
      preferredContactChannel:
        stated.contact.preferredContactChannel ?? known.contact.preferredContactChannel,
    },
    // Whole blocks, never mixed: half an address from each file is nobody's address.
    officialAddress: stated.officialAddress ?? known.officialAddress,
    currentAddress: stated.currentAddress ?? known.currentAddress,
    military: stated.military ?? known.military,
    education: stated.education ?? known.education,
    experience: stated.experience.length > 0 ? stated.experience : known.experience,
    drivingLicenses:
      stated.drivingLicenses.length > 0 ? stated.drivingLicenses : known.drivingLicenses,
    certifications: [...new Set([...stated.certifications, ...known.certifications])],
    references: stated.references.length > 0 ? stated.references : known.references,
  };
};
