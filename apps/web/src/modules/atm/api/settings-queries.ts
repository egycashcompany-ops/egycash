// TanStack Query hooks for /atm/settings (ADR-013). Keys follow the platform factory —
// ['atm', feature, kind, params]. Invalidation facts worth stating:
//
//   · a mailbox save re-reads the card — its version, `hasSecret` and the branch names are the
//     server's; the PUT's own answer is put in the cache first, so the card follows at once;
//   · «قراءة الآن» can file tickets, so it stales the mail tickets (the pending list, the unread
//     badge, the log) as well as the card, whose `lastPoll` is now this run;
//   · the connection test stores nothing, so it stales nothing;
//   · a branch-links save stales the WHOLE ATM tree, not only its list: from the next request the
//     server answers a linked branch's people as the target branch — «أكتوبر هيشوف شغل المهندسين» —
//     so every ATM list already on screen may now be someone else's;
//   · «نقل البيانات» stales the whole ATM tree too, and so does a FAILED move: rows re-filed under
//     the target show on every ATM screen (and the source's mailbox row and settings follow), a
//     run cut off part-way has moved what it reached, and a 409 found a blocker the preview did
//     not show yet — either way the dialog's preview and the card's banner read the server again;
//   · a leader-departments save stales the leader pickers' names (`['atm','leaders']`): the next
//     close or edit dialog offers the people of the departments just ticked — and, after them, the
//     crew board and «القادة والأخصائيون» (`['atm','crewBoard']`, `['atm','crewRoles']`), whose
//     people are the same ticks, each in their branch (docs/12-planning/atm-crew-board.md R-5, §10.6);
//   · a crew job-titles save (§21, RT-17) stales the crew board and «القادة والأخصائيون», whose
//     people are those titles' holders while any is ticked; the leader pickers keep the departments,
//     so it leaves them alone; nor does it stale a cash-transfer query, as cash transfer never reads
//     the titles (§21, G-35); another desk's ATM screens read them on their next read (G-34);
//   · a display save puts its own answer in the cache: every ATM page draws with it at once, the
//     settings page's own preview included;
//   · a move preview exists only for a STORED source — any other branch is a 404 — so a links save
//     forgets the previews of the sources it removed, and a move refused 404 (another administrator
//     removed the link) forgets its own: a refresh asked while the removed row is still on screen
//     would otherwise toast that 404 for a link the reader has just removed.
//
// None of the others declares `onError`: a refused write reaches the reader through the global
// mutation toast in their own language (`shared/lib/query-client.ts`) — one failure, one message.
// The move does, because its dialog words the 409 itself («ظهر ما يمنعه منذ المعاينة»), where the
// global toast could only repeat the server's English sentence; so does the legacy history's start,
// whose dialog words its refusals (another run, a move, an unreadable source) the same way.
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type AtmDisplaySetting,
  type AtmBranchMovePreviewDto,
  type AtmLegacyImportBody,
  type AtmLegacySource,
  type AtmLegacySourceDto,
  type SaveAtmBranchLinks,
  type SaveAtmCrewJobTitles,
  type SaveAtmLeaderDepartments,
  type SaveAtmMailboxConfigInput,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { detailKey, featureKey, listKey } from '../../../shared/lib/query-keys';
import { atmCrewKeys } from './crew-queries';
import * as api from './settings-api';

const MODULE = 'atm';

const settingsKeys = {
  mailbox: featureKey(MODULE, 'mailbox'),
  mailTickets: featureKey(MODULE, 'mailTickets'),
  branchMove: featureKey(MODULE, 'branchMove'),
  leaders: featureKey(MODULE, 'leaders'),
};

/** The card's entries — exported so the page's specs fill exactly what it reads. */
export const atmMailboxKey = (): readonly unknown[] => listKey(MODULE, 'mailbox');
export const atmBranchLinksKey = (): readonly unknown[] => listKey(MODULE, 'branchLinks');
export const atmLeaderDepartmentsKey = (): readonly unknown[] =>
  listKey(MODULE, 'leaders', { kind: 'departments' });
/** The ATM crew's HR job titles card (§21). */
export const atmCrewJobTitlesKey = (): readonly unknown[] => listKey(MODULE, 'crewJobTitles');
/** How every ATM page reads — one entry for the whole session, read by `AtmDisplayScope`. */
export const atmDisplayKey = (): readonly unknown[] => listKey(MODULE, 'display');
export const atmBranchMovePreviewKey = (sourceBranchId: string): readonly unknown[] =>
  detailKey(MODULE, 'branchMove', sourceBranchId);
/** The legacy history card's sources, and one source's suggested cutover. */
export const atmLegacySourcesKey = (): readonly unknown[] => listKey(MODULE, 'legacyImport');
export const atmLegacyCutoverKey = (source: AtmLegacySource): readonly unknown[] =>
  detailKey(MODULE, 'legacyImport', `${source}:cutover`);

