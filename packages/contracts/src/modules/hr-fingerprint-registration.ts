// HR › Fingerprint registration — add a person to a branch's fingerprint machine and register their
// fingers, and nothing else (owner request, 2026-12-22: «only for registration … if someone is
// assigned to a specific branch only its machines are available … not everyone can delete or add an
// admin»).
//
// It drives the same machines as IT › Fingerprint machines, through the same command queue, behind a
// key of its own. What the key cannot do is not merely hidden: the request below has no admin flag
// and no other kind, so a delete, a rename, a machine setting or an admin cannot even be asked for.
import { z } from 'zod';
import { zod3Number } from '../common/zod-compat.js';
import {
  CreateItFpCommandSchema,
  ItFpMachineKeyParamSchema,
  type ItFpBranchRefDto,
  type ItFpCommandStatus,
  type ItFpTransferStatus,
} from './it-fingerprint-fleet.js';

/** The one key of the page (declared in apps/api/src/modules/hr/hr.module.ts). */
export const HR_FP_REGISTER = 'attendanceFingerprint.register';

export const HR_FP_KINDS = ['add_person', 'enroll_finger'] as const;
export type HrFpKind = (typeof HR_FP_KINDS)[number];

// The machine key, the person's ID, the name and the finger follow the machine's own rules, which
// `CreateItFpCommandSchema` holds: every request is read through it as well.
const fits = (v: unknown): boolean => CreateItFpCommandSchema.safeParse(v).success;

export const CreateHrFpRequestSchema = z
  .discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('add_person'),
        machineKey: z.string(),
        userId: z.string(),
        params: z.object({ name: z.string().trim() }).strict(),
      })
      .strict(),
    z
      .object({
        kind: z.literal('enroll_finger'),
        machineKey: z.string(),
        userId: z.string(),
        params: z.object({ finger: zod3Number() }).strict(),
      })
      .strict(),
  ])
  .refine(fits, {
    message:
      'check the ID (1–9 digits, not starting with 0), the name (24 letters at most) and the finger',
  });
export type CreateHrFpRequest = z.infer<typeof CreateHrFpRequestSchema>;

export const HrFpRequestParamSchema = z
  .object({ id: z.string().regex(/^[0-9a-f]{24}$/i) })
  .strict();

/** Whether a machine can take a registration now, and if not, where to look. */
export type HrFpMachineState = 'ready' | 'serverOffline' | 'off' | 'unreachable';

/** A machine as this page needs it: no address, serial, admins or settings. */
export interface HrFpMachineDto {
  key: string;
  name: string;
  branch: ItFpBranchRefDto;
  serverName: string;
  role: 'attendance' | 'enroll';
  state: HrFpMachineState;
  busy: boolean;
  people: number;
}

export interface HrFpPersonDto {
  id: string;
  name: string | null;
  /** A machine admin: whoever adds a finger there could open the machine's menu, so only IT may. */
  locked: boolean;
}

export interface HrFpRequestDto {
  id: string;
  kind: HrFpKind;
  machineKey: string;
  machineName: string;
  userId: string;
  personName: string | null;
  finger: number | null;
  status: ItFpCommandStatus;
  message: string | null;
  /** Presses the machine has read so far. */
  presses: number;
  requestedBy: string | null;
  createdAt: string;
}

// ── After a registration: the same person onto the branch's other machines ─────────────────────
// (owner, 2026-12-22: «after registering person the panel of transferring fingerprints will appear»)
// The request itself is IT's `CreateItFpTransferSchema`; what differs is what the server allows.

export const HrFpTransferTargetsQuerySchema = z
  .object({
    fromMachineKey: ItFpMachineKeyParamSchema.shape.key,
    userId: z.string().regex(/^[1-9][0-9]{0,8}$/),
  })
  .strict();
export type HrFpTransferTargetsQuery = z.infer<typeof HrFpTransferTargetsQuerySchema>;

/**
 * Why a machine cannot take this person: it cannot be reached, it reads fingerprints another way, or
 * the ID there is an admin's or somebody else's, whose fingerprints a transfer would overwrite.
 */
export type HrFpTransferBlock =
  Exclude<HrFpMachineState, 'ready'> | 'algorithm' | 'admin' | 'otherPerson';

export interface HrFpTransferTargetDto {
  key: string;
  name: string;
  branch: ItFpBranchRefDto;
  serverName: string;
  people: number;
  state: HrFpMachineState;
  /** The person is on it already: a transfer brings their fingerprints up to date. */
  has: boolean;
  block: HrFpTransferBlock | null;
}

export interface HrFpTransferTargetsDto {
  /** False while ECMS encryption is not set up: fingerprints are never carried unsealed. */
  available: boolean;
  targets: HrFpTransferTargetDto[];
}

export interface HrFpTransferDto {
  id: string;
  userId: string;
  personName: string | null;
  fromMachineName: string;
  toMachineKey: string;
  toMachineName: string;
  status: ItFpTransferStatus;
  message: string | null;
  createdAt: string;
}
