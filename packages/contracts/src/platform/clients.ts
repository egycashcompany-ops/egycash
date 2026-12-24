// Clients as three modules keep them today, read by Marketing's registry through the `platform/clients`
// seam (ADR-048; docs/12-planning/marketing-module-design.md §5.2). The words both sides of the seam
// share: which list a row comes from, and what kind of client it names.
import { z } from 'zod';

/** The three lists: Operations' banks, ATM's banks, Gold's companies and funds. */
export const CLIENT_SOURCES = ['operationsBank', 'atmBank', 'goldCompany'] as const;
export const ClientSourceSchema = z.enum(CLIENT_SOURCES);
export type ClientSourceKey = z.infer<typeof ClientSourceSchema>;

/** What a client is. */
export const CLIENT_KINDS = ['bank', 'company', 'fund', 'government', 'other'] as const;
export const ClientKindSchema = z.enum(CLIENT_KINDS);
export type ClientKind = z.infer<typeof ClientKindSchema>;