// ── The maintenance mailbox ─────────────────────────────────────────────────
/**
 * The mailbox card's document. Read again every 20 s while the card is open: «آخر قراءة» follows the
 * worker's minute readings, and «قراءة الآن» refused because a reading is running
 * (`ATM_MAIL_POLL_BUSY`) promises that reading's result there «بعد لحظات». A refetch never touches
 * a draft being edited — the form follows the server only when an editable field changes.
 */
export const useAtmMailboxConfig = () =>
  useQuery({
    queryKey: atmMailboxKey(),
    queryFn: () => api.getMailboxConfig(),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
  });

export const useSaveAtmMailboxConfig = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAtmMailboxConfigInput) => api.saveMailboxConfig(body),
    onSuccess: (saved) => {
      client.setQueryData(atmMailboxKey(), saved);
      void client.invalidateQueries({ queryKey: settingsKeys.mailbox });
    },
  });
};

export const useTestAtmMailbox = () => useMutation({ mutationFn: () => api.testMailbox() });

export const usePollAtmMailboxNow = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.pollMailboxNow(),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: settingsKeys.mailbox });
      void client.invalidateQueries({ queryKey: settingsKeys.mailTickets });
    },
  });
};

// ── Branches that work as one ───────────────────────────────────────────────
export const useAtmBranchLinks = () =>
  useQuery({ queryKey: atmBranchLinksKey(), queryFn: () => api.getBranchLinks() });

export const useSaveAtmBranchLinks = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAtmBranchLinks) => api.saveBranchLinks(body),
    onSuccess: (saved) => {
      client.setQueryData(atmBranchLinksKey(), saved);
      const sources = new Set(saved.links.map((link) => link.branchId));
      client.removeQueries({
        queryKey: settingsKeys.branchMove,
        predicate: (query) => !sources.has(String(query.queryKey[3])),
      });
      void client.invalidateQueries({ queryKey: [MODULE] });
    },
  });
};

// ── «نقل البيانات» ──────────────────────────────────────────────────────────
const branchMovePreview = (sourceBranchId: string) => ({
  queryKey: atmBranchMovePreviewKey(sourceBranchId),
  queryFn: (): Promise<AtmBranchMovePreviewDto> => api.getBranchMovePreview(sourceBranchId),
});

/** The dialog's preview of one stored source — asked only while the dialog is open. */
export const useAtmBranchMovePreview = (sourceBranchId: string | null, enabled = true) =>
  useQuery({
    ...branchMovePreview(sourceBranchId ?? ''),
    enabled: enabled && sourceBranchId !== null,
  });

/**
 * Every stored source's preview, in the links' order — the card's banner names each source that
 * still holds rows, so an October left un-moved is said on the card rather than found later.
 */
export const useAtmBranchMovePreviews = (sourceBranchIds: readonly string[], enabled = true) =>
  useQueries({
    queries: sourceBranchIds.map((sourceBranchId) => ({
      ...branchMovePreview(sourceBranchId),
      enabled,
    })),
  });

/** One preview asked NOW — the card's question right after a new link is saved. */
export const useAskAtmBranchMovePreview = () => {
  const client = useQueryClient();
  return (sourceBranchId: string): Promise<AtmBranchMovePreviewDto> =>
    client.fetchQuery(branchMovePreview(sourceBranchId));
};

export const useMoveAtmBranchData = () => {
  const client = useQueryClient();
  const restale = (): void => void client.invalidateQueries({ queryKey: [MODULE] });
  return useMutation({
    mutationFn: (input: { sourceBranchId: string; expectedTargetBranchId?: string }) =>
      api.moveBranchData(input.sourceBranchId, input.expectedTargetBranchId),
    onSuccess: restale,
    onError: (error, input) => {
      if (error instanceof ApiError && error.status === 404) {
        client.removeQueries({ queryKey: atmBranchMovePreviewKey(input.sourceBranchId) });
      }
      restale();
    },
  });
};

// ── Whose names the leader pickers offer ────────────────────────────────────
export const useAtmLeaderDepartments = () =>
  useQuery({ queryKey: atmLeaderDepartmentsKey(), queryFn: () => api.getLeaderDepartments() });

export const useSaveAtmLeaderDepartments = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAtmLeaderDepartments) => api.saveLeaderDepartments(body),
    onSuccess: (saved) => {
      client.setQueryData(atmLeaderDepartmentsKey(), saved);
      // The pickers' names follow the departments just saved — and so do the crew board's people,
      // the roles screen's and (§22.9.4) the standing page's, the same ticks (R-5).
      void client.invalidateQueries({ queryKey: settingsKeys.leaders });
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
      void client.invalidateQueries({ queryKey: atmCrewKeys.roles });
      void client.invalidateQueries({ queryKey: atmCrewKeys.standing });
    },
  });
};

