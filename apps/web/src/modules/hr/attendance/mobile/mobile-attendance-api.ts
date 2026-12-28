// The phone check-in's api/ surface and its TanStack Query hooks (ADR-013).
//
// Four readers, one per screen: the employee's own day (the welcome card), the areas (HR draws
// them), the phones registered for check-in (HR), and the refused attempts (review). Every
// write that changes what the welcome card shows invalidates the employee's own day, and a punch
// also invalidates the month on «حضوري», which now has a new row to show.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PHONE_DESKTOP_SITE_HEADER,
  type AttendanceAreaDto,
  type ConfirmMobileDevice,
  type CreateAttendanceArea,
  type MobileAttendanceDeviceDto,
  type MobileDeviceCreationOptionsDto,
  type MobilePunch,
  type MobilePunchOptions,
  type MobilePunchOptionsDto,
  type MobilePunchPlaceDto,
  type MobilePunchPlaceQuery,
  type MobilePunchResultDto,
  type MyMobileAttendanceDto,
  type Paginated,
  type RefusedAttemptsByAreaDto,
  type RefusedPunchAttemptDto,
  type RegisterMobileDevice,
  type ReportClientPunchRefusal,
  type RevokeMobileDevice,
  type UpdateAttendanceArea,
} from '@ecms/contracts';
import {
  api,
  buildQuery,
  del,
  get,
  getPage,
  patch,
  post,
  type QueryParams,
} from '../../../../shared/lib/api-client';
import { listKey } from '../../../../shared/lib/query-keys';
import { desktopSitePhone } from './lib/this-device';

const MODULE = 'hr';
const BASE = '/hr/attendance';

// ── Raw calls ───────────────────────────────────────────────────────────────

