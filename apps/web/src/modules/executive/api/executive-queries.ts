// TanStack Query hooks for senior management. Three subtrees, the ones the realtime registry
// re-reads (`invalidation-registry.ts`): `figures`, `decisions` and `diary`.
//
// THE FIGURES AND THE REQUESTS READ THEMSELVES AGAIN every five minutes: they come from other
// modules' registers, and it is a screen left open on a desk. Of those modules' signals, a purchase
// order's alone re-reads the requests here, and none the figures.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateExecutiveAppointment,
  type CreateExecutiveFollowUp,
  type DecideExecutiveDecision,
  type UpdateExecutiveAppointment,
  type UpdateExecutiveFollowUp,
} from '@ecms/contracts';
import { featureKey, listKey } from '../../../shared/lib/query-keys';
import * as api from './executive-api';

const MODULE = 'executive';
const REREAD_MS = 300_000;

export const useExecutiveFigures = (params: api.FiguresParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'figures', params),
    queryFn: () => api.getFigures(params),
    placeholderData: (prev) => prev,
    refetchInterval: REREAD_MS,
    enabled,
  });

export const useShipmentTrend = (enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'figures', { trend: 'shipments' }),
    queryFn: () => api.getShipmentTrend(),
    refetchInterval: REREAD_MS,
    enabled,
  });

export const useExecutiveDecisions = (params: { page: number; pageSize: number }, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'decisions', params),
    queryFn: () => api.listDecisions(params),
    placeholderData: (prev) => prev,
    refetchInterval: REREAD_MS,
    enabled,
  });

export const useAppointments = (day: string, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'diary', { appointments: day }),
    queryFn: () => api.listAppointments(day),
    enabled,
  });

export const useFollowUps = (params: api.FollowUpsParams) =>
  useQuery({
    queryKey: listKey(MODULE, 'diary', { followUps: params }),
    queryFn: () => api.listFollowUps(params),
    placeholderData: (prev) => prev,
  });

export const useFollowUpDepartments = (enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'departmentOptions', {}),
    queryFn: () => api.listFollowUpDepartments(),
    staleTime: 300_000,
    enabled,
  });

export const useDiarySummary = (enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'diary', { summary: true }),
    queryFn: () => api.getDiarySummary(),
    enabled,
  });

/**
 * A write re-reads the subtrees it changes whether it was accepted or refused: a refusal here is
 * usually «somebody got there first», and the row behind the dialog is then the stale thing.
 *
 * The write is over once the FIRST subtree named, the list it was made from, is back: a row then
 * takes its next change with its new version in hand.
 */
const useExecutiveWrite = <TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  features: readonly string[],
  {
    elsewhere = () => [],
    toldByDialog = false,
  }: {
    /** What it moves outside this module. */
    elsewhere?: (input: TInput) => readonly unknown[][];
    /** Its dialog says every refusal, in words of its own: the shared toast would say it again in others. */
    toldByDialog?: boolean;
  } = {},
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    ...(toldByDialog ? { onError: () => undefined } : {}),
    onSettled: (_done: TResult | undefined, _error: unknown, input: TInput) => {
      const [own, ...others] = [
        ...features.map((feature) => featureKey(MODULE, feature)),
        ...elsewhere(input),
      ].map((queryKey) => qc.invalidateQueries({ queryKey }));
      for (const other of others) void other;
      return own;
    },
  });
};

/**
 * A decision is its own module's act, so whatever this tab holds of that module is read again when it
 * is next shown: the request's own page would go on offering the decision just taken.
 */
export const useDecide = () =>
  useExecutiveWrite(
    ({ ref, body }: { ref: api.DecisionRef; body: DecideExecutiveDecision }) =>
      api.decide(ref, body),
    ['decisions', 'figures'],
    { elsewhere: ({ ref }) => [ref.requestType.split('.', 1)], toldByDialog: true },
  );

export const useAddDecisionNote = () =>
  useExecutiveWrite(
    ({ ref, note }: { ref: api.DecisionRef; note: string }) => api.addDecisionNote(ref, note),
    ['decisions'],
    { toldByDialog: true },
  );

export const useSaveAppointment = () =>
  useExecutiveWrite(
    (
      input:
        { create: CreateExecutiveAppointment } | { id: string; update: UpdateExecutiveAppointment },
    ) =>
      'create' in input
        ? api.createAppointment(input.create)
        : api.updateAppointment(input.id, input.update),
    ['diary'],
  );

export const useDeleteAppointment = () =>
  useExecutiveWrite((id: string) => api.deleteAppointment(id), ['diary']);

/** A follow-up opened from an alert marks it as being followed: the figures carry that mark. */
export const useSaveFollowUp = () =>
  useExecutiveWrite(
    (
      input: { create: CreateExecutiveFollowUp } | { id: string; update: UpdateExecutiveFollowUp },
    ) =>
      'create' in input
        ? api.createFollowUp(input.create)
        : api.updateFollowUp(input.id, input.update),
    ['diary', 'figures'],
  );

export const useDeleteFollowUp = () =>
  useExecutiveWrite((id: string) => api.deleteFollowUp(id), ['diary', 'figures']);
