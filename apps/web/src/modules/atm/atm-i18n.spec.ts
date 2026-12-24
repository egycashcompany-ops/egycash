// Every ATM translation key the shipped screens ask for exists in BOTH catalogs — the same
// catalog-half test operations and IT carry. A missing key does not throw (`translate` falls
// back to the key), so without this an Arabic operator would read `atm.mail.duplicate` on screen.
import { describe, expect, it } from 'vitest';
import {
  ATM_BRANCH_LINK_ISSUES,
  ATM_BRANCH_MOVE_BLOCKERS,
  ATM_BRANCH_MOVE_COLLECTIONS,
  ATM_BRANCH_MOVE_MERGES,
  ATM_MAIL_TICKET_STATUSES,
  ATM_PAST_WORK_DAY_MESSAGES,
  ErrorCodes,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { ATM_WORD_KEYS } from '../operations/components/crew-plan-scope';
import { ATM_SHORTCUTS } from './pages/AtmOverviewPage';

const LOCALES: Locale[] = ['en', 'ar'];

const KEYS = [
  'atm.overview.title',
  'atm.overview.subtitle',
  'atm.overview.noAccessTitle',
  'atm.overview.noAccessBody',
  'atm.common.bank',
  'atm.common.machineId',
  'atm.common.machineName',
  'atm.common.area',
  'atm.common.openTime',
  'atm.common.closeTime',
  'atm.common.takenTime',
  'atm.common.leader',
  'atm.common.addedBy',
  'atm.common.closedBy',
  'atm.common.status',
  'atm.common.close',
  'atm.common.edit',
  'atm.common.delete',
  'atm.common.add',
  'atm.common.save',
  'atm.common.cancel',
  'atm.common.closeSelected',
  'atm.common.editSelected',
  'atm.common.deleteSelected',
  'atm.common.saved',
  'atm.common.deleted',
  'atm.common.actionFailed',
  'atm.common.deleteTitle',
  'atm.common.deleteBody',
  'atm.common.unknownCodes',
  'atm.common.emptyColumnFiltered',
  'atm.common.filterColumn',
  'atm.common.shift',
  'atm.common.leaderShiftHint',
  'atm.common.leaderShiftManyHint',
  'atm.common.leaderRowOnlyHint',
  'atm.common.leaderSelectedOnlyHint',
  'atm.common.openStopped',
  'atm.common.openStoppedHint',
  'atm.common.openUncertain',
  'atm.common.openUncertainRisk',
  'atm.common.openUncertainHint',
  'atm.common.openUncertainDismiss',
  'atm.common.openUncertainRestore',
  'atm.common.branchChanged',
  'atm.common.pasteLeft',
  'atm.common.pasteLeftOnly',
  'atm.common.pasteStoppedBack',
  'atm.common.pressAgain',
  'atm.common.pasteMaybeDone',
  'atm.dataEdit.addResendSafe',
  'atm.dataEdit.deleteResendSafe',
  'atm.plan.add.resendSafe',
  'atm.board.day.label',
  'atm.board.day.today',
  'atm.board.day.tomorrow',
  'atm.board.day.upcoming',
  'atm.workDay.pastOpen',
  'atm.workDay.pastMove',
  'atm.workDay.pastReopen',
  'atm.export.department',
  'atm.export.serial',
  'atm.export.empty',
  'atm.export.repTitleDay',
  'atm.export.repTitleRange',
  'atm.export.maintTitleDay',
  'atm.export.maintTitleRange',
  'atm.export.banksAre',
  'atm.export.areasAre',
  'atm.export.columnIs',
  'atm.export.repFile',
  'atm.export.maintFile',
  'atm.replenishments.title',
  'atm.replenishments.scheduleTime',
  'atm.replenishments.empty.today',
  'atm.replenishments.empty.tomorrow',
  'atm.replenishments.empty.upcoming',
  'atm.replenishments.closed',
  'atm.replenishments.closeTitle',
  'atm.replenishments.closeBody',
  'atm.replenishments.machineCodes',
  'atm.replenishments.machineCodesHint',
  'atm.replenishments.scheduleTimes',
  'atm.replenishments.scheduleTimesHint',
  'atm.replenishments.forceDate',
  'atm.replenishments.openAction',
  'atm.replenishments.openedCount',
  'atm.replenishments.editTitle',
  'atm.replenishments.editManyTitle',
  'atm.done.from',
  'atm.done.to',
  'atm.done.repTitle',
  'atm.done.maintTitle',
  'atm.done.empty',
  'atm.done.rangeTooLarge',
  'atm.done.reopen',
  'atm.done.reopened',
  'atm.done.reopenTitle',
  'atm.done.reopenBody',
  'atm.maintenance.title',
  'atm.maintenance.serviceType',
  'atm.maintenance.serviceTypes',
  'atm.maintenance.serviceTypesHint',
  'atm.maintenance.referenceNumber',
  'atm.maintenance.referenceNumbers',
  'atm.maintenance.referenceNumbersHint',
  'atm.maintenance.notes',
  'atm.maintenance.openAction',
  'atm.maintenance.openedCount',
  'atm.maintenance.empty.today',
  'atm.maintenance.empty.tomorrow',
  'atm.maintenance.empty.upcoming',
  'atm.maintenance.closed',
  'atm.maintenance.closeTitle',
  'atm.maintenance.closeBody',
  'atm.maintenance.closeLeader',
  'atm.maintenance.closeNoLeader',
  'atm.maintenance.assignEmployee',
  'atm.maintenance.assignEmployeeHint',
  'atm.maintenance.pickEmployee',
  'atm.maintenance.noEmployeesHint',
  'atm.maintenance.fromMail',
  'atm.maintenance.editTitle',
  'atm.maintenance.editManyTitle',
  'atm.mail.title',
  'atm.mail.subtitle',
  'atm.mail.issue',
  'atm.mail.receivedAt',
  'atm.mail.sender',
  'atm.mail.duplicate',
  'atm.mail.empty',
  'atm.mail.accept',
  'atm.mail.reject',
  'atm.mail.acceptTitle',
  'atm.mail.acceptBody',
  'atm.mail.acceptBodyFlagged',
  'atm.mail.rejectTitle',
  'atm.mail.rejectBody',
  'atm.mail.acceptedCount',
  'atm.mail.rejectedCount',
  'atm.mail.logTitle',
  'atm.mail.logSubtitle',
  'atm.mail.logEmpty',
  'atm.mail.actionBy',
  'atm.mail.actionAt',
  // The mail pages' row buttons, filter row and the log's restore (2026-10-28).
  'atm.mail.acceptSelected',
  'atm.mail.rejectSelected',
  'atm.mail.search',
  'atm.mail.emptyFiltered',
  'atm.mail.allStatuses',
  'atm.mail.restore',
  'atm.mail.restoreTitle',
  'atm.mail.restoreBodyAccepted',
  'atm.mail.restoreBodyRejected',
  'atm.mail.restoredCount',
  'atm.mail.restoreRefusedClosed',
  'atm.mail.restoreRefusedLegacy',
  'atm.machines.title',
  'atm.machines.subtitle',
  'atm.machines.export',
  'atm.machines.empty',
  'atm.machines.emptyFiltered',
  'atm.machines.figures.label',
  'atm.machines.figures.machines',
  'atm.machines.figures.banks',
  'atm.machines.figures.areas',
  'atm.machines.codesLimit',
  'atm.dataEdit.title',
  'atm.dataEdit.subtitle',
  'atm.dataEdit.addMachines',
  'atm.dataEdit.machineNames',
  'atm.dataEdit.pickBank',
  'atm.dataEdit.pickArea',
  'atm.dataEdit.deleteMachines',
  'atm.dataEdit.deleteHint',
  'atm.dataEdit.labelName',
  'atm.dataEdit.labelAdded',
  'atm.dataEdit.labelExists',
  'atm.dataEdit.machinesAdded',
  'atm.dataEdit.machinesSkipped',
  'atm.dataEdit.machinesDeleted',
  'atm.dataEdit.tab.machines',
  'atm.dataEdit.tab.bank',
  'atm.dataEdit.tab.area',
  'atm.dataEdit.status',
  'atm.dataEdit.active',
  'atm.dataEdit.archived',
  'atm.dataEdit.allStatuses',
  'atm.dataEdit.actions',
  'atm.dataEdit.searchMachines',
  'atm.dataEdit.machineName',
  'atm.dataEdit.addMachine',
  'atm.dataEdit.editMachine',
  'atm.dataEdit.deleteMachine',
  'atm.dataEdit.deleteMachineBody',
  'atm.dataEdit.machineAdded',
  'atm.dataEdit.machineSaved',
  'atm.dataEdit.codeTaken',
  'atm.dataEdit.codeIsIdentity',
  'atm.dataEdit.isActive',
  'atm.dataEdit.isActiveHint',
  'atm.dataEdit.labelActiveHint',
  'atm.dataEdit.addBank',
  'atm.dataEdit.editBank',
  'atm.dataEdit.addArea',
  'atm.dataEdit.editArea',
  'atm.dataEdit.labelSaved',
  'atm.dataEdit.bulkTitle',
  'atm.dataEdit.lineAlignHint',
  // The four tabs, the spellings and their unmapped callout, bilingual areas, and what an add
  // recorded in the register (DEC-35 … DEC-38).
  'atm.dataEdit.tab.bankLabel',
  'atm.dataEdit.addSpelling',
  'atm.dataEdit.editSpelling',
  'atm.dataEdit.notLinked',
  'atm.dataEdit.spellingBankHint',
  'atm.dataEdit.spellingIsBankLabel',
  'atm.dataEdit.unmappedTitle',
  'atm.dataEdit.unmappedBody',
  'atm.dataEdit.labelsUnscoped',
  'atm.dataEdit.linkToBank',
  'atm.dataEdit.storedName',
  'atm.dataEdit.nameAr',
  'atm.dataEdit.nameEn',
  'atm.dataEdit.displayNameHint',
  'atm.dataEdit.storedAs',
  'atm.dataEdit.renameKeepsMachines',
  'atm.dataEdit.areaExists',
  'atm.dataEdit.origin.title',
  'atm.dataEdit.origin.backfill',
  'atm.dataEdit.origin.auto',
  'atm.dataEdit.notRegisterMapped',
  // The add dialogs name the branch an add is filed in, or ask for one (2026-10-28).
  'atm.dataEdit.addInBranch',
  'atm.dataEdit.chooseBranch',
  'atm.dataEdit.machineReactivated',
  'atm.dataEdit.register.recorded',
  'atm.dataEdit.register.linked',
  'atm.dataEdit.register.branchUnmapped',
  'atm.dataEdit.register.placeholderCode',
  'atm.dataEdit.register.noBank',
  'atm.dataEdit.error.activeElsewhere',
  'atm.dataEdit.error.openElsewhere',
  'atm.dataEdit.error.bankInactive',
  'atm.dataEdit.machinesRecorded',
  'atm.dataEdit.machinesLinked',
  'atm.dataEdit.machinesReactivated',
  'atm.dataEdit.machinesRefused.activeElsewhere',
  'atm.dataEdit.machinesRefused.openElsewhere',
  'atm.dataEdit.notRecorded.branchUnmapped',
  'atm.dataEdit.notRecorded.placeholderCode',
  'atm.dataEdit.notRecorded.noBank',
  // The bank catalog's dialog (DEC-35), on data-edit and in the register.
  'atm.bankCatalog.add',
  'atm.bankCatalog.edit',
  'atm.bankCatalog.code',
  'atm.bankCatalog.codeHint',
  'atm.bankCatalog.codeInvalid',
  'atm.bankCatalog.codeFixed',
  'atm.bankCatalog.nameAr',
  'atm.bankCatalog.nameEn',
  'atm.bankCatalog.opsLabel',
  'atm.bankCatalog.opsLabelHint',
  'atm.bankCatalog.opsLabelChanged',
  'atm.bankCatalog.color',
  'atm.bankCatalog.colorHint',
  'atm.bankCatalog.isActive',
  'atm.bankCatalog.activeHint',
  'atm.bankCatalog.settlementsWarning',
  'atm.bankCatalog.added',
  'atm.bankCatalog.saved',
  // The catalog as the register shows it: «البنوك», and an archived bank in a picker.
  'atm.bankCatalog.title',
  'atm.bankCatalog.intro',
  'atm.bankCatalog.archivedOption',
  'atm.reports.title',
  'atm.reports.subtitle',
  'atm.reports.replenishments',
  'atm.reports.maintenance',
  'atm.reports.open',
  'atm.reports.total',
  'atm.reports.totalsLine',
  'atm.reports.empty',
  'atm.reports.emptyPeriod',
  // /atm/settings (2026-10-28): the maintenance mailbox and the branches that work as one.
  'atm.settings.title',
  'atm.settings.pickBranch',
  'atm.settings.unknownBranch',
  'atm.settings.mailbox.title',
  'atm.settings.mailbox.notSaved',
  'atm.settings.mailbox.tenantId',
  'atm.settings.mailbox.tenantIdInvalid',
  'atm.settings.mailbox.clientId',
  'atm.settings.mailbox.clientIdInvalid',
  'atm.settings.mailbox.clientSecret',
  'atm.settings.mailbox.secretStored',
  'atm.settings.mailbox.userEmail',
  'atm.settings.mailbox.userEmailInvalid',
  'atm.settings.mailbox.enabled',
  'atm.settings.mailbox.enabledHint',
  'atm.settings.mailbox.branches',
  'atm.settings.mailbox.branchesHint',
  'atm.settings.mailbox.branch',
  'atm.settings.mailbox.category',
  'atm.settings.mailbox.noBranches',
  'atm.settings.mailbox.addBranch',
  'atm.settings.mailbox.removeBranch',
  'atm.settings.mailbox.worksAs',
  'atm.settings.mailbox.worksAsListed',
  'atm.settings.mailbox.test',
  'atm.settings.mailbox.pollNow',
  'atm.settings.mailbox.probeHint',
  'atm.settings.mailbox.readingOffHint',
  'atm.settings.mailbox.testOk',
  'atm.settings.mailbox.testFailed',
  'atm.settings.mailbox.pollDone',
  'atm.settings.mailbox.pollFailed',
  'atm.settings.mailbox.lastPoll',
  'atm.settings.mailbox.lastPollAt',
  'atm.settings.mailbox.neverPolled',
  'atm.settings.mailbox.counts.read',
  'atm.settings.mailbox.counts.created',
  'atm.settings.mailbox.counts.duplicates',
  'atm.settings.mailbox.counts.unmatched',
  'atm.settings.mailbox.counts.failed',
  'atm.settings.mailbox.unmatchedReasons',
  'atm.settings.links.title',
  'atm.settings.links.hint',
  'atm.settings.links.row',
  'atm.settings.links.none',
  'atm.settings.links.branch',
  'atm.settings.links.actsAs',
  'atm.settings.links.add',
  'atm.settings.links.remove',
  'atm.settings.links.added',
  'atm.settings.links.removed',
  // «نقل البيانات» on the links card (2026-10-28) — its page-level texts; the collections, merges
  // and refusals are checked below from the contract's own vocabularies.
  'atm.settings.move.action',
  'atm.settings.move.title',
  'atm.settings.move.intro',
  'atm.settings.move.counts',
  'atm.settings.move.total',
  'atm.settings.move.merges',
  'atm.settings.move.blockers',
  'atm.settings.move.blockersHint',
  'atm.settings.move.more',
  'atm.settings.move.confirm',
  'atm.settings.move.done',
  'atm.settings.move.remaining',
  'atm.settings.move.nothing',
  'atm.settings.move.banner',
  'atm.settings.move.blocked',
  'atm.settings.move.stopped',
  'systemAdmin.users.audit.atmBranchMove',
];

/** «لوحة تشغيلة الصراف الآلي» — App. A.2's board keys and App. A.3 (S6). */
const CREW_BOARD_KEYS = [
  'atm.nav.crewBoard',
  'atm.cards.crewBoard',
  'atm.crew.title',
  'atm.crew.branch',
  'atm.crew.branchSelect',
  'atm.crew.branchNone',
  ...[
    'vehicle',
    'leader',
    'specialist1',
    'specialist2',
    'sector',
    'direction',
    'time',
    'type',
    'actions',
    'shift',
  ].map((column) => `atm.crew.columns.${column}`),
  'atm.crew.shift.morning',
  'atm.crew.shift.evening',
  'atm.crew.shift.both',
  'atm.crew.shift.window.morning',
  'atm.crew.shift.window.evening',
  'atm.crew.shift.change',
  'atm.crew.shift.eveningExists',
  'atm.crew.shift.personClash',
  'atm.crew.row.addEvening',
  'atm.crew.row.addMorning',
  'atm.crew.row.removeEvening',
  'atm.crew.row.removeBoth',
  'atm.crew.sector.choose',
  'atm.crew.sector.none',
  'atm.crew.sector.archived',
  'atm.crew.sector.empty',
  'atm.crew.vehicles.title',
  'atm.crew.vehicles.subtitle',
  'atm.crew.vehicles.none',
  'atm.crew.vehicles.search',
  'atm.crew.vehicles.notAtm',
  'atm.crew.noVans',
  'atm.crew.people.notCrew',
  'atm.crew.roster.none',
  'atm.crew.roster.link',
  'atm.crew.roster.emptyBranch',
  // §21: titles ticked, nobody of the branch holding one.
  'atm.crew.roster.emptyTitles',
  'atm.crew.pools.emptyLeaders',
  'atm.crew.pools.emptySpecialists',
  // §20: the pools when nobody of the branch has a role set, and the way to set them.
  'atm.crew.pools.noRoles',
  'atm.crew.pools.rolesLink',
  'atm.crew.viewOnly',
  'atm.crew.placedTwice',
  'atm.crew.short.leader',
  'atm.crew.undo.kind.addEvening',
  'atm.crew.undo.kind.addMorning',
  'atm.crew.undo.kind.removeEvening',
  'atm.crew.undo.kind.shift',
  'atm.crew.undo.kind.sector',
  'atm.crew.saved',
  'atm.crew.fileStem',
];

/** «القادة والأخصائيون» — App. A.2's roles keys and App. A.4's `atm.crewRoles.*` (S7). */
const CREW_ROLES_KEYS = [
  'atm.nav.crewRoles',
  'atm.cards.crewRoles',
  'atm.crewRoles.title',
  ...['serial', 'code', 'name', 'jobTitle', 'role'].map(
    (column) => `atm.crewRoles.columns.${column}`,
  ),
  'atm.crewRoles.role.leader',
  'atm.crewRoles.role.specialist',
  // §21: «احتياطي».
  'atm.crewRoles.role.reserve',
  // §26: «ليس ضمن التشغيلة».
  'atm.crewRoles.role.notInCrew',
  'atm.crewRoles.saved.notInCrew',
  'atm.crewRoles.unset',
  'atm.crewRoles.search',
  'atm.crewRoles.counts',
  'atm.crewRoles.rule',
  'atm.crewRoles.saved.leader',
  'atm.crewRoles.saved.specialist',
  'atm.crewRoles.saved.reserve',
  'atm.crewRoles.failed',
  'atm.crewRoles.empty',
  'atm.crewRoles.noMatch',
  // §20: whoever is not set yet is not on the board.
  'atm.crewRoles.unsetNotice',
  // §21: which source lists the people.
  'atm.crewRoles.source.jobTitles',
  'atm.crewRoles.source.departments',
];

describe('atm i18n catalog', () => {
  it.each(LOCALES)('every ATM key resolves in %s', (locale) => {
    const missing = KEYS.filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });

  // «أيام سابقة لم تُغلق» is gone from both boards (the owner, 2026-12-09): its button and its two
  // empty messages left the catalog with it, in both languages.
  it.each(LOCALES)('the removed «earlier» view leaves no words behind in %s', (locale) => {
    for (const key of [
      'atm.board.day.earlier',
      'atm.replenishments.empty.earlier',
      'atm.maintenance.empty.earlier',
    ]) {
      expect(translate(locale, key)).toBe(key);
    }
  });

  // «تظهر النهارده»: a screen that refuses a past work day before sending says it in the server's
  // own words, so the reader meets one sentence whichever side refused.
  it('words the past work day refusals in Arabic exactly as the server does', () => {
    expect(translate('ar', 'atm.workDay.pastOpen')).toBe(ATM_PAST_WORK_DAY_MESSAGES.open);
    expect(translate('ar', 'atm.workDay.pastMove')).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);
    expect(translate('ar', 'atm.workDay.pastReopen')).toBe(ATM_PAST_WORK_DAY_MESSAGES.reopen);
    for (const key of ['pastOpen', 'pastMove', 'pastReopen']) {
      expect(translate('en', `atm.workDay.${key}`)).not.toMatch(/[\u0600-\u06FF]/u);
    }
  });

  it.each(LOCALES)('every mail status label resolves in %s', (locale) => {
    const missing = ATM_MAIL_TICKET_STATUSES.map((status) => `atm.mail.status.${status}`).filter(
      (key) => translate(locale, key) === key,
    );
    expect(missing).toEqual([]);
  });

  // The catalog's own refusals are worded by name (`bankErrorText`), so a code added to the
  // contracts without its text would reach the reader as `atm.bankCatalog.error.…`.
  it.each(LOCALES)('every bank catalog refusal resolves in %s', (locale) => {
    const codes = Object.values(ErrorCodes).filter((code) => code.startsWith('ATM_BANK_'));
    expect(codes.length).toBe(3);
    const missing = codes
      .map((code) => `atm.bankCatalog.error.${code}`)
      .filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });

  // The links card words a refused pair by the contract's own issue (`atmBranchLinkIssues`), so an
  // issue added there without its text would reach the reader as `atm.settings.links.issue.…`.
  it.each(LOCALES)('every branch-link refusal resolves in %s', (locale) => {
    const missing = ATM_BRANCH_LINK_ISSUES.map(
      (issue) => `atm.settings.links.issue.${issue}`,
    ).filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });

  // The move dialog words each count, merge and refusal by the contract's own key, so a collection,
  // merge or blocker added there without its text would reach the reader as `atm.settings.move.…`.
  it.each(LOCALES)(
    'every collection, merge and refusal of a branch move resolves in %s',
    (locale) => {
      const keys = [
        ...ATM_BRANCH_MOVE_COLLECTIONS.map((key) => `atm.settings.move.collection.${key}`),
        ...ATM_BRANCH_MOVE_MERGES.map((key) => `atm.settings.move.merge.${key}`),
        ...ATM_BRANCH_MOVE_BLOCKERS.map((kind) => `atm.settings.move.blocker.${kind}`),
      ];
      expect(keys).toHaveLength(17 + 9 + 9);
      expect(keys.filter((key) => translate(locale, key) === key)).toEqual([]);
    },
  );

  // The texts a blocker fills in, by name — a placeholder the dialog does not send would show raw.
  it.each(LOCALES)('a refusal names what stops the move, in %s', (locale) => {
    const filled = (kind: string, params: Record<string, string | number>): string =>
      translate(locale, `atm.settings.move.blocker.${kind}`, params);
    expect(filled('machineActiveInBoth', { codes: '99990001' })).toContain('99990001');
    expect(filled('machineTwinOpen', { codes: '99990002' })).toContain('99990002');
    expect(filled('planSerialCollision', { banks: 'BRK' })).toContain('BRK');
    expect(filled('planSameDay', { items: 'BRK 2026-10-28' })).toContain('BRK 2026-10-28');
    expect(
      filled('zoneCaps', { target: 'T', zones: 201, maxZones: 200, points: 19, maxPoints: 20 }),
    ).not.toMatch(/\{\{/);
    expect(filled('layoutImportRunning', { source: 'S', banks: 'BRK' })).not.toMatch(/\{\{/);
    expect(filled('moveRunning', {})).not.toMatch(/\{\{/);
  });

  // The crew board's words on the shared crew pieces (docs/12-planning/atm-crew-board.md §10.4 P4):
  // a key `ATM_WORDS` points to that the catalog lacks would reach the reader as `atm.crew.…`.
  it.each(LOCALES)('every ATM_WORD_KEYS target resolves in %s', (locale) => {
    expect(ATM_WORD_KEYS).toHaveLength(4);
    const missing = ATM_WORD_KEYS.filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });

  // «لوحة تشغيلة الصراف الآلي» (docs/12-planning/atm-crew-board.md §12.7, S6): every key of App. A.3
  // and A.2's board keys — the page words them by name, so a missing one reads as `atm.crew.…`.
  it.each(LOCALES)('every ATM crew board key resolves in %s', (locale) => {
    expect(CREW_BOARD_KEYS.filter((key) => translate(locale, key) === key)).toEqual([]);
  });

  // Each `ATM_CREW_*` refusal is said in the board's words (`atmPlanRefusal`, the save's toast).
  it.each(LOCALES)('every ATM_CREW_* error code has its words in %s', (locale) => {
    const codes = Object.values(ErrorCodes).filter((code) => code.startsWith('ATM_CREW_'));
    expect(codes).toHaveLength(10);
    const missing = codes
      .map((code) => `atm.crew.error.${code}`)
      .filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });

  // Every detail code of §8.1 and §8.7 steps 3–7, and OUT_OF_REACH, has its `atm.crew.refusal.*`
  // (MIN_DATE is worded by `atm.crew.error.ATM_CREW_DAY_IN_PAST`).
  it.each(LOCALES)('every refusal detail code has its words in %s', (locale) => {
    const keys = [
      ...['NOT_ACTIVE', 'NOT_ATM', 'OTHER_BRANCH', 'IN_WORKSHOP'].map(
        (code) => `atm.crew.refusal.vehicle.${code}`,
      ),
      ...['NOT_CREW', 'EXITED', 'ABSENT', 'ON_LEAVE', 'NO_ROLE', 'WRONG_SLOT'].map(
        (code) => `atm.crew.refusal.person.${code}`,
      ),
      ...[
        'DUPLICATE_ROW_ID',
        'SAME_PERSON_IN_ROW',
        'VAN_SHIFT_TAKEN',
        'PERSON_SHIFT_TAKEN',
        'UNKNOWN_ROW',
        'TOO_SMALL',
        'TOO_BIG',
      ].map((code) => `atm.crew.refusal.plan.${code}`),
      ...['NOT_A_LINE', 'NOT_ACTIVE'].map((code) => `atm.crew.refusal.direction.${code}`),
      'atm.crew.refusal.OUT_OF_REACH',
      'atm.crew.error.ATM_CREW_DAY_IN_PAST',
    ];
    expect(keys.filter((key) => translate(locale, key) === key)).toEqual([]);
  });

  // The words the board fills in by name — a placeholder the page does not send would show raw.
  it.each(LOCALES)('the crew board’s words name what they say, in %s', (locale) => {
    const filled = (key: string, params: Record<string, string>): string =>
      translate(locale, key, params);
    for (const added of ['Evening', 'Morning']) {
      expect(filled(`atm.crew.row.add${added}`, { van: 'ATM-T01' })).toContain('ATM-T01');
      expect(filled(`atm.crew.undo.kind.add${added}`, { row: 'ATM-T01' })).toContain('ATM-T01');
    }
    expect(filled('atm.crew.placedTwice', { morning: 'ATM-T01', evening: 'ATM-T02' })).toMatch(
      /ATM-T01.*ATM-T02/u,
    );
    expect(filled('atm.crew.shift.personClash', { name: 'N' })).toContain('N');
    expect(filled('atm.crew.sector.archived', { name: 'S' })).toContain('S');
    expect(filled('atm.crew.refusal.vehicle.IN_WORKSHOP', { code: 'ATM-T05' })).toContain(
      'ATM-T05',
    );
    expect(filled('atm.crew.saved', { count: '3' })).toContain('3');
  });

  // «القادة والأخصائيون» (docs/12-planning/atm-crew-board.md §12.7, S7): A.2's roles keys and A.4's
  // `atm.crewRoles.*` — the screen words them by name, so a missing one reads as `atm.crewRoles.…`.
  it.each(LOCALES)('every roles screen key resolves in %s', (locale) => {
    expect(CREW_ROLES_KEYS.filter((key) => translate(locale, key) === key)).toEqual([]);
  });

  // The words the roles screen fills in by name — a placeholder it does not send would show raw.
  it.each(LOCALES)('the roles screen’s words name what they say, in %s', (locale) => {
    const filled = (key: string, params: Record<string, string>): string =>
      translate(locale, key, params);
    expect(
      filled('atm.crewRoles.counts', {
        leaders: '4',
        specialists: '7',
        reserves: '3',
        out: '5',
        unset: '2',
      }),
    ).toMatch(/4.*7.*3.*5.*2/u);
    expect(filled('atm.crewRoles.saved.notInCrew', { name: 'N' })).toContain('N');
    expect(filled('atm.crewRoles.saved.reserve', { name: 'N' })).toContain('N');
    expect(filled('atm.crewRoles.saved.leader', { name: 'N' })).toContain('N');
    expect(filled('atm.crewRoles.saved.specialist', { name: 'N' })).toContain('N');
    expect(filled('atm.crewRoles.failed', { name: 'N' })).toContain('N');
    expect(filled('atm.crewRoles.noMatch', { term: 'T' })).toContain('T');
  });

  // App. A.4's two changed values (R-5, §8.4): the card's ticks now choose the crew board's people
  // too, so its hint names both screens, and the system settings' description names the board.
  it.each(LOCALES)('the leader list’s words name the crew screens, in %s', (locale) => {
    const hint = translate(locale, 'atm.settings.leaders.hint');
    expect(hint).toContain(translate(locale, 'atm.nav.crewBoard'));
    expect(hint.toLowerCase()).toContain(translate(locale, 'atm.nav.crewRoles').toLowerCase());
    expect(
      translate(locale, 'systemAdmin.settings.descriptions.atm.maintenanceLeaderDepartmentIds'),
    ).toContain(translate(locale, 'atm.nav.crewBoard'));
  });

  // §20 (docs/12-planning/atm-crew-board.md) — the owner, 2026-12-06: «الصراف الالى مش هيختار ادارات
  // هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى». The card's people are listed on «القادة
  // والأخصائيون»; the ATM crew board offers only those set there; the maintenance leader list is as
  // before.
  it.each([
    [
      'ar',
      'يظهر موظفو الإدارات المحددة هنا في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، ويُدرَجون في «القادة والأخصائيون»، كلٌّ في فرعه، ما لم تُحدَّد وظائف في «طاقم الصراف الآلي — الوظائف»، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره.',
    ],
    [
      'en',
      'The employees of the departments ticked here are offered as the leader when maintenance is closed and when a replenishment or a maintenance is edited, and are listed on Leaders and specialists, each in their branch, unless job titles are chosen in "ATM crew — job titles"; the ATM crew board offers only those whose role is set there.',
    ],
  ] as const)(
    'the leader list’s hint: listed on «القادة والأخصائيون» unless titles are chosen (§20, §21), in %s',
    (locale, words) => {
      expect(translate(locale, 'atm.settings.leaders.hint')).toBe(words);
    },
  );

  // The System settings description of the same setting says the same.
  it.each([
    [
      'ar',
      'يظهر موظفو هذه الإدارات في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، ويُدرَجون في «القادة والأخصائيون» ما لم تُحدَّد وظائف طاقم الصراف الآلي، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. إذا لم تُحدَّد أي إدارة، تُستخدم إدارة الصراف الآلي باسمها.',
    ],
    [
      'en',
      'Employees of these departments are offered as the leader when maintenance is closed and when a replenishment or maintenance is edited, and are listed on Leaders and specialists unless ATM crew job titles are chosen; the ATM crew board offers only those whose role is set there. When none is chosen, the department named ATM is used.',
    ],
  ] as const)(
    'the System settings description of the leader list (§20, §21), in %s',
    (locale, words) => {
      expect(
        translate(locale, 'systemAdmin.settings.descriptions.atm.maintenanceLeaderDepartmentIds'),
      ).toBe(words);
    },
  );

  // §20 — the board's pools and its refusal, and the roles screen's line, in both languages.
  it.each([
    [
      'ar',
      'لم يُحدَّد بعد قائد ولا أخصائي ولا احتياطي من طاقم هذا الفرع، ولا تعرض اللوحة إلا مَن حُدِّد دوره في «القادة والأخصائيون».',
      'تحديد القادة والأخصائيين',
      'لا يوجد أخصائيون — يُحدَّدون في «القادة والأخصائيون»',
      'N لم يُحدَّد دوره بعد في «القادة والأخصائيون»، فلا يُعيَّن على اللوحة حتى يُحدَّد',
      'مَن لم يُحدَّد دوره بعد لا يظهر على لوحة تشغيلة الصراف الآلي حتى يُحدَّد قائدًا أو أخصائيًا أو احتياطيًا.',
    ],
    [
      'en',
      "Nobody of this branch's crew is set as a leader, a specialist or a reserve yet; the board offers only those whose role is set on Leaders and specialists.",
      'Set the leaders and specialists',
      'No specialists — they are set on Leaders and specialists',
      'N has no role set on Leaders and specialists yet, so they cannot be placed until it is set',
      'Anyone not set yet is not offered on the ATM crew board until set as a leader, a specialist or a reserve.',
    ],
  ] as const)(
    'the words of the roles set by hand (§20; the reserve since §21), in %s',
    (locale, noRoles, link, emptySpecialists, noRole, unset) => {
      expect(translate(locale, 'atm.crew.pools.noRoles')).toBe(noRoles);
      expect(translate(locale, 'atm.crew.pools.rolesLink')).toBe(link);
      expect(translate(locale, 'atm.crew.pools.emptySpecialists')).toBe(emptySpecialists);
      expect(translate(locale, 'atm.crew.refusal.person.NO_ROLE', { name: 'N' })).toBe(noRole);
      expect(translate(locale, 'atm.crewRoles.unsetNotice')).toBe(unset);
      // The pre-§18 words of the badge and the counts.
      expect(translate(locale, 'atm.crewRoles.unset')).toBe(
        locale === 'ar' ? 'لم يُحدَّد بعد' : 'Not set yet',
      );
    },
  );

  // §21 (RT-1–RT-5): the /atm/settings card «طاقم الصراف الآلي — الوظائف», its System settings row,
  // and the roles screen's source line — word for word (§21.7), in both languages.
  it.each([
    [
      'ar',
      {
        'atm.settings.crewTitles.title': 'طاقم الصراف الآلي — الوظائف',
        'atm.settings.crewTitles.hint':
          'يُدرَج في «القادة والأخصائيون» كلُّ موظف يشغل إحدى الوظائف المحددة هنا، كلٌّ في فرعه وأيًّا كانت إدارته، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. وإن لم تُحدَّد أي وظيفة، يُدرَج موظفو «موظفو الصراف الآلي — قائمة القائد».',
        'atm.settings.crewTitles.label': 'الوظائف',
        'atm.settings.crewTitles.empty':
          'لم تُحدَّد أي وظيفة، لذلك يُدرَج موظفو «موظفو الصراف الآلي — قائمة القائد».',
        'atm.settings.crewTitles.inactive': 'موقوفة',
        'atm.settings.crewTitles.missing': 'غير موجودة',
        'atm.settings.crewTitles.unknown': 'وظيفة غير معروفة',
        'atm.settings.crewTitles.reset': 'استخدام موظفي قائمة القائد',
        'atm.settings.crewTitles.saved': 'تم حفظ وظائف طاقم الصراف الآلي',
        'systemAdmin.settings.keys.atm.crewJobTitleIds': 'وظائف طاقم الصراف الآلي',
        'systemAdmin.settings.descriptions.atm.crewJobTitleIds':
          'يُدرَج في «القادة والأخصائيون» موظفو الفروع الذين يشغلون هذه الوظائف أيًّا كانت إداراتهم، كلٌّ في فرعه، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. وإن لم تُحدَّد أي وظيفة، يُدرَج موظفو إدارات قائمة القائد.',
        'systemAdmin.settings.sections.atm.crew': 'طاقم التشغيلة',
        'atm.crewRoles.source.jobTitles':
          'يُدرَج هنا موظفو الفرع الذين يشغلون الوظائف المحددة في «طاقم الصراف الآلي — الوظائف».',
        'atm.crewRoles.source.departments':
          'يُدرَج هنا موظفو الفرع في إدارات «موظفو الصراف الآلي — قائمة القائد».',
        'atm.crew.roster.emptyTitles':
          'لا يوجد في هذا الفرع موظفون يشغلون الوظائف المحددة في «طاقم الصراف الآلي — الوظائف» على «إعدادات الصراف الآلي».',
      },
    ],
    [
      'en',
      {
        'atm.settings.crewTitles.title': 'ATM crew — job titles',
        'atm.settings.crewTitles.hint':
          'Everyone holding one of the job titles chosen here is listed on Leaders and specialists, each in their branch and whatever their department; the ATM crew board offers only those whose role is set there. When none is chosen, the employees of "ATM employees — the leader list" are listed.',
        'atm.settings.crewTitles.label': 'Job titles',
        'atm.settings.crewTitles.empty':
          'No job title is chosen, so the employees of "ATM employees — the leader list" are listed.',
        'atm.settings.crewTitles.inactive': 'Inactive',
        'atm.settings.crewTitles.missing': 'No longer exists',
        'atm.settings.crewTitles.unknown': 'Unknown job title',
        'atm.settings.crewTitles.reset': "Use the leader list's employees",
        'atm.settings.crewTitles.saved': 'ATM crew job titles saved',
        'systemAdmin.settings.keys.atm.crewJobTitleIds': 'ATM crew job titles',
        'systemAdmin.settings.descriptions.atm.crewJobTitleIds':
          "Employees holding these job titles are listed on Leaders and specialists, each in their branch and whatever their department; the ATM crew board offers only those whose role is set there. When none is chosen, the employees of the leader list's departments are listed.",
        'systemAdmin.settings.sections.atm.crew': 'Crew',
        'atm.crewRoles.source.jobTitles':
          'Listed here: the branch\'s employees holding the job titles chosen in "ATM crew — job titles".',
        'atm.crewRoles.source.departments':
          'Listed here: the branch\'s employees in the departments of "ATM employees — the leader list".',
        'atm.crew.roster.emptyTitles':
          'No employee of this branch holds the job titles chosen in "ATM crew — job titles" on ATM settings.',
      },
    ],
  ] as const)('the ATM crew’s job titles, word for word (§21.7), in %s', (locale, words) => {
    for (const [key, value] of Object.entries(words))
      expect(translate(locale, key), key).toBe(value);
    expect(translate(locale, 'atm.settings.crewTitles.count', { count: '9' })).toContain('9');
  });

  // §21 (RT-6–RT-13): «احتياطي» — the roles screen, the board's pool, its refusals and its ring, word
  // for word (§21.7), in both languages.
  it.each([
    [
      'ar',
      {
        'atm.crewRoles.role.reserve': 'احتياطي',
        'atm.crewRoles.counts':
          'القادة {{leaders}} · الأخصائيون {{specialists}} · الاحتياطي {{reserves}} · ليس ضمن التشغيلة {{out}} · لم يُحدَّد {{unset}}',
        'atm.crewRoles.role.notInCrew': 'ليس ضمن التشغيلة',
        'atm.crewRoles.rule':
          'القائد والاحتياطي يوضعان في خانة القائد فقط، والأخصائي في أي خانة. ومَن ليس ضمن التشغيلة لا يُعرَض للتعيين، ويبقى في خانته في الأيام المحفوظة حتى يُخرَج منها',
        'atm.crew.drop.reserveSlot': 'لا يُعيَّن احتياطي في خانة أخصائي',
        'atm.crew.wrongSlot.held.reserve':
          'احتياطي — بقي في هذه الخانة من قبل أن يُحدَّد احتياطيًا. أخرِجه، أو انقله إلى خانة القائد.',
      },
      'تم: N احتياطيًا',
      'الاحتياطي · 3',
      'N احتياطي، فلا يوضع إلا في خانة القائد',
    ],
    [
      'en',
      {
        'atm.crewRoles.role.reserve': 'Reserve',
        'atm.crewRoles.counts':
          'Leaders {{leaders}} · Specialists {{specialists}} · Reserves {{reserves}} · Not in the crew {{out}} · Not set {{unset}}',
        'atm.crewRoles.role.notInCrew': 'Not in the crew',
        'atm.crewRoles.rule':
          "A leader or a reserve takes the leader's slot only; a specialist takes any slot. Whoever is not in the crew is not offered, and keeps a slot they hold on a saved day until taken off it",
        'atm.crew.drop.reserveSlot': "A reserve does not go in a specialist's slot",
        'atm.crew.wrongSlot.held.reserve':
          "A reserve — kept in this slot from before they were set as one. Take them out, or move them to the leader's slot.",
      },
      'Done: N is a reserve',
      'Reserves · 3',
      "N is a reserve and takes the leader's slot only",
    ],
  ] as const)(
    'the reserve’s words, word for word (§21.7), in %s',
    (locale, words, saved, heading, refusal) => {
      for (const [key, value] of Object.entries(words)) {
        expect(translate(locale, key), key).toBe(value);
      }
      expect(translate(locale, 'atm.crewRoles.saved.reserve', { name: 'N' })).toBe(saved);
      expect(translate(locale, 'atm.crew.pools.reserves', { count: '3' })).toBe(heading);
      expect(translate(locale, 'atm.crew.refusal.person.RESERVE_SLOT', { name: 'N' })).toBe(
        refusal,
      );
    },
  );

  // §22 S14.5 (§22.11) — «الطاقم الثابت» on the board: the mark, its words (a day to come, a past
  // day), what was not carried, and «حفظ»'s hint on an untouched projection.
  it.each([
    [
      'ar',
      {
        'atm.crew.standing.mark': 'الطاقم الثابت الأول',
        'atm.crew.standing.markHint':
          'لم تُحفظ تشغيلة هذا اليوم بعد: المعروض هو الطاقم الثابت الأول كما يسمح به هذا اليوم. يُحفظ هذا اليوم وحده عند «حفظ»، ويبقى الطاقم الثابت كما هو.',
        'atm.crew.standing.markHintPast':
          'لم تُحفظ تشغيلة لهذا اليوم: المعروض هو الطاقم الثابت الأول كما هو الآن، وليس سجلًّا لما جرى فيه.',
        'atm.crew.standing.leftOffTitle': 'لم يُنقل من الطاقم الثابت إلى هذا اليوم:',
        'atm.crew.standing.why.sector': 'القطاع موقوف أو محذوف',
        'atm.crew.standing.why.line': 'الخط موقوف',
        'atm.crew.standing.why.notALine': 'الاتجاه ليس من خطوط قطاعه',
        'atm.crew.standing.why.type': 'النوع موقوف أو محذوف',
        'atm.crew.standing.keepHint': 'حفظ هذا اليوم كما يظهر، فلا يتغيّر إن تغيّر الطاقم الثابت',
      },
      'لم يُنقل 3',
      'V (S) — W',
      'N: السيارة في الصيانة في هذا اليوم',
    ],
    [
      'en',
      {
        'atm.crew.standing.mark': 'Standing crew 1',
        'atm.crew.standing.markHint':
          "This day's crews are not saved yet: what you see is standing crew 1 as this day allows it. «Save» saves this day only; the standing crew stays as it is.",
        'atm.crew.standing.markHintPast':
          'No crews were saved for this day: what you see is standing crew 1 as it is now, not a record of the day.',
        'atm.crew.standing.leftOffTitle': 'Not carried from the standing crew to this day:',
        'atm.crew.standing.why.sector': 'the sector is archived or deleted',
        'atm.crew.standing.why.line': 'the line is stopped',
        'atm.crew.standing.why.notALine': 'the direction is not one of its sector’s lines',
        'atm.crew.standing.why.type': 'the type is archived or deleted',
        'atm.crew.standing.keepHint':
          'Save this day as shown, so it no longer follows the standing crew',
      },
      '3 not carried',
      'V (S) — W',
      'N: the vehicle is in the workshop on this day',
    ],
  ] as const)(
    'the board’s words for the standing crew (§22.11), in %s',
    (locale, words, leftOff, line, workshopSeat) => {
      // §26: the words that name the crew take its word from the same catalog.
      const which = translate(locale, 'atm.standingCrew.ordinal.first');
      for (const [key, value] of Object.entries(words)) {
        expect(translate(locale, key, { which }), key).toBe(value);
      }
      expect(translate(locale, 'atm.crew.standing.leftOff', { count: '3' })).toBe(leftOff);
      expect(
        translate(locale, 'atm.crew.standing.leftOffLine', { van: 'V', shift: 'S', why: 'W' }),
      ).toBe(line);
      expect(translate(locale, 'atm.crew.standing.why.workshopSeat', { name: 'N' })).toBe(
        workshopSeat,
      );
    },
  );

  // §24.2 — «تحميل الطاقم الثابت»: the act, its tip, and what it says it did — never a raw key.
  it.each(LOCALES)('the words of loading the standing crew, in %s', (locale) => {
    const said = (key: string, vars?: Record<string, string>): string =>
      translate(locale, `atm.crew.standing.load.${key}`, vars);
    for (const key of [
      'act',
      'hint',
      'done',
      'review',
      'nothing',
      'same',
      'none',
      'noneHint',
      'markHint',
    ]) {
      expect(said(key), key).not.toContain('atm.crew.');
    }
    // §26: which of the two it is about.
    for (const key of ['one', 'done', 'nothing', 'same', 'none', 'markHint']) {
      expect(said(key, { which: 'W' }), key).toContain('W');
    }
    for (const key of ['filled', 'cleared', 'kept', 'left']) {
      expect(said(key, { count: '7' }), key).toContain('7');
    }
    expect(said('seated', { name: 'N' })).toContain('N');
  });

  // §22 S14.6 (§22.11, §22.7.4) — «الطاقم الثابت للصراف الآلي»: the page's words, its card and nav
  // name, and the standing save's stale refusal.
  it.each([
    [
      'ar',
      {
        'atm.nav.standingCrew': 'الطاقم الثابت للصراف الآلي',
        'atm.cards.standingCrew':
          'الطاقمان المعتادان لكل سيارة صراف آلي صباحًا ومساءً؛ تبدأ لوحة التشغيلة من الأول كل يوم لم تُحفظ تشغيلته، ويُحمَّل أيٌّ منهما بضغطة.',
        'atm.standingCrew.tab.first': 'الطاقم الأول',
        'atm.standingCrew.tab.second': 'الطاقم الثاني',
        'atm.standingCrew.rule.second':
          'لا يظهر هذا الطاقم في أي يوم من تلقاء نفسه: يُحمَّل إلى اليوم من «لوحة تشغيلة الصراف الآلي» بزر «تحميل الطاقم الثابت» ثم «الثاني».',
        'atm.standingCrew.title': 'الطاقم الثابت للصراف الآلي',
        'atm.standingCrew.rule.first':
          'يظهر هذا الطاقم على «لوحة تشغيلة الصراف الآلي» في كل يوم لم تُحفظ تشغيلته، ولا يغيّر يومًا محفوظًا.',
        'atm.standingCrew.noVans': 'لا توجد في هذا الفرع سيارات صراف آلي نشطة في «الحركة».',
        'atm.standingCrew.noListedVans': 'لا توجد سيارة تُعرض هنا.',
        'atm.standingCrew.branchNone': 'لا يصل حسابك إلى أي فرع في الطاقم الثابت للصراف الآلي.',
        'atm.standingCrew.workshopToday': 'في الصيانة اليوم',
        'atm.standingCrew.fileStem': 'atm-standing-crew',
        'atm.crew.error.ATM_STANDING_CREW_STALE':
          'تغيّر الطاقم الثابت في أثناء عملك: حفظه مكتب آخر، أو نُقلت إحدى سياراته في «الحركة». عُرضت تغييراته مع تغييراتك؛ راجعها ثم احفظ مرة أخرى.',
      },
      'تم حفظ الطاقم الثابت (3)',
    ],
    [
      'en',
      {
        'atm.nav.standingCrew': 'ATM standing crew',
        'atm.cards.standingCrew':
          "Each ATM vehicle's two usual crews, morning and evening; the crew board starts every day not yet saved from the first, and loads either at a press.",
        'atm.standingCrew.tab.first': 'Crew 1',
        'atm.standingCrew.tab.second': 'Crew 2',
        'atm.standingCrew.rule.second':
          'This crew shows on no day by itself: it is loaded onto a day on the ATM crew board, by "Load the standing crew", then 2.',
        'atm.standingCrew.title': 'ATM standing crew',
        'atm.standingCrew.rule.first':
          'This crew shows on the ATM crew board on every day not yet saved, and changes no saved day.',
        'atm.standingCrew.noVans': 'This branch has no active ATM vehicles in Fleet.',
        'atm.standingCrew.noListedVans': 'No vehicle to show here.',
        'atm.standingCrew.branchNone': 'Your account reaches no branch on the ATM standing crew.',
        'atm.standingCrew.workshopToday': 'In the workshop today',
        'atm.standingCrew.fileStem': 'atm-standing-crew',
        'atm.crew.error.ATM_STANDING_CREW_STALE':
          'The standing crew changed while you worked: another desk saved it, or Fleet moved one of its vehicles. Its changes are shown with yours; check them and save again.',
      },
      'Standing crew saved (3)',
    ],
  ] as const)('the standing page’s words (§22.11), in %s', (locale, words, saved) => {
    for (const [key, value] of Object.entries(words)) {
      expect(translate(locale, key), key).toBe(value);
    }
    expect(translate(locale, 'atm.standingCrew.saved', { count: '3' })).toBe(saved);
    expect(translate(locale, 'atm.standingCrew.sheet', { which: 'W' })).toContain('W');
  });

  it.each(LOCALES)('every overview card resolves in %s', (locale) => {
    const missing = ATM_SHORTCUTS.flatMap((shortcut) => [
      shortcut.titleKey,
      shortcut.descKey,
    ]).filter((key) => translate(locale, key) === key);
    expect(missing).toEqual([]);
  });
});

// §19 (2026-12-06) — the two ATM crew screens open on the context's default: no line asks for a
// branch while one is offered, and the one that did is gone from both catalogs.
describe('no ATM crew screen asks for a branch (§19)', () => {
  it.each(['ar', 'en'] as const)('%s', (locale) => {
    expect(translate(locale, 'atm.crew.branchChoose')).toBe('atm.crew.branchChoose');
  });
});