/** A write from the employee's own phone, which says so when its browser names a computer instead. */
const postFromPhone = <T>(path: string, body: unknown): Promise<T> =>
  api<T>(`${BASE}/mobile/me${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    ...(desktopSitePhone() === null ? {} : { headers: { [PHONE_DESKTOP_SITE_HEADER]: '1' } }),
  });

export const getMyMobileAttendance = (): Promise<MyMobileAttendanceDto> =>
  get<MyMobileAttendanceDto>(`${BASE}/mobile/me`);

/** The fingerprint credential is made on the phone against this challenge. */
export const mobileDeviceOptions = (): Promise<MobileDeviceCreationOptionsDto> =>
  postFromPhone<MobileDeviceCreationOptionsDto>('/device/options', {});
export const registerMobileDevice = (body: RegisterMobileDevice): Promise<MyMobileAttendanceDto> =>
  postFromPhone<MyMobileAttendanceDto>('/device', body);
/** The registered phone, in a browser that does not hold its key — asked before the tap. */
export const mobileDeviceConfirmOptions = (): Promise<MobilePunchOptionsDto> =>
  postFromPhone<MobilePunchOptionsDto>('/device/confirm/options', {});
export const confirmMobileDevice = (body: ConfirmMobileDevice): Promise<MyMobileAttendanceDto> =>
  postFromPhone<MyMobileAttendanceDto>('/device/confirm', body);
/** A challenge bound to this person, this session and this kind — asked before the tap. */
export const mobilePunchOptions = (body: MobilePunchOptions): Promise<MobilePunchOptionsDto> =>
  postFromPhone<MobilePunchOptionsDto>('/punch/options', body);
/** Inside an area or not, and how far, with this position — asked before the press, kept nowhere. */
export const mobilePunchPlace = (body: MobilePunchPlaceQuery): Promise<MobilePunchPlaceDto> =>
  postFromPhone<MobilePunchPlaceDto>('/place', body);
/** The card's day as it now stands, and what became of the punch (`outcome`). */
export const mobilePunch = (body: MobilePunch): Promise<MobilePunchResultDto> =>
  postFromPhone<MobilePunchResultDto>('/punch', body);
export const reportClientPunchRefusal = (body: ReportClientPunchRefusal): Promise<void> =>
  postFromPhone<void>('/attempts', body);

export const listAttendanceAreas = (): Promise<AttendanceAreaDto[]> =>
  get<AttendanceAreaDto[]>(`${BASE}/areas`);
export const createAttendanceArea = (body: CreateAttendanceArea): Promise<AttendanceAreaDto> =>
  post<AttendanceAreaDto>(`${BASE}/areas`, body);
export const updateAttendanceArea = (
  id: string,
  body: UpdateAttendanceArea,
): Promise<AttendanceAreaDto> => patch<AttendanceAreaDto>(`${BASE}/areas/${id}`, body);
export const deleteAttendanceArea = (id: string): Promise<void> => del<void>(`${BASE}/areas/${id}`);

export const listMobileDevices = (
  params: QueryParams,
): Promise<Paginated<MobileAttendanceDeviceDto>> =>
  getPage<MobileAttendanceDeviceDto>(`${BASE}/mobile-devices${buildQuery(params)}`);
/** HR removes a registered phone; the employee then registers the new one from it. */
export const revokeMobileDevice = (
  id: string,
  body: RevokeMobileDevice,
): Promise<MobileAttendanceDeviceDto> =>
  post<MobileAttendanceDeviceDto>(`${BASE}/mobile-devices/${id}/revoke`, body);

export const listRefusedPunchAttempts = (
  params: QueryParams,
): Promise<Paginated<RefusedPunchAttemptDto>> =>
  getPage<RefusedPunchAttemptDto>(`${BASE}/punch-attempts${buildQuery(params)}`);

export const refusedAttemptsByArea = (params: QueryParams): Promise<RefusedAttemptsByAreaDto[]> =>
  get<RefusedAttemptsByAreaDto[]>(`${BASE}/punch-attempts/by-area${buildQuery(params)}`);

// ── Keys ────────────────────────────────────────────────────────────────────

export const MY_MOBILE_ATTENDANCE_KEY = [MODULE, 'attendanceMobileMe'] as const;
const AREAS = 'attendanceAreas';
const DEVICES = 'attendanceMobileDevices';
const ATTEMPTS = 'attendancePunchAttempts';
/** «حضوري»'s own month — a punch adds to it. */
const MY_DAYS = 'attendanceMyDays';

// ── Hooks ───────────────────────────────────────────────────────────────────

export const useMyMobileAttendance = (enabled = true) =>
  useQuery({
    queryKey: MY_MOBILE_ATTENDANCE_KEY,
    queryFn: getMyMobileAttendance,
    enabled,
    // The card is the first thing on the page: a minute-old answer is fine, the window regaining
    // focus (the phone unlocked again) asks afresh.
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

/** Writes the answer straight into the card, and tells «حضوري» its month changed. */
export const useAfterMyAttendanceWrite = () => {
  const client = useQueryClient();
  return (updated: MyMobileAttendanceDto): void => {
    client.setQueryData(MY_MOBILE_ATTENDANCE_KEY, updated);
    void client.invalidateQueries({ queryKey: [MODULE, MY_DAYS] });
  };
};

export const useAttendanceAreas = (enabled = true) =>
  useQuery({ queryKey: listKey(MODULE, AREAS, {}), queryFn: listAttendanceAreas, enabled });

export const useCreateAttendanceArea = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAttendanceArea) => createAttendanceArea(body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, AREAS] }),
    // The page says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useUpdateAttendanceArea = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAttendanceArea }) =>
      updateAttendanceArea(id, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, AREAS] }),
    // The page says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useDeleteAttendanceArea = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAttendanceArea(id),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, AREAS] }),
    // The page says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useMobileDevices = (params: Record<string, string | number>) =>
  useQuery({
    queryKey: listKey(MODULE, DEVICES, params),
    queryFn: () => listMobileDevices(params),
    placeholderData: (prev) => prev,
  });

export const useRevokeMobileDevice = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RevokeMobileDevice }) =>
      revokeMobileDevice(id, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, DEVICES] }),
    // The dialog says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useRefusedPunchAttempts = (params: Record<string, string | number>) =>
  useQuery({
    queryKey: listKey(MODULE, ATTEMPTS, params),
    queryFn: () => listRefusedPunchAttempts(params),
    placeholderData: (prev) => prev,
  });

/** The period's «outside every area» refusals, gathered by the nearest area. */
export const useRefusedAttemptsByArea = (params: Record<string, string>, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, ATTEMPTS, { ...params, by: 'area' }),
    queryFn: () => refusedAttemptsByArea(params),
    placeholderData: (prev) => prev,
    enabled,
  });
