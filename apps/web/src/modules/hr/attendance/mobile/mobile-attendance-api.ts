// The phone check-in's api/ surface and its TanStack Query hooks (ADR-013).
//
// Four readers, one per screen: the employee's own day (the welcome card), the areas (HR draws
// them), the phones waiting for or holding approval (HR), and the refused attempts (review). Every
// write that changes what the welcome card shows invalidates the employee's own day, and a punch
// also invalidates the month on «حضوري», which now has a new row to show.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ApproveMobileDevice,
  type AttendanceAreaDto,
  type CreateAttendanceArea,
  type DecideMobileDevice,
  type MobileAttendanceDeviceDto,
  type MobilePunch,
  type MobilePunchOptions,
  type MobilePunchOptionsDto,
  type MyMobileAttendanceDto,
  type Paginated,
  type PasskeyCreationOptionsDto,
  type RefusedPunchAttemptDto,
  type RegisterMobileDevice,
  type ReportClientPunchRefusal,
  type UpdateAttendanceArea,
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
import { listKey } from '../../../../shared/lib/query-keys';

const MODULE = 'hr';
const BASE = '/hr/attendance';

// ── Raw calls ───────────────────────────────────────────────────────────────

export const getMyMobileAttendance = (): Promise<MyMobileAttendanceDto> =>
  get<MyMobileAttendanceDto>(`${BASE}/mobile/me`);

/** The fingerprint credential is made on the phone against this challenge. */
export const mobileDeviceOptions = (): Promise<PasskeyCreationOptionsDto> =>
  post<PasskeyCreationOptionsDto>(`${BASE}/mobile/me/device/options`, {});
export const registerMobileDevice = (body: RegisterMobileDevice): Promise<MyMobileAttendanceDto> =>
  post<MyMobileAttendanceDto>(`${BASE}/mobile/me/device`, body);
/** The employee withdraws a request still waiting for HR (a wrong phone, a lost code). */
export const withdrawMobileDevice = (): Promise<MyMobileAttendanceDto> =>
  del<MyMobileAttendanceDto>(`${BASE}/mobile/me/device`);

/** A challenge bound to this person, this session and this kind — asked before the tap. */
export const mobilePunchOptions = (
  body: MobilePunchOptions,
): Promise<MobilePunchOptionsDto> =>
  post<MobilePunchOptionsDto>(`${BASE}/mobile/me/punch/options`, body);
export const mobilePunch = (body: MobilePunch): Promise<MyMobileAttendanceDto> =>
  post<MyMobileAttendanceDto>(`${BASE}/mobile/me/punch`, body);
export const reportClientPunchRefusal = (body: ReportClientPunchRefusal): Promise<void> =>
  post<void>(`${BASE}/mobile/me/attempts`, body);

export const listAttendanceAreas = (): Promise<AttendanceAreaDto[]> =>
  get<AttendanceAreaDto[]>(`${BASE}/areas`);
export const createAttendanceArea = (body: CreateAttendanceArea): Promise<AttendanceAreaDto> =>
  post<AttendanceAreaDto>(`${BASE}/areas`, body);
export const updateAttendanceArea = (
  id: string,
  body: UpdateAttendanceArea,
): Promise<AttendanceAreaDto> => patch<AttendanceAreaDto>(`${BASE}/areas/${id}`, body);
export const deleteAttendanceArea = (id: string): Promise<void> =>
  del<void>(`${BASE}/areas/${id}`);

export const listMobileDevices = (
  params: QueryParams,
): Promise<Paginated<MobileAttendanceDeviceDto>> =>
  getPage<MobileAttendanceDeviceDto>(`${BASE}/mobile-devices${buildQuery(params)}`);
export const approveMobileDevice = (
  id: string,
  body: ApproveMobileDevice,
): Promise<MobileAttendanceDeviceDto> =>
  post<MobileAttendanceDeviceDto>(`${BASE}/mobile-devices/${id}/approve`, body);
export const rejectMobileDevice = (
  id: string,
  body: DecideMobileDevice,
): Promise<MobileAttendanceDeviceDto> =>
  post<MobileAttendanceDeviceDto>(`${BASE}/mobile-devices/${id}/reject`, body);
export const revokeMobileDevice = (
  id: string,
  body: DecideMobileDevice,
): Promise<MobileAttendanceDeviceDto> =>
  post<MobileAttendanceDeviceDto>(`${BASE}/mobile-devices/${id}/revoke`, body);

export const listRefusedPunchAttempts = (
  params: QueryParams,
): Promise<Paginated<RefusedPunchAttemptDto>> =>
  getPage<RefusedPunchAttemptDto>(`${BASE}/punch-attempts${buildQuery(params)}`);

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

export const useAttendanceAreas = () =>
  useQuery({ queryKey: listKey(MODULE, AREAS, {}), queryFn: listAttendanceAreas });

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

const useDeviceDecision = <B>(
  call: (id: string, body: B) => Promise<MobileAttendanceDeviceDto>,
) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: B }) => call(id, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, DEVICES] }),
    // The dialog says what went wrong, in place; the global toast would say it a second time.
    onError: () => undefined,
  });
};

export const useApproveMobileDevice = () => useDeviceDecision(approveMobileDevice);
export const useRejectMobileDevice = () => useDeviceDecision(rejectMobileDevice);
export const useRevokeMobileDevice = () => useDeviceDecision(revokeMobileDevice);

export const useRefusedPunchAttempts = (params: Record<string, string | number>) =>
  useQuery({
    queryKey: listKey(MODULE, ATTEMPTS, params),
    queryFn: () => listRefusedPunchAttempts(params),
    placeholderData: (prev) => prev,
  });
