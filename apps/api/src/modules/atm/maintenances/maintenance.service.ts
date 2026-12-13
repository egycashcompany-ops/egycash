// Maintenance behaviour — the legacy /atm_maintenance(+_done) handlers ported by parity
// (contad_app.js:1045-2200), plus the create-from-mail path the mail-ticket service calls.
// The differences from replenishment are the legacy's own, not a redesign — port doc §2.3.
import {
  ATM_LEADER_NAMED,
  ErrorCodes,
  atmLeaderNamed,
  normalizeAtmMachineCode,
  type AtmLeaderOptionDto,
  type AtmOpenBoardQuery,
  type BulkUpdateAtmMaintenances,
  type CloseAtmMaintenances,
  type AtmDoneRangeQuery,
  type ListAtmDoneOperationsQuery,
  type ListAtmOpenOperationsQuery,
  type OpenAtmMaintenances,
  type Paginated,
  type UpdateAtmMaintenance,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { auditService, type AuditEntry } from '../../../platform/audit';
import { getDirectoryEmployee } from '../../../platform/directory';
import { type AuthContext, scopeSelector } from '../../../shared/types';
import { BusinessRuleError, ConflictError } from '../../../shared/errors';
import { diffChanges } from '../../../shared/utils/diff';
import { assertNoBranchMoveRunning } from '../branch-links/move-fence';
import { atmLeadersService } from '../leaders/leaders.service';
import { actorName, resolveAtmBranchId } from '../shared/atm-context';
import { openDayOf } from '../shared/open-operation';
import {
  refusePastWorkDayMove,
  refusePastWorkDayOpen,
  refusePastWorkDayReopen,
} from '../shared/past-work-day';
import { insertOpenLines, type OpenLine } from '../shared/open-batch';
import { parseDoneRangeCursor, type DoneRangeCursor } from '../shared/operation-log.repository';
import { cairoDateString } from '../shared/cairo-time';
import { atmMachineRepository } from '../machines/machine.repository';
import { type OpenBoard } from '../shared/operation-log.repository';
import { atmMaintenanceRepository } from './maintenance.repository';
import { type AtmMaintenanceDoc } from './maintenance.model';

/**
 * What every edit that writes a leader BY NAME writes with it: no employee id. The id is the close's
 * — the person it assigned — and the purge of that person rewrites the name beside it
 * (`employee-name-copies.ts`); a name typed or picked later is no longer theirs, and kept beside
 * their id it would be blanked in their purge, and the close that keeps the row's leader (since
 * 2026-11-25) would make that permanent.
 */
const LEADER_BY_NAME = { leaderEmployeeId: null } as const;

const entityRef = (id: string) => ({ moduleId: 'atm', entityType: 'maintenance', entityId: id });

const editSnapshot = (doc: AtmMaintenanceDoc) => ({
  serviceType: doc.serviceType,
  notes: doc.notes,
  openedAt: doc.openedAt.toISOString(),
  leaderName: doc.leaderName,
  closedAt: doc.closedAt === null ? null : doc.closedAt.toISOString(),
});

/**
 * Did `create` lose to `ux_maintenance_per_mail_ticket` — a live maintenance already carries this
 * ticket? `create` reports E11000 as a DUPLICATE `ConflictError` (base.repository.ts), and that
 * index is the maintenance log's only unique index besides `_id`, which a fresh ObjectId cannot
 * collide on — so a DUPLICATE here IS that index. Exported for its spec.
 */
export const isMailTicketTaken = (error: unknown): boolean =>
  error instanceof ConflictError && error.code === ErrorCodes.DUPLICATE;

/** What the mail-ticket accept path hands over — one accepted ticket, one maintenance row. */
export interface MaintenanceFromMail {
  branchId: Types.ObjectId;
  machineId: Types.ObjectId | null;
  machineCode: string;
  bankName: string;
  machineName: string;
  area: string;
  openedAt: Date;
  serviceType: string | null;
  mailTicketId: Types.ObjectId;
}

class AtmMaintenanceService {
  async listOpen(
    query: ListAtmOpenOperationsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AtmMaintenanceDoc>> {
    return atmMaintenanceRepository.listOpen({
      banks: query.banks,
      areas: query.areas,
      page: query.page,
      pageSize: query.pageSize,
      scope: scopeSelector(ctx, 'atmMaintenance.view'),
    });
  }

  /**
   * The open board whole, in one read — the rows `listOpen` pages through, under the same grant
   * and scope, without the pages (`listOpenBoard`).
   */
  async board(query: AtmOpenBoardQuery, ctx: AuthContext): Promise<OpenBoard<AtmMaintenanceDoc>> {
    return atmMaintenanceRepository.listOpenBoard({
      banks: query.banks,
      areas: query.areas,
      scope: scopeSelector(ctx, 'atmMaintenance.view'),
    });
  }

  async facets(
    ctx: AuthContext,
    banks: readonly string[],
  ): Promise<{ banks: string[]; areas: string[] }> {
    return atmMaintenanceRepository.facets(scopeSelector(ctx, 'atmMaintenance.view'), banks);
  }

  async listDone(
    query: ListAtmDoneOperationsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AtmMaintenanceDoc>> {
    const today = cairoDateString(new Date());
    const from = query.from ?? query.to ?? today;
    const to = query.to ?? query.from ?? today;
    return atmMaintenanceRepository.listDone({
      from,
      to,
      page: query.page,
      pageSize: query.pageSize,
      scope: scopeSelector(ctx, 'atmMaintenance.view'),
    });
  }

  /**
   * One chunk of a done range, read whole chunk after chunk (`listDoneChunk`) — the done page's read
   * since the hang of 2026-11-25. The same day defaults as `listDone`; a cursor that is not one
   * reads the range from its start.
   */
  async doneRange(
    query: AtmDoneRangeQuery,
    ctx: AuthContext,
  ): Promise<{ items: AtmMaintenanceDoc[]; next: DoneRangeCursor | null }> {
    const today = cairoDateString(new Date());
    const from = query.from ?? query.to ?? today;
    const to = query.to ?? query.from ?? today;
    return atmMaintenanceRepository.listDoneChunk({
      from,
      to,
      scope: scopeSelector(ctx, 'atmMaintenance.view'),
      cursor: parseDoneRangeCursor(query.cursor),
    });
  }

  /**
   * The close modal's employee list — legacy hardcoded `department: "الصراف الالى"`,
   * work_status 1, not deleted (contad_app.js:1110-1112). Kept for the route that always served
   * it; the list itself is `atm/leaders` (the departments ticked on /atm/settings, or the ATM
   * department found by name while none is).
   */
  async leaderOptions(): Promise<AtmLeaderOptionDto[]> {
    return atmLeadersService.options();
  }

  /**
   * The multi-row open (contad_app.js:1896-1957): per-line service type + reference number; the
   * form's datetime applies to every line (null → now); unknown codes reported per request.
   *
   * MORE THAN ONE OPEN MAINTENANCE PER MACHINE IS ALLOWED (the owner, 2026-11-02 — port doc
   * OD-1c: «في الصيانة عايزك تسمح إنه يضيف أكتر من صيانة عادي»). The one-open-per-day rule (OD-1,
   * OD-1a) is lifted for maintenance as it was for replenishments (OD-1b): every line of a known
   * code opens its own row — a code pasted twice opens twice, and a machine already in maintenance
   * opens again — exactly as the legacy did. `alreadyOpenCodes` stays in the answer, and is empty
   * unless a database still carries a retired unique index (`insertOpenLines`).
   *
   * Every known line is written in ONE insert, its audit rows in one queue add (`insertOpenLines`).
   *
   * NOTHING OPENS ON A WORK DAY THAT HAS PASSED (the owner, 2026-12-09 — «تظهر النهارده»): a
   * datetime on such a day would open the batch below the board's floor, born hidden. Refused
   * whole, before any machine is read or a row written (`ATM_PAST_WORK_DAY_MESSAGES.open`); a
   * datetime in the current work day (since 06:00 Cairo) or later opens as before.
   */
  async open(
    input: OpenAtmMaintenances,
    ctx: AuthContext,
  ): Promise<{ opened: AtmMaintenanceDoc[]; unknownCodes: string[]; alreadyOpenCodes: string[] }> {
    // An open operation is work the move's twin plan reads (`machineTwinOpen`).
    await assertNoBranchMoveRunning();
    const branchId = await resolveAtmBranchId(ctx, 'atmMaintenance.create');
    const now = new Date();
    const openedAt = input.openedAt ?? now;
    refusePastWorkDayOpen(openedAt, now);
    const openDay = openDayOf(openedAt);
    const codes = input.rows.map((row) => normalizeAtmMachineCode(row.machineCode));
    const machines = await atmMachineRepository.findActiveByCodes(branchId, codes);

    const lines: OpenLine<AtmMaintenanceDoc>[] = [];
    const unknownCodes: string[] = [];
    for (const [index, row] of input.rows.entries()) {
      const code = codes[index] as string;
      if (code === '') continue;
      const machine = machines.get(code);
      if (machine === undefined) {
        unknownCodes.push(code);
        continue;
      }
      lines.push({
        code,
        doc: {
          branchId: new Types.ObjectId(branchId),
          machineId: machine._id,
          machineCode: machine.machineCode,
          bankName: machine.bankName,
          machineName: machine.name,
          zone: machine.zone,
          area: machine.area,
          openedAt,
          openDay,
          closedAt: null,
          serviceType: row.serviceType,
          notes: null,
          referenceNumber: row.referenceNumber,
          source: 'manual',
          mailTicketId: null,
          leaderEmployeeId: null,
          leaderName: null,
          openedById: new Types.ObjectId(ctx.userId),
          openedByName: actorName(ctx),
          closedById: null,
          closedByName: null,
        },
      });
    }
    const { opened, alreadyOpenCodes } = await insertOpenLines(
      lines,
      (docs) => atmMaintenanceRepository.createManyUnordered(docs, { by: ctx.userId }),
      (doc, line) => ({
        entityRef: entityRef(String(doc._id)),
        action: 'create',
        changes: diffChanges({}, { machineCode: line.code, openedAt: openedAt.toISOString() }),
      }),
      now,
    );
    return { opened, unknownCodes, alreadyOpenCodes };
  }

  /**
   * Acceptance of a mail ticket — the legacy insertMany rows (contad_app.js:2806-2823): zone '',
   * reference '', open time = what the caller decided (decision D6 as amended 2026-12-09: the
   * ticket's received time when it is accepted on the same work day, the accept's instant when on a
   * later one — `mailAcceptOpenTime`), service = the issue text. Called BY the mail-ticket service
   * inside one accept; audited there as the accept.
   *
   * Opens even when the machine already has an open maintenance on the ticket's day — the row the
   * pending screen flags `duplication` (OD-1c, 2026-11-02; the legacy's own behaviour).
   *
   * Written inside the CALLER's transaction (`session`), beside the ticket's own flip to accepted,
   * so neither half ever lands alone: a reject or another accept of the same ticket landing in
   * between makes the flip stale, and this row rolls back with it. When a live maintenance already
   * carries the ticket, `ux_maintenance_per_mail_ticket` refuses the insert with a duplicate key
   * (`isMailTicketTaken`) — thrown, not swallowed: a write error ends the transaction, so the
   * caller handles it once it is out.
   */
  async openFromMail(
    row: MaintenanceFromMail,
    ctx: AuthContext,
    session: ClientSession,
  ): Promise<AtmMaintenanceDoc> {
    if (row.machineId === null) {
      throw new BusinessRuleError('الماكينة المرتبطة بالرسالة لم تعد موجودة.');
    }
    return atmMaintenanceRepository.create(
      {
        branchId: row.branchId,
        machineId: row.machineId,
        machineCode: row.machineCode,
        bankName: row.bankName,
        machineName: row.machineName,
        zone: '',
        area: row.area,
        openedAt: row.openedAt,
        openDay: openDayOf(row.openedAt),
        closedAt: null,
        serviceType: row.serviceType,
        notes: null,
        referenceNumber: null,
        source: 'mail',
        mailTicketId: row.mailTicketId,
        leaderEmployeeId: null,
        leaderName: null,
        openedById: new Types.ObjectId(ctx.userId),
        openedByName: actorName(ctx),
        closedById: null,
        closedByName: null,
      },
      { by: ctx.userId, session },
    );
  }

  /**
   * The undo of `openFromMail` — the mail log's «إسترجاع» of an accepted ticket («ويقدر يرجعه
   * مفتوح لو قبل أو رفض غلط», 2026-10-28): the maintenance the ticket opened is soft-deleted inside
   * the CALLER's transaction, beside the ticket's own return to pending, under the mail grant that
   * opened it. The caller has already refused a closed one. Returns the audit row it owes — the
   * `delete` row `remove` writes — for the caller to record once, after commit: `withTransaction`
   * may run the callback twice.
   */
  async removeFromMail(id: string, ctx: AuthContext, session: ClientSession): Promise<AuditEntry> {
    await atmMaintenanceRepository.softDeleteById(id, { by: ctx.userId, session });
    return { entityRef: entityRef(id), action: 'delete', changes: [] };
  }

  /**
   * Close, single or checked set (contad_app.js:1963-1983): close time now and the closer
   * recorded. Since 2026-11-25 a row that already names its crew leader keeps that name — the
   * leader the board shows is the one the close keeps — and the assigned employee is written only
   * on the rows that name none (`atmLeaderNamed`). The employee is then required, and must be a
   * real, employed person the directory answers for (gold's rule). Either refusal comes before any
   * write, so a refused close closes nothing.
   */
  async close(input: CloseAtmMaintenances, ctx: AuthContext): Promise<AtmMaintenanceDoc[]> {
    const scope = scopeSelector(ctx, 'atmMaintenance.complete');
    let assigned: { id: Types.ObjectId; name: string } | null = null;
    if (input.leaderEmployeeId !== undefined) {
      const employee = await getDirectoryEmployee(input.leaderEmployeeId);
      if (employee === null || employee.status === 'exited') {
        throw new BusinessRuleError('الموظف المحدد غير متاح للتعيين.');
      }
      assigned = { id: new Types.ObjectId(employee.employeeId), name: employee.fullNameAr };
    } else {
      const open = (await atmMaintenanceRepository.findByIds(input.ids, scope)).filter(
        (row) => row.closedAt === null,
      );
      if (open.some((row) => !atmLeaderNamed(row.leaderName))) {
        throw new BusinessRuleError('يلزم تعيين موظف للعمليات التي ليس لها قائد طاقم.');
      }
    }
    const closedAt = new Date();
    const closing = {
      closedAt,
      closedById: new Types.ObjectId(ctx.userId),
      closedByName: actorName(ctx),
    };
    const meta = { by: ctx.userId, scope, onlyOpen: true };
    // The rows that name their leader close under it. A row whose leader was cleared since the
    // check above is left open here rather than closed without one.
    let rows = await atmMaintenanceRepository.updateManyByIds(input.ids, closing, {
      ...meta,
      where: { leaderName: ATM_LEADER_NAMED },
    });
    // The rest take the assigned employee as their leader.
    if (assigned !== null) {
      rows = await atmMaintenanceRepository.updateManyByIds(
        input.ids,
        { ...closing, leaderEmployeeId: assigned.id, leaderName: assigned.name },
        { ...meta, where: { leaderName: { $not: ATM_LEADER_NAMED } } },
      );
    }
    // Only the rows THIS request closed (its instant) — one already closed kept its own; their
    // trail in one queue add, as the write was one.
    await auditService.recordMany(
      rows
        .filter((row) => row.closedAt?.getTime() === closedAt.getTime())
        .map((row) => ({ entityRef: entityRef(String(row._id)), action: 'complete', changes: [] })),
    );
    return rows;
  }

  /**
   * Reopen from the done page (contad_app.js:2195-2197): `closedAt` cleared, the rest kept.
   * Never refused for another open maintenance of the machine (OD-1c, 2026-11-02). The row's
   * `openDay` is written with it, as on every open.
   *
   * Refused for a row whose open time's work day has passed (the owner, 2026-12-09): the reopen
   * keeps the open time, so the row would be open below the board's floor — reopened onto no
   * screen (`ATM_PAST_WORK_DAY_MESSAGES.reopen`).
   */
  async reopen(id: string, version: number, ctx: AuthContext): Promise<AtmMaintenanceDoc> {
    // A reopened operation is open work again (`machineTwinOpen`): it waits for a running move.
    await assertNoBranchMoveRunning();
    const scope = scopeSelector(ctx, 'atmMaintenance.complete');
    const row = await atmMaintenanceRepository.getById(id, scope);
    refusePastWorkDayReopen(row.openedAt, new Date());
    const updated = await atmMaintenanceRepository.updateById(
      id,
      { closedAt: null, openDay: openDayOf(row.openedAt) },
      { by: ctx.userId, version, scope },
    );
    await auditService.record({ entityRef: entityRef(id), action: 'reopen', changes: [] });
    return updated;
  }

  /**
   * Single-row edit (contad_app.js:1989-2036): notes, service type and open time apply; a
   * CHANGED leader cascades over the row's area+shift — unconditionally here, unlike
   * replenishment's time-unchanged guard. The legacy's own asymmetry, preserved. With the dialog's
   * «الوردية» box unticked (`cascadeLeader: false`, 2026-10-27) the leader is written on this row
   * alone.
   *
   * Moving an open row's time onto a day its machine is already in maintenance on is allowed
   * (OD-1c, 2026-11-02). Moving it onto a work day that has passed is not (2026-12-09): the row
   * would leave the board while still open (`refusePastWorkDayMove`). Any other edit of the row
   * stands, its unchanged open time included.
   */
  async update(
    id: string,
    input: UpdateAtmMaintenance,
    ctx: AuthContext,
  ): Promise<AtmMaintenanceDoc> {
    const scope = scopeSelector(ctx, 'atmMaintenance.edit');
    const before = await atmMaintenanceRepository.getById(id, scope);
    refusePastWorkDayMove(before, input.openedAt, new Date());
    const set: Record<string, unknown> = {};
    if (input.serviceType !== undefined) set.serviceType = input.serviceType;
    if (input.notes !== undefined) set.notes = input.notes;
    if (input.openedAt !== undefined) {
      set.openedAt = input.openedAt;
      set.openDay = openDayOf(input.openedAt);
    }
    const changingLeader = input.leaderName !== undefined && input.leaderName !== before.leaderName;
    const cascading = changingLeader && input.cascadeLeader !== false;
    if (changingLeader && !cascading) {
      set.leaderName = input.leaderName ?? null;
      Object.assign(set, LEADER_BY_NAME);
    }

    const updated = await atmMaintenanceRepository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    if (cascading) {
      await atmMaintenanceRepository.cascadeLeader({
        branchId: before.branchId,
        area: before.area,
        openedAt: updated.openedAt,
        leaderName: input.leaderName ?? null,
        by: ctx.userId,
        alsoSet: LEADER_BY_NAME,
      });
    }
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(editSnapshot(before), editSnapshot(updated)),
    });
    return atmMaintenanceRepository.getById(id, scope);
  }

  /**
   * Checked-rows edit (contad_app.js:2038-2055): the leader on the checked rows, nothing else —
   * and, with the dialog's «الوردية» box ticked (`cascadeLeader: true`, 2026-10-27), over the
   * area and shift of every checked row too, as the single edit cascades.
   */
  async bulkUpdate(
    input: BulkUpdateAtmMaintenances,
    ctx: AuthContext,
  ): Promise<AtmMaintenanceDoc[]> {
    const scope = scopeSelector(ctx, 'atmMaintenance.edit');
    let rows = await atmMaintenanceRepository.updateManyByIds(
      input.ids,
      { leaderName: input.leaderName, ...LEADER_BY_NAME },
      { by: ctx.userId, scope },
    );
    // A leader goes over the shift; «no leader» stays on the checked rows — an empty field must
    // never clear the leader of every open maintenance in those areas and shifts.
    if (input.cascadeLeader === true && input.leaderName !== null) {
      await atmMaintenanceRepository.cascadeLeaderOverRows(
        rows,
        input.leaderName,
        ctx.userId,
        LEADER_BY_NAME,
      );
      // The cascade wrote these rows again: answer with them as stored now (their version moved).
      rows = await atmMaintenanceRepository.findByIds(input.ids, scope);
    }
    await auditService.recordMany(
      rows.map((row) => ({ entityRef: entityRef(String(row._id)), action: 'update', changes: [] })),
    );
    return rows;
  }

  /** Soft delete, single or checked (contad_app.js:2061-2074). */
  async remove(ids: readonly string[], ctx: AuthContext): Promise<number> {
    const scope = scopeSelector(ctx, 'atmMaintenance.delete');
    let removed = 0;
    for (const id of ids) {
      await atmMaintenanceRepository.softDeleteById(id, { by: ctx.userId, scope });
      await auditService.record({ entityRef: entityRef(id), action: 'delete', changes: [] });
      removed += 1;
    }
    return removed;
  }
}

export const atmMaintenanceService = new AtmMaintenanceService();
