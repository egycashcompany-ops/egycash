// Inquiry api/ surface and its TanStack Query hooks (ADR-013). Three reads; nothing is written.
import { useQuery } from '@tanstack/react-query';
import {
  type InquiryGroup,
  type InquiryPersonDto,
  type InquiryPhotoDto,
  type InquiryRowDto,
  type InquirySummaryDto,
} from '@ecms/contracts';
import { buildQuery, get, getPage, type QueryParams } from '../../../../shared/lib/api-client';
import { useAuthedImage } from '../../../../shared/lib/authed-image';
import { employeePhotoKey } from '../../employee-management/employees/api/employee-photo';

const BASE = '/hr/inquiry';
const ROOT = ['hr', 'inquiry'] as const;

export const useInquirySummary = (search: string) =>
  useQuery({
    queryKey: [...ROOT, 'summary', search],
    queryFn: () => get<InquirySummaryDto>(`${BASE}/summary${buildQuery({ search })}`),
    placeholderData: (prev) => prev,
  });

export const useInquiryList = (params: QueryParams) =>
  useQuery({
    queryKey: [...ROOT, 'list', params],
    queryFn: () => getPage<InquiryRowDto>(`${BASE}${buildQuery(params)}`),
    placeholderData: (prev) => prev,
  });

export const useInquiryPerson = (group: InquiryGroup, id: string) =>
  useQuery({
    queryKey: [...ROOT, 'person', group, id],
    queryFn: () => get<InquiryPersonDto>(`${BASE}/${group}/${id}`),
  });

/** A person's photo, ready for an `<img>`; null while it loads and when there is none. */
export const useInquiryPhoto = (photo: InquiryPhotoDto | null): string | null => {
  const [path, key] =
    photo === null
      ? [null, [...ROOT, 'photo', null]]
      : photo.from === 'employee'
        ? [
            `/hr/employees/${photo.employeeId}/photo`,
            employeePhotoKey(photo.employeeId, photo.fileId),
          ]
        : [`/hr/recruitment-files/${photo.fileId}/content`, [...ROOT, 'photo', photo.fileId]];
  return useAuthedImage(path, key).url;
};
