// Whose face goes in the circle: the photo on the employee's profile, else the portrait on the
// application they came from (cut from their national-ID card). This only NAMES the file; the bytes
// are served by the routes that already guard them, each with its own key and branch rule.
import { type Types } from 'mongoose';
import { nationalIdCardTag, type InquiryPhotoDto } from '@ecms/contracts';
import { fileService } from '../../../platform/files';
import { type EmployeeDoc } from '../employee-management/employees';
import { isEmployeePhotoFile } from '../employee-management/employees/employee-photo.files';
import { resolveNationalIdCardCategoryId } from '../recruitment/applicants/national-id-card.files';
import { inquiryRepository, type Reach } from './inquiry.repository';

/** The records of one person that may hold a photo, the preferred ones first. */
export interface Face {
  employees: readonly EmployeeDoc[];
  applicantIds: readonly Types.ObjectId[];
}

const unique = (ids: readonly Types.ObjectId[]): Types.ObjectId[] => [
  ...new Map(ids.map((id) => [String(id), id])).values(),
];

/** One answer per person, in the order asked. Three reads, whatever the size of the page. */
export const photosOf = async (
  reach: Reach,
  people: readonly Face[],
): Promise<(InquiryPhotoDto | null)[]> => {
  const employees = people.flatMap((p) => p.employees);
  const linked = employees.flatMap((e) =>
    e.personal.photoFileId == null ? [] : [String(e.personal.photoFileId)],
  );
  const [filed, visible] = await Promise.all([
    linked.length === 0 ? null : fileService.statesOf(linked),
    // An application is read through the reader's own reach: an employee's may be another branch's.
    reach.applicants === null
      ? []
      : inquiryRepository.visibleApplicantIds(
          reach.applicants,
          unique(people.flatMap((p) => p.applicantIds)),
        ),
  ]);
  const portraits =
    visible.length === 0
      ? new Map<string, string>()
      : await fileService.newestFileIds('hr', 'applicant', visible, {
          tag: nationalIdCardTag('portrait'),
          categoryId: await resolveNationalIdCardCategoryId(),
          mimePrefix: 'image/',
        });

  return people.map((person): InquiryPhotoDto | null => {
    for (const { _id, personal } of person.employees) {
      const fileId = personal.photoFileId == null ? null : String(personal.photoFileId);
      const ref = fileId === null ? undefined : filed?.get(fileId)?.entityRef;
      // An old hire's link may point at some other file; the photo route would refuse it.
      if (fileId !== null && ref !== undefined && isEmployeePhotoFile(ref, String(_id))) {
        return { from: 'employee', employeeId: String(_id), fileId };
      }
    }
    const portrait = person.applicantIds
      .map((id) => portraits.get(String(id)))
      .find((id) => id !== undefined);
    return portrait === undefined ? null : { from: 'application', fileId: portrait };
  });
};
