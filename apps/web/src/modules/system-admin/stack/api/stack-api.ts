// «البرمجيات والإصدارات»'s client: one read and one action. Its own file, as every system-admin
// surface has its own client.
//
// The read is the whole page — about ninety rows, filtered on the screen. The action asks the
// worker for a check now; the answer is the page again, carrying `check.requestedAt`, and while a
// check is waiting or running the page asks again every few seconds. The worker's end-of-run
// signal (`platform.softwareStack`) refreshes it sooner.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type SoftwareStackDto } from '@ecms/contracts';
import { get, post, type ReadOptions } from '../../../../shared/lib/api-client';
import { checkInFlight } from '../lib/stack-status';

/** The key the realtime registry refreshes (`platform.softwareStack`). */
export const softwareStackKey = ['platform', 'stack'] as const;

/** How often the page asks again while a check is waiting or running. */
export const STACK_CHECK_POLL_MS = 5_000;

export const getSoftwareStack = (options: ReadOptions = {}): Promise<SoftwareStackDto> =>
  get<SoftwareStackDto>('/platform/software-stack', options);

/** «فحص الآن». Takes nothing (`RequestSoftwareStackCheckSchema` is a strict empty object). */
export const requestSoftwareStackCheck = (): Promise<SoftwareStackDto> =>
  post<SoftwareStackDto>('/platform/software-stack/checks', {});

export const useSoftwareStack = () =>
  useQuery({
    queryKey: softwareStackKey,
    queryFn: ({ signal }) => getSoftwareStack({ signal }),
    refetchInterval: (query) => (checkInFlight(query.state.data) ? STACK_CHECK_POLL_MS : false),
  });

export const useRequestStackCheck = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => requestSoftwareStackCheck(),
    onSuccess: (dto) => {
      client.setQueryData(softwareStackKey, dto);
    },
    // Settled rather than `onError`: a mutation that declares its own `onError` opts out of the
    // global toast (`shared/lib/query-client.ts`), and a refusal — a check already running
    // (`SOFTWARE_STACK_CHECK_BUSY`) — must still say so. Asking again then shows that check in
    // flight, and the page follows it.
    onSettled: (_dto, error) => {
      if (error !== null) void client.invalidateQueries({ queryKey: softwareStackKey });
    },
  });
};
