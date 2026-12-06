// The send queue's kinds (offline-mode design §3.1, §3.7, §3.10, ADR-043 decision 9): the closed
// list of forms that may be filled without a network and sent when a session is live again.
//
// The platform knows no module: each module registers what it contributes from its own
// `modules/<module>/offline.ts`, as it registers its reads and routes (`allow-list.ts`). In v1 only
// HR registers, one kind, `attendanceRegularization`, self-service only. `kinds.spec.ts` imports
// every module's `offline.ts` and pins the registered kinds to exactly that, so a new kind fails it
// until the pin is edited and the kind is reviewed against §3.7's rule:
//   1. the record's employee is the caller's own employee, and the caller files it;
//   2. it involves no money and no approval or decision;
//   3. nothing the person must see before filing comes from the server, and waiting cannot change
//      whether it is valid;
//   4. the server is idempotent on a client-generated id with a unique index, and answers a repeat
//      with the existing record before any rule;
//   5. the server stamps its own time.
// A check-in, an approval, anything with money is never a kind: those fail at once offline
// (ADR-044), and the punch card's code never imports this folder (`offline-guards.spec.ts`).
import { type QueryKey } from '@tanstack/react-query';

/**
 * What a kind's body is checked with before it is queued and again before it is sent: a contracts
 * schema (zod's `safeParse` answers this shape). The web holds no zod of its own, so the registry
 * names only what it calls.
 */
export interface BodySchema<Body> {
  safeParse: (value: unknown) => { success: true; data: Body } | { success: false };
}

/** One kind of queued form (§3.1). */
export interface QueueKind<Body> {
  /** Its name, the item's `kind`; pinned by `kinds.spec.ts`. */
  kind: string;
  /** The body as it is queued: the contracts' schema of the self-service filing. */
  schema: BodySchema<Body>;
  /** Send one item, under its own id as the `clientRequestId`: 201 or a 200 replay resolve. */
  send: (body: Body, clientRequestId: string) => Promise<unknown>;
  /** What a sent item makes stale: the module's queries it moves. */
  invalidates: QueryKey[];
  /** Where `queue.editResend` opens the item's form, with a new id (§3.7). */
  editPath: (itemId: string) => string;
  /** The i18n key of the form's title, as the pending-sends sheet names an item. */
  titleKey: string;
}

const registered = new Map<string, QueueKind<unknown>>();

/** Register a kind; one registered again under its name replaces the earlier one. */
export const registerQueueKind = <Body>(kind: QueueKind<Body>): void => {
  registered.set(kind.kind, kind as unknown as QueueKind<unknown>);
};

/** Every registered kind, in the order they were registered. */
export const queueKinds = (): readonly QueueKind<unknown>[] => [...registered.values()];

/** The kind named `kind`, or null when no module registered it. */
export const queueKindOf = (kind: string): QueueKind<unknown> | null =>
  registered.get(kind) ?? null;

/** Forget every kind (specs only). */
export const resetQueueKinds = (): void => {
  registered.clear();
};
