// Inquiry api/ surface and its TanStack Query hooks (ADR-013). Three reads, and the notes on a person:
// the only thing written here.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type InquiryGroup,
  type InquiryListRowDto,
  type InquiryNoteDto,
  type InquiryPersonDto,
  type InquiryPhotoDto,
  type InquirySummaryDto,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  get,
  getPage,
  patch,
  post,
  type QueryParams,
} from '../../../../shared/lib/api-client';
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
    queryFn: () => getPage<InquiryListRowDto>(`${BASE}${buildQuery(params)}`),
    placeholderData: (prev) => prev,
  });

export const useInquiryPerson = (group: InquiryGroup, id: string) =>
  useQuery({
    queryKey: [...ROOT, 'person', group, id],
    queryFn: () => get<InquiryPersonDto>(`${BASE}/${group}/${id}`),
  });

/** A note changed: the list's marks and whichever person is open. Their photos stay as they are. */
const useNotesChanged = (): (() => Promise<unknown>) => {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['list', 'person'].map((part) => client.invalidateQueries({ queryKey: [...ROOT, part] })),
    );
};

export const useAddNote = (group: InquiryGroup, id: string) =>
  useMutation({
    mutationFn: (text: string) => post<InquiryNoteDto>(`${BASE}/${group}/${id}/notes`, { text }),
    onSuccess: useNotesChanged(),
  });

export const useEditNote = () =>
  useMutation({
    mutationFn: ({ id, ...body }: { id: string; text: string; version: number }) =>
      patch<InquiryNoteDto>(`${BASE}/notes/${id}`, body),
    // Refused because somebody else's copy is newer: the reader then sees that one.
    onSettled: useNotesChanged(),
  });

export const useRemoveNote = () =>
  useMutation({
    mutationFn: (id: string) => del<void>(`${BASE}/notes/${id}`),
    onSettled: useNotesChanged(),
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
