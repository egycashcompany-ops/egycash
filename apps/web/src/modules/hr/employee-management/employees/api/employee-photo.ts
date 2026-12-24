// The employee's photo: read it, set it, remove it.
//
// «عايز تضيف فى بروفايل كل شخص صورة شخصية ليه .. ويقدر الـ HR يضيفهاله». The picture is private —
// it reaches an `<img>` through `useAuthedImage` — and writing it takes `employee.editPersonal`,
// the permission that already edits the rest of the person's own data.
//
// Every write answers with the whole employee, so the profile updates from the response; the
// person's own welcome page and top bar refresh too, when the face changed is the signed-in one's.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  EMPLOYEE_CODE_LOOKUP_MAX,
  EMPLOYEE_PHOTO_MAX_MB,
  EMPLOYEE_PHOTO_MIME_TYPES,
  type EmployeeCodeMatchDto,
  type EmployeeDto,
} from '@ecms/contracts';
import { api, post, upload } from '../../../../../shared/lib/api-client';
import { useAuthedImage } from '../../../../../shared/lib/authed-image';
import { listKey } from '../../../../../shared/lib/query-keys';
import { MY_SUMMARY_KEY } from '../../../../../platform/home/home-api';
import { putProfile } from './profile-cache';

const MODULE = 'hr';
const FEATURE = 'employees';

/** Keyed on the file id: a new photo is a new key, so no stale picture survives a change. */
export const employeePhotoKey = (id: string, photoFileId: string | null): readonly unknown[] => [
  MODULE,
  'employeePhotos',
  id,
  photoFileId,
];

/** What a photo upload accepts — the server's own rule, checked here before an upload it would refuse. */
export const EMPLOYEE_PHOTO_ACCEPT = EMPLOYEE_PHOTO_MIME_TYPES.join(',');
export { EMPLOYEE_PHOTO_MAX_MB };

export const useEmployeePhotoUrl = (
  id: string,
  photoFileId: string | null,
): { url: string | null; loading: boolean } =>
  useAuthedImage(
    photoFileId === null ? null : `/hr/employees/${id}/photo`,
    employeePhotoKey(id, photoFileId),
  );

const useAfterPhotoWrite = (id: string) => {
  const qc = useQueryClient();
  return (updated: EmployeeDto): void => {
    putProfile(qc, updated);
    // The list's photo and ID card columns read the same file.
    void qc.invalidateQueries({ queryKey: listKey(MODULE, FEATURE) });
    void qc.invalidateQueries({ queryKey: [MODULE, FEATURE, 'timeline', id] });
    // The person's own card names their photo's file: should the face changed be the signed-in
    // person's, the new file id is a new picture in the top bar and on the welcome page.
    void qc.invalidateQueries({ queryKey: MY_SUMMARY_KEY });
  };
};

export const useSetEmployeePhoto = (id: string) => {
  const after = useAfterPhotoWrite(id);
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return upload<EmployeeDto>(`/hr/employees/${id}/photo`, form);
    },
    onSuccess: after,
    // The dialog says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useRemoveEmployeePhoto = (id: string) => {
  const after = useAfterPhotoWrite(id);
  return useMutation({
    mutationFn: () => api<EmployeeDto>(`/hr/employees/${id}/photo`, { method: 'DELETE' }),
    onSuccess: after,
    onError: () => undefined,
  });
};

// ---------------------------------------------------------------------------------------------
// The bulk upload (`components/BulkPhotoUploadDialog.tsx`)

/** The employees holding these codes, within the caller's reach — asked in chunks the server takes. */
export const lookupEmployeeCodes = async (codes: readonly string[]): Promise<EmployeeCodeMatchDto[]> => {
  const out: EmployeeCodeMatchDto[] = [];
  for (let i = 0; i < codes.length; i += EMPLOYEE_CODE_LOOKUP_MAX) {
    const chunk = codes.slice(i, i + EMPLOYEE_CODE_LOOKUP_MAX);
    out.push(...(await post<EmployeeCodeMatchDto[]>('/hr/employees/codes/lookup', { codes: chunk })));
  }
  return out;
};

/** One employee's photo, sent exactly as the profile sends it. */
export const uploadEmployeePhotoFile = (id: string, file: File): Promise<EmployeeDto> => {
  const form = new FormData();
  form.append('file', file, file.name);
  return upload<EmployeeDto>(`/hr/employees/${id}/photo`, form);
};
