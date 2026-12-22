// HR › Fingerprint registration — the registering half of the fingerprint machines, for HR.
//
// It lives beside the fleet service because it asks the same branch servers through the same queue;
// the page, its key and its role are HR's. Every read and act takes the caller's scope from
// `attendanceFingerprint.register`, so a branch's registrar sees and reaches that branch's machines
// only. Reads are cut down to what registering needs (no address, serial, admin list or settings).
import { Types } from 'mongoose';
import {
  HR_FP_KINDS,
  type CreateHrFpRequest,
  type CreateItFpTransfer,
  type HrFpKind,
  type HrFpMachineDto,
  type HrFpMachineState,
  type HrFpPersonDto,
  type HrFpRequestDto,
  type HrFpTransferBlock,
  type HrFpTransferDto,
  type HrFpTransferTargetDto,
  type HrFpTransferTargetsDto,
  type ItFpCommandStatus,
  type ItFpMachineDto,
  type ItFpPerson,
  type ItFpTransferStatus,
} from '@ecms/contracts';
import { cryptoService } from '../../../platform/crypto/crypto.service';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
import { itFingerprintFleetService as fleet } from './fleet.service';
import {
  ItFpCommandModel,
  ItFpMachineModel,
  ItFpTransferModel,
  type ItFpCommandDoc,
  type ItFpMachineDoc,
  type ItFpTransferDoc,
} from './fleet.model';
import { OPEN_STATUSES, branchFilter, visibleBranches } from './fleet-shared';

const RECENT = 20;
const RECENT_TRANSFERS = 50;
const UNREACHABLE = ['reconnecting', 'offline', 'error', 'disconnected', 'failed'];

/** The same reading as the IT dashboard's `machineState` (web, terminal3d/machine-light.ts). */
export const registrationState = (
  m: Pick<ItFpMachineDto, 'serverOnline' | 'enabled' | 'live' | 'lastSync'>,
): HrFpMachineState => {
  if (!m.serverOnline) return 'serverOffline';
  if (!m.enabled) return 'off';
  if (m.live?.state === 'listening') return 'ready';
  if (m.live !== null && UNREACHABLE.includes(m.live.state)) return 'unreachable';
  return m.lastSync?.status === 'failed' ? 'unreachable' : 'ready';
};

const sameName = (a: string | null, b: string | null): boolean =>
  a === null || b === null || a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a machine may take this person from another one, and if not, why. */
export const transferBlock = (
  from: { fpVersion: number | null; name: string | null },
  to: { state: HrFpMachineState; fpVersion: number | null },
  /** Who holds the same ID on the target, if anyone. */
  held: Pick<ItFpPerson, 'name' | 'admin'> | null,
  becomingAdmin: boolean,
): HrFpTransferBlock | null => {
  if (held?.admin === true || becomingAdmin) return 'admin';
  if (held !== null && !sameName(from.name, held.name)) return 'otherPerson';
  if (to.state !== 'ready') return to.state;
  return from.fpVersion === null || from.fpVersion !== to.fpVersion ? 'algorithm' : null;
};

const BLOCKED: Record<HrFpTransferBlock, string> = {
  serverOffline: 'its branch server is offline',
  off: 'it is turned off',
  unreachable: 'it is not answering its branch server',
  algorithm: 'it uses a different fingerprint algorithm, so the person has to register on it',
  admin: 'this ID is an admin there. Only IT can change an admin',
  otherPerson: 'this ID belongs to somebody else there',
};

const toTransferDto = (t: ItFpTransferDoc): HrFpTransferDto => ({
  id: String(t._id),
  userId: t.userId,
  personName: t.personName,
  fromMachineName: t.fromMachineName,
  toMachineKey: t.toMachineKey,
  toMachineName: t.toMachineName,
  status: t.status as ItFpTransferStatus,
  message: t.message,
  createdAt: t.createdAt.toISOString(),
});

/** An ID on its way to being a machine admin: asked for by IT, not reported by the machine yet. */
const becomingAdminOn = async (machineKeys: string[], userId: string): Promise<Set<string>> => {
  const rows = await ItFpCommandModel.find({
    machineKey: { $in: machineKeys },
    userId,
    status: { $in: OPEN_STATUSES },
    $or: [{ kind: 'make_admin' }, { kind: 'add_person', 'params.admin': true }],
  })
    .select({ machineKey: 1 })
    .lean<Pick<ItFpCommandDoc, 'machineKey'>[]>()
    .exec();
  return new Set(rows.map((r) => r.machineKey));
};