// ── The ATM crew's HR job titles (§21) ─────────────────────────────────────
export const useAtmCrewJobTitles = () =>
  useQuery({ queryKey: atmCrewJobTitlesKey(), queryFn: () => api.getCrewJobTitles() });

export const useSaveAtmCrewJobTitles = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAtmCrewJobTitles) => api.saveCrewJobTitles(body),
    onSuccess: (saved) => {
      client.setQueryData(atmCrewJobTitlesKey(), saved);
      // The crew board's people, the roles screen's and (§22.9.4) the standing page's are the
      // titles' holders (RT-4).
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
      void client.invalidateQueries({ queryKey: atmCrewKeys.roles });
      void client.invalidateQueries({ queryKey: atmCrewKeys.standing });
    },
  });
};

// ── How the ATM pages read ──────────────────────────────────────────────────
/**
 * The text size, bold or not, and the tables' lines — read once and kept: it changes only when
 * the /atm/settings card saves it, and that save puts its answer here.
 */
export const useAtmDisplay = () =>
  useQuery({
    queryKey: atmDisplayKey(),
    queryFn: () => api.getDisplay(),
    staleTime: 5 * 60_000,
  });

export const useSaveAtmDisplay = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AtmDisplaySetting) => api.saveDisplay(body),
    onSuccess: (saved) => {
      client.setQueryData(atmDisplayKey(), saved);
    },
  });
};

// ── The legacy history ──────────────────────────────────────────────────────
// The start is a mutation; the run's steps and an undo are LOOPS the card drives (one step, one
// batch per request), so they are plain calls (`settings-api.ts`): the card re-reads its sources
// when a loop ends or stops. The preview is a read, kept per body: the dialog asks again when the
// cut or the open-row switch changes, and keeps the last numbers on screen (dimmed) meanwhile.
/**
 * The card's rows. While a row shows a run another window drives (`active`, on the server's
 * clock), the list is read again every 15 seconds — nothing else tells this window when that run
 * pauses or ends (no realtime event, no refetch on focus).
 */
export const useAtmLegacySources = (enabled = true) =>
  useQuery({
    queryKey: atmLegacySourcesKey(),
    queryFn: () => api.getLegacySources(),
    enabled,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((row) => row.lastRun?.active === true) ? 15_000 : false,
  });

/**
 * The card's rows as the server holds them NOW — what «تراجع» asks with. A read somebody waits on,
 * so it runs at once while not online and fails there, rather than pausing on the rows held and
 * opening its question by itself once the api answers again (`shared/lib/query-client.ts`).
 */
export const useAskAtmLegacySources = () => {
  const client = useQueryClient();
  return (): Promise<AtmLegacySourceDto[]> =>
    client.fetchQuery({
      queryKey: atmLegacySourcesKey(),
      queryFn: () => api.getLegacySources(),
      staleTime: 0,
    });
};

/** The moment the source's branch began working in ECMS — asked when its dialog opens. */
export const useAtmLegacyCutover = (source: AtmLegacySource | null) =>
  useQuery({
    queryKey: atmLegacyCutoverKey(source ?? 'alex'),
    queryFn: () => api.getLegacyCutover(source as AtmLegacySource),
    enabled: source !== null,
    staleTime: 0,
  });

export const useAtmLegacyPreview = (body: AtmLegacyImportBody | null) =>
  useQuery({
    queryKey: detailKey(MODULE, 'legacyImport', JSON.stringify(body)),
    queryFn: ({ signal }) => api.previewLegacyImport(body as AtmLegacyImportBody, signal),
    enabled: body !== null,
    staleTime: 0,
    // A whole source is read: a failure is shown with its retry, never repeated unasked.
    retry: false,
    // The last numbers stay while a changed cut is read — never another source's.
    placeholderData: (previous) =>
      previous !== undefined && previous.source === body?.source ? previous : undefined,
  });

/**
 * «استيراد» — starts a run; the card then steps it. It declares `onError`: the dialog words the
 * refusal itself (another run, a move, an unreadable source), and the card re-reads either way —
 * a 409 means the sources' rows are not what the card shows.
 */
export const useStartAtmLegacyImport = () => {
  const client = useQueryClient();
  const restale = (): void => void client.invalidateQueries({ queryKey: atmLegacySourcesKey() });
  return useMutation({
    mutationFn: (body: AtmLegacyImportBody) => api.startLegacyImport(body),
    onSuccess: restale,
    onError: restale,
  });
};

/** Re-reads the card — after a loop ends, stops or fails. */
export const useRestaleAtmLegacySources = () => {
  const client = useQueryClient();
  return (): void => void client.invalidateQueries({ queryKey: atmLegacySourcesKey() });
};
