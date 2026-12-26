// The requests waiting on the company's management, gathered for one screen.
//
// A module whose requests run on the engine registers a DESK for each kind of them, which may cover
// several approval types: how to list what waits at the company's own rung, and how to decide one. The screen that gathers them reads no module's
// collection and decides nothing itself — `decide` is the module's own service, with its own
// permission, its own separation of duties and its own audit row, so a decision taken there is the
// same decision as one taken on the request's own screen.
import { type ApprovalTrailDto, type EntityRef, type ExecutiveDecisionDto } from '@ecms/contracts';
import { type AuthContext } from '../../shared/types';

export type WaitingRequest = Omit<ExecutiveDecisionDto, 'requestType' | 'notes'>;

export interface DecisionDesk {
  requestType: string;
  /** What waits on management or on this reader, longest wait first. */
  waiting: (ctx: AuthContext) => Promise<WaitingRequest[]>;
  /** Throws what the module's own screen would: not the reader's step, already decided, stale. */
  decide: (
    id: string,
    input: { decision: 'approved' | 'rejected'; comment: string | null; version: number },
    ctx: AuthContext,
  ) => Promise<void>;
  /** Who the request waits on now, for a note's notification. Null: it waits on nobody any more. */
  waitsOn: (id: string) => Promise<string[] | null>;
  /**
   * The record a note's notification opens, which whoever decides the request may open. Without one it
   * opens the page itself, which not all of them may.
   */
  recordOf?: (id: string) => EntityRef;
}

const desks = new Map<string, DecisionDesk>();

/** At module load, beside the type's own registration. Registering again replaces. */
export const registerDecisionDesk = (desk: DecisionDesk): void => {
  desks.set(desk.requestType, desk);
};

export const decisionDesks = (): DecisionDesk[] => [...desks.values()];

export const decisionDesk = (requestType: string): DecisionDesk | null =>
  desks.get(requestType) ?? null;

/**
 * Whether a request belongs on management's desk: the rung it has reached is the company's, or the
 * reader may decide it. A request still with its branch or its department is theirs, not
 * management's, and listing it would bury what is.
 */
export const waitsOnManagement = (trail: ApprovalTrailDto): boolean =>
  trail.viewerMayDecide ||
  (trail.currentStep !== null && trail.steps[trail.currentStep]?.level === 'organization');

/** How many of a type's oldest waiting requests are read for one page. */
export const DECISION_DESK_SCAN = 100;

/** `Promise.all` a few at a time: a trail is several reads, and a hundred at once is a burst. */
export const inBatches = async <T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
  size = 10,
): Promise<R[]> => {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  }
  return out;
};