const toRequestDto = (c: ItFpCommandDoc): HrFpRequestDto => {
  const presses = Number(c.result?.['presses'] ?? 0);
  return {
    id: String(c._id),
    kind: c.kind as HrFpKind,
    machineKey: c.machineKey,
    machineName: c.machineName,
    userId: c.userId ?? '',
    personName: c.personName,
    finger: typeof c.params?.finger === 'number' ? c.params.finger : null,
    status: c.status as ItFpCommandStatus,
    message: c.message,
    presses: Number.isFinite(presses) ? presses : 0,
    requestedBy: c.requestedByName,
    createdAt: c.createdAt.toISOString(),
  };
};

/**
 * A finger asked for right after its person was added carries no name: the branch server has not sent
 * the machine's new list yet. The addition itself, on the same machine and before it, has the name.
 */
const withNames = async (rows: ItFpCommandDoc[]): Promise<HrFpRequestDto[]> => {
  const unnamed = rows.filter((r) => r.personName === null && r.userId !== null);
  if (unnamed.length === 0) return rows.map(toRequestDto);
  const additions = await ItFpCommandModel.find({
    kind: 'add_person',
    status: 'succeeded',
    $or: unnamed.map((r) => ({ machineKey: r.machineKey, userId: r.userId })),
  })
    .sort({ createdAt: -1 })
    .select({ machineKey: 1, userId: 1, personName: 1, createdAt: 1 })
    .lean<ItFpCommandDoc[]>()
    .exec();
  return rows.map((r) => {
    const added = additions.find(
      (a) => a.machineKey === r.machineKey && a.userId === r.userId && a.createdAt <= r.createdAt,
    );
    return { ...toRequestDto(r), personName: r.personName ?? added?.personName ?? null };
  });
};

class ItFpRegistrationService {
  async machines(scope: ScopeSelector): Promise<HrFpMachineDto[]> {
    const { machines } = await fleet.fleet(scope, false);
    return machines.map((m) => ({
      key: m.key,
      name: m.name,
      branch: m.branch,
      serverName: m.serverName,
      role: m.role,
      state: registrationState(m),
      busy: m.busy > 0,
      people: m.people,
    }));
  }

  async people(
    key: string,
    search: string | undefined,
    scope: ScopeSelector,
  ): Promise<HrFpPersonDto[]> {
    const people = await fleet.machinePeople(key, search, scope);
    return people.map((p) => ({ id: p.id, name: p.name, locked: p.admin }));
  }

  /** The last registrations in reach — additions and fingers only, never IT's other actions. */
  async recent(scope: ScopeSelector): Promise<HrFpRequestDto[]> {
    const rows = await ItFpCommandModel.find({
      ...branchFilter<ItFpCommandDoc>('branchId', visibleBranches(scope)),
      kind: { $in: [...HR_FP_KINDS] },
    })
      .sort({ createdAt: -1 })
      .limit(RECENT)
      .lean<ItFpCommandDoc[]>()
      .exec();
    return withNames(rows);
  }

  async request(id: string, scope: ScopeSelector): Promise<HrFpRequestDto> {
    const row = await ItFpCommandModel.findOne({
      ...branchFilter<ItFpCommandDoc>('branchId', visibleBranches(scope)),
      _id: new Types.ObjectId(id),
      kind: { $in: [...HR_FP_KINDS] },
    })
      .lean<ItFpCommandDoc>()
      .exec();
    if (row === null) throw new NotFoundError('registration not found');
    const [request] = await withNames([row]);
    return request ?? toRequestDto(row);
  }

  async create(
    ctx: AuthContext,
    input: CreateHrFpRequest,
    scope: ScopeSelector,
  ): Promise<{ request: HrFpRequestDto; existing: boolean }> {
    if (input.kind === 'enroll_finger')
      await this.refuseAdmin(input.machineKey, input.userId, scope);
    // `admin: false` is written out, so the command says it whatever a branch server assumes.
    const params =
      input.kind === 'add_person'
        ? { name: input.params.name, admin: false }
        : { finger: input.params.finger };
    const { command, existing } = await fleet.command(
      ctx,
      { kind: input.kind, machineKey: input.machineKey, userId: input.userId, params },
      scope,
    );
    return { request: await this.request(command.id, scope), existing };
  }

