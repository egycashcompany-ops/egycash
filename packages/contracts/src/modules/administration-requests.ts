// What a document that asks for goods is sent, whatever it asks of (docs/12-planning/
// administration-module-phase-6.md §5): the purchase request's (`administration-procurement.ts`), moved
// here before the material request needed the same. Its lines carry how much was asked and how much was
// cancelled; an approver lowers a line and never raises it (OD-17 (ii), OD-39 A), and what is left of an
// approved one is cancelled line by line once some of it was served (OD-28 A).
//
// Each document exports these under its own names, which is what its routes and its screens import.
import { z } from 'zod';
import { integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { objectId } from '../common/index.js';
import { DecideApprovalSchema } from '../platform/approvals.js';
import { ADMINISTRATION_MAX_DOCUMENT_LINES } from './administration.js';

/** A line's quantity, in the item's base unit (design §2.1, Quantities). */
export const ADMINISTRATION_REQUEST_MAX_QTY = 1_000_000;
export const administrationRequestQty = zod3Number()
  .check(integer())
  .min(1)
  .max(ADMINISTRATION_REQUEST_MAX_QTY);

/** The catalog's `notes` bound (`administration-catalog.ts`), for a request's own texts. */
export const administrationRequestText = z.string().trim().check(utf16Max(2000));
export const administrationRequestLineNotes = z.string().trim().check(utf16Max(500));

/** A decision's, a return's or a cancel's reason (phase-2 §5): 1 to 1,000 characters, trimmed. */
export const administrationRequestReason = z.string().trim().min(1).check(utf16Max(1000));

/** The record's version as its writer read it. */
const version = zod3Number().check(integer()).min(0);

// ── A draft's lines ─────────────────────────────────────────────────────────

/** What a line asks for: no unit (the item's, OD-07) and no counter (the server's). */
export const AdministrationRequestLineSchema = z
  .object({
    itemId: objectId(),
    qty: administrationRequestQty,
    notes: administrationRequestLineNotes.optional(),
  })
  .strict();
export type AdministrationRequestLine = z.infer<typeof AdministrationRequestLineSchema>;

/** A line as an edit sends it: with the `lineId` of a line it keeps, without one for a new line. */
export const AdministrationRequestLineEditSchema = AdministrationRequestLineSchema.extend({
  lineId: objectId().optional(),
}).strict();
export type AdministrationRequestLineEdit = z.infer<typeof AdministrationRequestLineEditSchema>;

/**
 * A draft's whole list as an edit sends it: a line sent with its `lineId` keeps its id, one sent
 * without is new, and a line left out is gone. A `lineId` sent twice would make two lines of one, so
 * it is refused here, before any rule.
 */
export const administrationRequestLineEdits = z
  .array(AdministrationRequestLineEditSchema)
  .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
  .superRefine((lines, ctx) => {
    const seen = new Set<string>();
    lines.forEach((line, index) => {
      if (line.lineId === undefined) return;
      const id = line.lineId.toLowerCase();
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'lineId'],
          message: 'a line is sent once',
        });
      }
      seen.add(id);
    });
  });

// ── Its acts ────────────────────────────────────────────────────────────────

/**
 * Why an approver's cuts are refused (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on a
 * decision, OD-17 (ii); phase-2 §7.3): 'cuts.<i>.qty' with 'cutTooLarge' (more than the line's
 * open quantity), 'cuts.<i>.lineId' with 'unknownLine' (a line the request does not have), or
 * 'cuts' with 'nothingLeft' (every line would be left at nothing — such a request could never be
 * served, so the approver rejects it instead).
 */
export const ADMINISTRATION_REQUEST_CUT_PROBLEMS = [
  'cutTooLarge',
  'unknownLine',
  'nothingLeft',
] as const;
export type AdministrationRequestCutProblem = (typeof ADMINISTRATION_REQUEST_CUT_PROBLEMS)[number];

/**
 * Why the cancel of what is left of a request is refused, whatever serves it
 * (`ADMINISTRATION_TRANSITION_BLOCKED`'s detail `code` on it, phase-4 §4.4): 'lines' with
 * 'nothingOpen' (every line is served or cancelled in full); 'lines.<i>.lineId' with 'unknownLine' or
 * 'duplicateLine'; or 'lines.<i>.qty' with 'qtyTooLarge' (more than the line's open quantity, which
 * `message` gives). Each document adds its own word for a request nothing was served of yet, and what
 * else holds a line.
 */
export const ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS = [
  'nothingOpen',
  'unknownLine',
  'duplicateLine',
  'qtyTooLarge',
] as const;
export type AdministrationRequestRemainderProblem =
  (typeof ADMINISTRATION_REQUEST_REMAINDER_PROBLEMS)[number];

/** How much of one line of a request an act takes: a cut at a decision, or a cancel of what is left. */
export const AdministrationRequestLineAmountSchema = z
  .object({ lineId: objectId(), qty: administrationRequestQty })
  .strict();
export type AdministrationRequestLineAmount = z.infer<typeof AdministrationRequestLineAmountSchema>;

/**
 * A decision on the rung the caller decides (design §5.4 rows 3 and 4, and an intermediate rung's
 * in-state decision): the platform's `DecideApprovalSchema` — `approved` or `rejected`, a comment
 * the service requires on a rejection — plus the version the approver read and, on an approval
 * only, the cuts: the amount removed from each line's open quantity, which the line keeps as its
 * `cancelledQty`, and which the service bounds. A line is cut at most once per decision; a rejection
 * lowers nothing.
 */
export const DecideAdministrationRequestSchema = DecideApprovalSchema.extend({
  version,
  cuts: z
    .array(AdministrationRequestLineAmountSchema)
    .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
    .superRefine((cuts, ctx) => {
      const seen = new Set<string>();
      cuts.forEach((cut, index) => {
        const id = cut.lineId.toLowerCase();
        if (seen.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'lineId'],
            message: 'a line is cut once per decision',
          });
        }
        seen.add(id);
      });
    })
    .optional(),
})
  .strict()
  .superRefine((body, ctx) => {
    if (body.decision === 'rejected' && body.cuts !== undefined && body.cuts.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cuts'],
        message: 'a rejection lowers no line',
      });
    }
  });
export type DecideAdministrationRequest = z.infer<typeof DecideAdministrationRequestSchema>;

/**
 * The cancel of what is left of an approved request once some of it was served (OD-28 A; phase-4
 * §7.7): the version it was read at, always a reason, and the lines with how much of each — every
 * line's whole open quantity when none is named. The service bounds each by what is open.
 */
export const CancelAdministrationRequestRemainderSchema = z
  .object({
    version,
    reason: administrationRequestReason,
    lines: z
      .array(AdministrationRequestLineAmountSchema)
      .min(1)
      .max(ADMINISTRATION_MAX_DOCUMENT_LINES)
      .optional(),
  })
  .strict();
export type CancelAdministrationRequestRemainder = z.infer<
  typeof CancelAdministrationRequestRemainderSchema
>;