  /** The other machines in reach, and whether each can take this person's fingerprints. */
  async transferTargets(
    fromKey: string,
    userId: string,
    scope: ScopeSelector,
  ): Promise<HrFpTransferTargetsDto> {
    const { machines } = await fleet.fleet(scope, false);
    const from = machines.find((m) => m.key === fromKey);
    if (from === undefined) throw new NotFoundError('machine not found');
    const keys = machines.map((m) => m.key);
    const [rows, becoming] = await Promise.all([
      ItFpMachineModel.find({ key: { $in: keys } })
        .select({ key: 1, people: { $elemMatch: { id: userId } } })
        .lean<Pick<ItFpMachineDoc, 'key' | 'people'>[]>()
        .exec(),
      becomingAdminOn(keys, userId),
    ]);
    const heldOn = new Map(rows.map((r) => [r.key, r.people?.[0] ?? null]));
    const name = heldOn.get(fromKey)?.name ?? null;
    const targets = machines
      .filter((m) => m.key !== fromKey)
      .map((m): HrFpTransferTargetDto => {
        const state = registrationState(m);
        const held = heldOn.get(m.key) ?? null;
        return {
          key: m.key,
          name: m.name,
          branch: m.branch,
          serverName: m.serverName,
          people: m.people,
          state,
          has: held !== null,
          block: transferBlock(
            { fpVersion: from.fpVersion, name },
            { state, fpVersion: m.fpVersion },
            held,
            becoming.has(m.key),
          ),
        };
      });
    return { available: cryptoService.available(), targets };
  }

  /**
   * One person's fingerprints from one machine in reach to another. IT's own move does the work; here
   * an admin at either end is refused, and so is an ID that is somebody else's on the target: the
   * move would write over their fingerprints.
   */
  async transfer(
    ctx: AuthContext,
    input: CreateItFpTransfer,
    scope: ScopeSelector,
  ): Promise<HrFpTransferDto> {
    await this.refuseAdmin(input.fromMachineKey, input.userId, scope);
    const { targets } = await this.transferTargets(input.fromMachineKey, input.userId, scope);
    const to = targets.find((m) => m.key === input.toMachineKey);
    if (to === undefined) throw new NotFoundError('machine not found');
    if (to.block !== null)
      throw new BusinessRuleError(
        `${to.name} cannot take ID ${input.userId}: ${BLOCKED[to.block]}.`,
      );
    const made = await fleet.transfer(ctx, input, scope);
    return {
      id: made.id,
      userId: made.userId,
      personName: made.personName,
      fromMachineName: made.from.machineName,
      toMachineKey: made.to.machineKey,
      toMachineName: made.to.machineName,
      status: made.status,
      message: made.message,
      createdAt: made.createdAt,
    };
  }

  /** The last transfers with BOTH ends in reach: one from or to another branch would name it. */
  async transfers(scope: ScopeSelector): Promise<HrFpTransferDto[]> {
    const visible = visibleBranches(scope);
    const rows = await ItFpTransferModel.find({
      $and: [
        branchFilter<ItFpTransferDoc>('fromBranchId', visible),
        branchFilter<ItFpTransferDoc>('toBranchId', visible),
      ],
    })
      .select({ payload: 0 })
      .sort({ createdAt: -1 })
      .limit(RECENT_TRANSFERS)
      .lean<ItFpTransferDoc[]>()
      .exec();
    return rows.map(toTransferDto);
  }

  /**
   * A finger added to a machine admin opens the machine's menu, so registering one's own finger under
   * an admin's ID would make oneself an admin. Refused for an admin on the machine, and for a person
   * IT is making one right now.
   */
  private async refuseAdmin(
    machineKey: string,
    userId: string,
    scope: ScopeSelector,
  ): Promise<void> {
    const { machine } = await fleet.machine(machineKey, scope, false);
    const listed = await fleet.machinePeople(machineKey, userId, scope);
    const becoming = await becomingAdminOn([machineKey], userId);
    if (
      machine.admins.some((a) => a.id === userId) ||
      listed.some((p) => p.id === userId && p.admin) ||
      becoming.has(machineKey)
    ) {
      throw new BusinessRuleError(
        `ID ${userId} is an admin on ${machine.name}. Only IT can register an admin's fingerprint.`,
      );
    }
  }
}

export const itFpRegistrationService = new ItFpRegistrationService();
