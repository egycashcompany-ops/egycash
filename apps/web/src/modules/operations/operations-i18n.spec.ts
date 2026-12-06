// Every Operations translation key the shipped screens ask for exists in BOTH catalogs.
//
// This is the catalog half of the pair the IT module established: this file proves the keys are
// there, and the component specs prove the components ask for the keys that are there. A missing
// key does not throw — `translate` falls back to the key itself — so without this test an Arabic
// operator would simply read `operations.catalogs.bank.opsName` on screen.
//
// The list is written out rather than derived from the catalog, deliberately: deriving it would
// only prove the catalog agrees with itself.
import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_DAY_STATUSES,
  OPERATIONS_SECURED_PICKED_UP_BY,
  OPERATIONS_SECURED_STAGES,
  OPERATIONS_SHIPMENT_LEGS,
  OPERATIONS_SHIPMENT_LOG_FIELDS,
  OPERATIONS_SHIPMENT_LOG_KINDS,
  OPERATIONS_SHIPMENT_STATUSES,
  OPERATIONS_SHIPMENT_TYPES,
  OPERATIONS_SHIFT_TYPE_COLOURS,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { ApiError } from '../../shared/lib/api-client';
import { errorMessage } from '../../shared/lib/errors';
import { PLURAL_FORMS, pluralKey } from '../../shared/lib/plural';
import { OPERATIONS_CATALOG_KINDS } from './pages/CatalogsPage';
import { CREW_SLOTS } from './lib/crew-board';
import { PLAN_FLAGS, PLAN_POOLS } from './lib/crew-plan';
import { CREW_FLAGS } from './lib/requirements';

const LOCALES: Locale[] = ['en', 'ar'];

const SHELL_KEYS = [
  'operations.module.title',
  'operations.overview.title',
  'operations.overview.subtitle',
  'operations.overview.noAccessTitle',
  'operations.overview.noAccessBody',
  'operations.nav.catalogs',
  'operations.cards.catalogs',
  'operations.common.status',
  'operations.common.active',
  'operations.common.inactive',
];

const CATALOG_KEYS = [
  'operations.catalogs.title',
  'operations.catalogs.subtitle',
  'operations.catalogs.saved',
  'operations.catalogs.saveFailed',
  ...(['bank', 'branch', 'currency'] as const).flatMap((kind) => [
    `operations.catalogs.${kind}.add`,
    `operations.catalogs.${kind}.edit`,
    `operations.catalogs.${kind}.empty`,
  ]),
  'operations.catalogs.bank.code',
  'operations.catalogs.bank.nameAr',
  'operations.catalogs.bank.nameEn',
  'operations.catalogs.bank.opsName',
  'operations.catalogs.bank.opsNameHint',
  'operations.catalogs.bank.sortOrder',
  'operations.catalogs.bank.sortOrderHint',
  'operations.catalogs.branch.bank',
  'operations.catalogs.branch.name',
  'operations.catalogs.branch.code',
  'operations.catalogs.branch.opsArea',
  'operations.catalogs.branch.opsAreaHint',
  'operations.catalogs.branch.financeArea',
  'operations.catalogs.branch.financeAreaHint',
  'operations.catalogs.currency.code',
  'operations.catalogs.currency.name',
  'operations.catalogs.currency.aliases',
  'operations.catalogs.currency.aliasesHint',
  // Round 8 — the currencies dragged into order, as Fleet's catalogs are.
  'operations.catalogs.currency.dragToOrder',
  'operations.catalogs.currency.moveUp',
  'operations.catalogs.currency.moveDown',
  'operations.catalogs.currency.orderSaved',
  'operations.catalogs.currency.orderHint',
];

/** B2 — the daily board and the shipment form. */
const BOARD_KEYS = [
  'operations.nav.dailyOps',
  'operations.cards.dailyOps',
  'operations.dailyOps.title',
  'operations.dailyOps.subtitle',
  'operations.dailyOps.received',
  'operations.dailyOps.receivedYes',
  'operations.dailyOps.receivedNo',
  'operations.dailyOps.count',
  'operations.dailyOps.empty',
  'operations.shipment.add',
  'operations.shipment.edit',
  'operations.shipment.saved',
  'operations.shipment.saveFailed',
  'operations.shipment.deleted',
  'operations.shipment.deleteFailed',
  'operations.shipment.confirmDelete',
  'operations.shipment.receive',
  'operations.shipment.unreceive',
  'operations.shipment.receiveFailed',
  'operations.shipment.needLine',
  'operations.shipment.type',
  'operations.shipment.mainBank',
  'operations.shipment.secondaryBank',
  'operations.shipment.secondaryBankHint',
  'operations.shipment.sameBank',
  'operations.shipment.origin',
  'operations.shipment.destination',
  'operations.shipment.area',
  'operations.shipment.amount',
  'operations.shipment.currency',
  'operations.shipment.lines',
  'operations.shipment.addLine',
  'operations.shipment.collectionDate',
  'operations.shipment.deliveryDate',
  'operations.shipment.deliveryDateHint',
  'operations.shipment.notes',
  // («تتبّع أرقام الأوراق النقدية» left the form — «ومحتاج اشيل دا»; the log still names the field
  // for old entries, `operations.shipment.log.field.serialTracked`, listed with the log below.)
  'operations.board.title',
  'operations.board.stats',
  'operations.board.statsHide',
  'operations.board.no',
  'operations.board.vehicle',
  'operations.board.bank',
  'operations.board.captain',
  'operations.board.date',
  'operations.board.actions',
  'operations.board.figures.count',
  'operations.board.figures.countUnit',
  'operations.catalogs.branch.duplicate',
  'operations.catalogs.branch.sections.details',
  'operations.catalogs.branch.sections.areas',
  'operations.catalogs.branch.sections.location',
  'operations.board.figures.otherCurrencies',
  'operations.board.figures.otherCurrenciesHint',
  'operations.board.figures.otherCurrenciesTitle',
  'operations.board.figures.otherCurrenciesEmpty',
  'operations.board.card.crewTitle',
  'operations.board.card.drivers',
  'operations.board.status.delivered',
  'operations.board.status.notDelivered',
  'operations.board.status.byCaptain',
  'operations.board.status.byDesk',
  'operations.board.receiptImage',
  'operations.board.vehicleCode',
  'operations.board.figures.otherCurrenciesSubtitle',
  'operations.board.figures.otherCurrenciesTotal',
  ...['one', 'two', 'few', 'many', 'other'].flatMap((form) => [
    `operations.board.figures.currencyCount.${form}`,
    `operations.board.figures.inShipments.${form}`,
  ]),
  'operations.board.figures.share',
  // «سجل الشحنات» — the day board over a from–to range.
  'operations.nav.shipmentsHistory',
  'operations.cards.shipmentsHistory',
  ...['from', 'to', 'empty', 'rangeOrder', 'rangeTooLong', 'tooLarge'].map(
    (key) => `operations.history.${key}`,
  ),
  ...[
    'title',
    'upload',
    'view',
    'replace',
    'delete',
    'uploaded',
    'deleted',
    'deleteTitle',
    'deleteBody',
    'loadFailed',
  ].map((key) => `operations.shipment.receiptImage.${key}`),
  ...[
    'subtitle',
    'mainBank',
    'mainBankHint',
    'pickBank',
    'pickBankFirst',
    'pickBranch',
    'sideBank',
    'branch',
    'addBranch',
    'date',
    'amount',
    'areaHint',
    'areaEmpty',
    'sections.shipment',
    'sections.route',
    'sections.money',
    'sections.crew',
    'captain',
    'vehicle',
    'crewHint',
    'crewHeld',
    'crewNotOnEdit',
    'crewElsewhere',
    'crewNoAccess',
  ].map((key) => `operations.shipment.form.${key}`),
  ...[
    'branchBank',
    'unknownBranch',
    'unknownBank',
    'unknownCurrency',
    'crewDay',
    'crewCaptain',
    'stale',
    // The collection date's floor — a new shipment not before today, an edit not before its day.
    'dateInPast',
    'dateBeforeOriginal',
    // A محصنة's delivery never before its collection («تاريخ التسليم تانى يوم الاستلام»).
    'deliveryBeforeCollection',
    // Round 10 — the vault received it after the form was opened («ميقدر حد … يعدل عليها»).
    'locked',
    // Round 12 — the delivery date edit refused: its captain has started that delivery in the app.
    'legStarted',
  ].map((key) => `operations.shipment.errors.${key}`),
  // A محصنة's stage — its «الحالة» on the secured screen, the day board and the history — with
  // the sentence each says on hover; and the secured screen's «تاريخ الاستلام» beside «تاريخ التسليم».
  ...OPERATIONS_SECURED_STAGES.flatMap((stage) => [
    `operations.board.stage.${stage}`,
    `operations.board.stageHint.${stage}`,
  ]),
  'operations.board.collectedOn',
  // Round 10 — the lock on a row the vault has received, and a page's ticks on the rows.
  'operations.board.locked',
  'operations.board.select',
  // «هيكون فى سجل بالاكشنز اللى حصلت على الشحنة» — the action log, on both screens: its frame,
  // a sentence for every kind, a label for every field and a name for every leg the contract lists.
  ...[
    'open',
    'title',
    'route',
    'actorUnknown',
    'empty',
    'loadFailed',
    'truncated',
    'becomes',
    'yes',
    'no',
  ].map((key) => `operations.shipment.log.${key}`),
  ...OPERATIONS_SHIPMENT_LOG_KINDS.map((kind) => `operations.shipment.log.kind.${kind}`),
  ...OPERATIONS_SHIPMENT_LOG_FIELDS.map((field) => `operations.shipment.log.field.${field}`),
  ...OPERATIONS_SHIPMENT_LEGS.map((leg) => `operations.shipment.log.leg.${leg}`),
  // Round 10 — who confirmed a pickup, as the log says it («القائد» / «العمليات»).
  ...OPERATIONS_SECURED_PICKED_UP_BY.map((by) => `operations.shipment.log.pickedUpBy.${by}`),
  // «اعملى ايقون اقدر اجيب منه اللى اتمسح» — the history's deleted shipments.
  ...[
    'open',
    'openCount',
    'unavailable',
    'title',
    'subtitle',
    'empty',
    'loadFailed',
    'deletedBy',
    'deletedAt',
    'log',
    'restore',
    'confirmRestore',
    'restored',
  ].map((key) => `operations.shipment.deletedList.${key}`),
];

/** B3 — the crew board and the roster. */
const CREW_KEYS = [
  'operations.nav.crewBoard',
  'operations.cards.crewBoard',
  'operations.nav.requirements',
  'operations.cards.requirements',
  'operations.crew.title',
  'operations.crew.subtitle',
  'operations.crew.date',
  'operations.crew.pool',
  'operations.crew.pools.captains',
  'operations.crew.pools.specialists',
  'operations.crew.pools.empty.captains',
  'operations.crew.pools.empty.specialists',
  'operations.crew.pools.noCaptainsFlagged',
  'operations.crew.pools.flagCaptains',
  // §20: the specialists' column, empty because nobody is ticked «أخصائي» on «كشف الأطقم».
  'operations.crew.pools.noSpecialistsFlagged',
  'operations.crew.pools.flagSpecialists',
  'operations.crew.poolEmpty',
  'operations.crew.searchPool',
  'operations.crew.dropHere',
  'operations.crew.noVehicles',
  'operations.crew.noVehiclesHint',
  'operations.crew.saved',
  'operations.crew.saveCount',
  'operations.crew.saveFailed',
  'operations.crew.unsaved',
  'operations.crew.direction',
  'operations.crew.plannedTime',
  'operations.crew.role.captain',
  'operations.crew.requirements.title',
  'operations.crew.requirements.subtitle',
  'operations.crew.requirements.notAGate',
  'operations.crew.requirements.employee',
  'operations.crew.requirements.saveFailed',
  'operations.crew.requirements.unconfigured',
  'operations.crew.requirements.empty',
  // Round 19 — «كشف طاقم العمليات» in the boards' look: its columns, filters, figures, batch save,
  // the leave dialog, and the counted results in each of Arabic's five forms (`pluralKey`).
  // Round 19b: the code's column and its box are gone — one box, «الاسم أو الكود» (`search`).
  ...[
    'name',
    'jobTitle',
    'search',
    'holds',
    'noJobTitle',
    'noMatch',
    'figures.members',
    'figures.captains',
    'figures.specialists',
    'save',
    'discard',
    'pendingCell',
    'readOnly',
    'rowNotSaved',
    'leaveTitle',
    'leaveConfirm',
    'leaveStay',
  ].map((key) => `operations.crew.requirements.${key}`),
  ...['saved', 'notSaved', 'leaveBody'].flatMap((key) =>
    PLURAL_FORMS.map((form) => `operations.crew.requirements.${key}.${form}`),
  ),
  'operations.crew.departments.title',
  'operations.crew.departments.hint',
  'operations.crew.departments.saved',
  'operations.crew.departments.none',
  'operations.crew.departments.optionsFailed',
  'operations.crew.departments.unknownDepartment',
  'operations.crew.departments.stale',
  'operations.crew.departments.emptyWarning',
  // Round 15 — one choice per company department (Round 14 put it on a screen of its own, open, so
  // the closed card's «لم تُحدَّد أي إدارة بعد» and «+N أخرى» went with the fold).
  'operations.crew.departments.people',
  'operations.crew.departments.unsaved',
  'operations.crew.departments.search',
  'operations.crew.departments.noMatch',
  'operations.crew.departments.branches',
  'operations.crew.departments.unnamedBranch',
  'operations.crew.departments.inactive',
  'operations.crew.departments.chosenCount',
  'operations.crew.departments.discard',
  'operations.crew.rosterFallback',
  'operations.crew.rosterFallbackLink',
  // Round 14 — what the notices say instead of the link, to a reader who cannot open the screen.
  'operations.crew.departmentsElsewhere',
];

/** B4 — the four secured screens. */
const SECURED_KEYS = [
  'operations.nav.secured',
  'operations.cards.secured',
  'operations.nav.vaultReceive',
  'operations.cards.vaultReceive',
  'operations.nav.vaultDispatch',
  'operations.cards.vaultDispatch',
  'operations.nav.vault',
  'operations.cards.vault',
  'operations.secured.backlog.title',
  'operations.secured.backlog.subtitle',
  'operations.secured.backlog.add',
  'operations.secured.backlog.empty',
  'operations.secured.backlog.tooLarge',
  'operations.secured.receive.title',
  'operations.secured.receive.subtitle',
  'operations.secured.receive.action',
  'operations.secured.receive.empty',
  'operations.secured.receive.receiptNumber',
  'operations.secured.receive.bags',
  'operations.secured.receive.cartons',
  'operations.secured.receive.boxes',
  'operations.secured.receive.bagSeals',
  'operations.secured.receive.boxSeals',
  'operations.secured.receive.done',
  'operations.secured.receive.failed',
  // Round 18 — the legacy «إستلام محصنة» form: no names, nothing required, «إيصال» prints it.
  // (The two treasurers' words — primary, secondary, dualControl, sameTreasurer, noRoster — and
  // the free-text seals' hint are gone with them; vault-receive.spec holds them gone.)
  ...[
    'formTitle',
    'formSubtitle',
    'money',
    'crewReadOnly',
    'serial',
    'serialBox',
    'serialHint',
    'sealsPerBag',
    'denominations',
    'denominationInput',
    'denominationsTotal',
    'shipmentPound',
    'denominationsMatch',
    'denominationsMatched',
    'denominationsMismatch',
    'denominationsDiffer',
    'sealsEmpty',
    'bagSealInput',
    'boxSealInput',
    'duplicates',
    'scanHint',
    'receiverNote',
    'print',
    'printHint',
    'takenBanner',
    'shipmentIncomplete',
    'errors.notDraft',
    // Round 18b — the first and the last box fill the boxes between them.
    'sealFilled',
    'rangeMismatch',
    // Round 21 — one seal, once per receipt, bags and boxes together.
    ...PLURAL_FORMS.map((form) => `sealRepeat.${form}`),
    ...['both', 'bags', 'boxes'].map((where) => `sealRepeatWhere.${where}`),
    'sealRepeatRule',
    'sealRepeatAt',
    'sealPlace.bag',
    'sealPlace.box',
    'sealRepeatRefused',
    // Round 21b — a seal still in the vault on another محصنة, said in the same one notice.
    ...PLURAL_FORMS.map((form) => `sealHeld.${form}`),
    'sealHolder',
    'sealHolderOther',
    'sealHolderReceipt',
    'sealHolderRoute',
    'sealHeldAt',
    'sealHeldAtOther',
    'sealHeldRule',
    'sealHeldRefused',
    ...[
      'title',
      'titleDraft',
      'department',
      'draftNote',
      'takenNote',
      'item',
      'value',
      'line',
      'bags',
      'sealCount',
      'denomination',
      'notes',
      'receivedBy',
      'receivedAt',
    ].map((key) => `print.${key}`),
  ].map((key) => `operations.secured.receive.${key}`),
  'operations.secured.dispatch.noCrew',
  'operations.secured.dispatch.assigned',
  'operations.secured.dispatch.release',
  'operations.secured.dispatch.done',
  'operations.secured.dispatch.empty',
  // Round 10 — «صرف الخزينة» on the boards' board: every محصنة in the vault, a delivery day as an
  // optional filter, late / due today marked, the crew of the row's own day, a release per vehicle.
  ...[
    'emptyAll',
    'tooLarge',
    'overdue',
    'dueToday',
    'inVaultSince',
    'assignAction',
    'reassignAction',
    'assignDay',
    'assignHeld',
    'assignNoAccess',
    'back',
    'action',
    'body',
    'loadCount',
    'vehicleLoad',
    'loadFailed',
    'releaseSelected',
    'selectRow',
  ].map((key) => `operations.secured.dispatch.${key}`),
  'operations.vault.title',
  'operations.vault.subtitle',
  'operations.vault.packages',
  'operations.vault.packageCounts',
  'operations.vault.receivedBy',
  'operations.vault.receivedAt',
  'operations.vault.empty',
  // Round 8 — the vault's receive queue: yellow with the captain, green in the vault today.
  'operations.vault.queue.all',
  'operations.vault.queue.allHint',
  // Round 10 — ONE yellow chip for the captain's pickup and the desk's («مع القائد أو العمليات»).
  'operations.vault.queue.pickedUp',
  'operations.vault.queue.receivedToday',
  'operations.vault.queue.awaiting',
  'operations.vault.queue.receivedAt',
  'operations.vault.queue.receive',
  // Round 13 — «مكان الحاله عمودين»: «حالة الاستلام» and «حالة الخزينة», their filters' answers,
  // and each badge's sentence (the others are the stage badge's own words).
  'operations.vault.queue.pickupColumn',
  'operations.vault.queue.vaultColumn',
  ...['captain', 'operations', 'none'].map((by) => `operations.vault.queue.pickupHint.${by}`),
  'operations.vault.queue.hold.waiting',
  'operations.vault.queue.holdHint.waiting',
  // Round 10 — the desk's pickup ✓ on the secured screen and its undo («لو القائد عمل صح ممكن
  // العمليات تشيلها»), and the special grant's «إلغاء استلام الخزينة».
  ...['toggle', 'confirm', 'undo', 'undoCaptain', 'confirmUndoCaptain'].map(
    (key) => `operations.secured.pickup.${key}`,
  ),
  ...[
    'action',
    'body',
    'receiptNumber',
    'reason',
    'reasonHint',
    'reasonShort',
    'save',
    'back',
    'done',
    // Round 13 — the cancel of a receipt nobody handed over says white, not yellow.
    'bodyNoPickup',
    'doneNoPickup',
  ].map((key) => `operations.secured.cancelReceipt.${key}`),
];

const REPORT_KEYS = [
  'operations.nav.captainReport',
  'operations.cards.captainReport',
  'operations.nav.bankReport',
  'operations.cards.bankReport',
  'operations.reports.captains.title',
  'operations.reports.banks.title',
  // Round 14 — «تقرير البنوك» is the vault roll-up («خلي المحتوى بتاع تجميع خزينه ده يبقى اسمه تقرير
  // بنوك»): an empty period says no محصنة ENTERED the vault in it, a name nothing matches says so.
  // (The old screen's `subtitle` and `ReportView`'s packages / amounts / grand total went with it.)
  'operations.reports.banks.empty',
  'operations.reports.banks.noName',
  'operations.reports.captain',
  'operations.reports.bank',
  'operations.reports.from',
  'operations.reports.to',
  'operations.reports.invalidRange',
  'operations.reports.shipmentCount',
  'operations.reports.unattributed',
  'operations.reports.empty',
];

const ATTENDANCE_KEYS = [
  'operations.nav.attendance',
  'operations.cards.attendance',
  'operations.attendance.title',
  'operations.attendance.subtitle',
  'operations.attendance.nonGatingNotice',
  'operations.attendance.date',
  'operations.attendance.status',
  'operations.attendance.unknown',
  'operations.attendance.assignedToday',
  'operations.attendance.assigned',
  'operations.attendance.empty',
  'operations.crew.code',
  'operations.crew.name',
  ...(['total', 'present', 'absent', 'onLeave', 'notScheduled', 'unknown'] as const).map(
    (bucket) => `operations.attendance.count.${bucket}`,
  ),
];

const VAULT_REPORT_KEYS = [
  // Round 14 — «تجميع الخزينة»'s own name, card and empty text left with it; the bank report says
  // its period's emptiness now (REPORT_KEYS above).
  //
  // Round 11 — the roll-up (now «تقرير البنوك») and «تقرير القادة» on the boards' look
  // (`components/ReportBoard.tsx`):
  // the tables' strips and headers, «الإجمالي», the vault's «إجمالي قيمة الشحنات» panel, and the
  // «عملات أخرى» breakdown named for its row. (`foreign` / `noForeign` went with the old panel.)
  'operations.vaultReport.table',
  'operations.vaultReport.securedCount',
  'operations.vaultReport.value',
  'operations.vaultReport.totalPound',
  'operations.vaultReport.totalForeign',
  'operations.reports.captains.table',
  'operations.reports.captainName',
  ...['serial', 'pound', 'dollar', 'bags', 'cartons', 'boxes', 'total', 'othersOf'].map(
    (key) => `operations.reportBoard.${key}`,
  ),
];

/**
 * Round 12 (web A) — the reports' name filter and files («فلتر ب اسم القائد … و ان اكسيل او pdf»),
 * «سجل الخزينة» with its live «تقرير الخزينة», and the renamed vault screens' cards.
 */
const ROUND12_REPORT_AND_VAULT_KEYS = [
  'operations.reports.bankName',
  'operations.reports.captains.noName',
  ...['department', 'period', 'filter', 'item', 'amount', 'empty', 'popupBlocked'].map(
    (key) => `operations.reportExport.${key}`,
  ),
  ...['title', 'held', 'heldAsOf', 'heldEmpty', 'empty', 'needsShipmentView'].map(
    (key) => `operations.vaultHistory.${key}`,
  ),
  // «تقرير الخزينة» opens over the screen from the history's toolbar («يفتح ززى موديل زى لوحة
  // التحكم اللى عملنها فى العهدة»): the button, its figure tiles' name, and the two package tiles the
  // table's heads («كرتونة», «صندوق») do not name as a count.
  'operations.vaultHistory.open',
  'operations.vaultHistory.figures',
  'operations.vaultHistory.tiles.cartons',
  'operations.vaultHistory.tiles.boxes',
  'operations.nav.vaultDispatch',
  'operations.cards.vaultDispatch',
  'operations.nav.vault',
  'operations.cards.vault',
  // The module home's cards for «توزيع المحصنات» and «تسليم المحصنات».
  'operations.nav.securedDistribution',
  'operations.cards.securedDistribution',
  'operations.nav.vaultHandover',
  'operations.cards.vaultHandover',
];

const AREA_KEYS = [
  'operations.catalogs.area.add',
  'operations.catalogs.area.edit',
  'operations.catalogs.area.empty',
  'operations.catalogs.area.name',
  'operations.catalogs.area.nameEn',
  'operations.catalogs.area.governorate',
  'operations.catalogs.area.governorateHint',
];

/** Round 12 (web B) — «توزيع المحصنات» and «تسليم المحصنات». */
const DISTRIBUTION_KEYS = [
  ...[
    'allPlaced',
    'auto',
    'autoHint',
    'autoNone',
    'bags',
    'boxes',
    'captains',
    'cartons',
    'day',
    'discard',
    'dragHint',
    'dropBack',
    'dropHere',
    'empty',
    'emptyVan',
    'leaveBody',
    'leaveConfirm',
    'leaveStay',
    'leaveTitle',
    'moveTo',
    'moved',
    'movedHint',
    'noArea',
    'noCaptain',
    'noDirection',
    'noVans',
    'overdue',
    'overdueHint',
    'proposed',
    'proposedCount',
    'proposedHint',
    'refused',
    'refusedMark',
    'remove',
    'reschedules',
    'save',
    'shipments',
    'slotEmpty',
    'started',
    'startedHint',
    'switchCaptain',
    'tooLarge',
    'unplaced',
    'vanLabel',
    'vans',
    'viewOnly',
    'withCaptain',
  ].map((key) => `operations.distribution.${key}`),
  // Round 17 — the counts, in each of Arabic's five forms (`pluralKey`).
  ...['autoDone', 'loadCount', 'saved', 'savedRescheduled'].flatMap((key) =>
    PLURAL_FORMS.map((form) => `operations.distribution.${key}.${form}`),
  ),
  ...['confirm', 'done', 'heldNote'].flatMap((key) =>
    PLURAL_FORMS.map((form) => `operations.handover.${key}.${form}`),
  ),
  ...[
    'back',
    'confirmBody',
    'confirmTitle',
    'failed',
    'handover',
    'hint',
    'notInVault',
    'notInVaultHint',
    'notToday',
    'nothing',
    'planDay',
    'popupBlocked',
    'print',
    'ready',
    'sheet.captains',
    'sheet.count',
    'sheet.day',
    'sheet.department',
    'sheet.empty',
    'sheet.packages',
    'sheet.title',
    'unplacedHint',
  ].map((key) => `operations.handover.${key}`),
];

/**
 * Round 16 — «لوحة تحكم» on «محصنات الخزينة» («أنا عايز يكون فيها لوحة تحكم اللي هي داشبورد جنب
 * الإحصائيات»): its button, title, filter line, alerts, «جدول التسليم» and «مدة البقاء في الخزينة».
 */
const DISPATCH_DASHBOARD_KEYS = [
  ...[
    'open',
    'title',
    'today',
    'figures',
    'banksEmpty',
    'filters.label',
    'filters.none',
    'filters.reset',
    'alerts.title',
    'alerts.overdue',
    'alerts.today',
    'alerts.tomorrow',
    'alerts.undated',
    'alerts.unplaced',
    'alerts.overdueHint',
    'alerts.todayHint',
    'alerts.tomorrowHint',
    'alerts.undatedHint',
    'alerts.unplacedHint',
    'alerts.show',
    'schedule.title',
    'schedule.note',
    'schedule.overdue',
    'schedule.today',
    'schedule.later',
    'schedule.undated',
    'aging.title',
    'aging.note',
    'aging.today',
    'aging.days1to2',
    'aging.days3to6',
    'aging.days7plus',
    'aging.unknown',
    // Round 17 — the heads of the files' further sheets and pages.
    'export.alert',
    'export.when',
    'export.span',
    'export.agingUnknown',
  ].map((key) => `operations.secured.dashboard.${key}`),
  ...['unit', 'schedule.bar'].flatMap((key) =>
    PLURAL_FORMS.map((form) => `operations.secured.dashboard.${key}.${form}`),
  ),
];

/**
 * Round 20 — «لوحة التشغيلة» after the legacy board: the table's columns, a row's type and colour,
 * the pools, the pickers, a refused save and the leave dialog (counted in Arabic's five forms). The
 * types' own names are not here: they are «أنواع التشغيل», reference data (`SHIFT_TYPE_KEYS`).
 */
const CREW_PLAN_KEYS = [
  ...[
    'title',
    'fileStem',
    'day',
    // Round 34 E — 'hint' left with the legend: «واسمح الحاجات اللى فوق دى».
    'viewOnly',
    // Round 34 critic — the lock says «للعرض فقط» in words; the count on a phone in figures only.
    'viewOnlyMark',
    'filter.shownShort',
    'picked',
    'cancelPick',
    'placeHere',
    'slotFull',
    'standing',
    'addRow',
    'discard',
    'saveCount',
    'saved',
    'typeAll',
    'counts',
    'total',
    'workshop',
    'workshopHint',
    'workshopNone',
    'noneOfType',
    'noVehicle',
    'looseRow',
    'pickVehicle',
    'pickVehicleTitle',
    'noEmptyVehicle',
    'unknownPerson',
    'leaveTitle',
    'leaveConfirm',
    'leaveStay',
  ].map((key) => `operations.crewPlan.${key}`),
  ...PLURAL_FORMS.map((form) => `operations.crewPlan.leaveBody.${form}`),
  ...[...CREW_SLOTS, 'vehicle', 'direction', 'time', 'type', 'notes', 'actions'].map(
    (key) => `operations.crewPlan.columns.${key}`,
  ),
  ...['choose', 'clear', 'untyped', 'archived', 'archivedHint', 'empty'].map(
    (key) => `operations.crewPlan.type.${key}`,
  ),
  // Round 28 — a direction is no longer refused («عاوز الاتجاه اقدر اكتبه بايدى»): its words are gone.
  'operations.crewPlan.refused.type',
  // Round 24b — the row's colour is the types' palette (named by `SHIFT_TYPE_KEYS`'s colours) over
  // its type's own: «لون النوع», each swatch naming the types that wear it, and the card «ألوان الأنواع».
  ...[
    'open',
    'none',
    'auto',
    'autoOf',
    'autoHint',
    'noType',
    'palette',
    'wornBy',
    'unworn',
    'outside',
    'empty',
    // Round 34 C — «بدون لون» picked on a row, over its type's colour.
    'noneHint',
  ].map((key) => `operations.crewPlan.colour.${key}`),
  ...[
    'open',
    'title',
    'subtitle',
    'type',
    'pick',
    'readOnly',
    'overflow',
    'outside',
    'outsideHint',
    'empty',
    'saved',
    'stale',
    'pickNone',
  ].map((key) => `operations.crewPlan.typeColours.${key}`),
  // Round 24 — «تراجع», one operation a press: the button's words, and each operation's (Round 24b:
  // a colour picked, and a row given back its type's).
  ...['title', 'none', 'done'].map((key) => `operations.crewPlan.undo.${key}`),
  ...[
    ...['place', 'free', 'direction', 'time', 'type', 'colour', 'colourAuto', 'colourNone'],
    'notes',
    ...['addRow', 'removeRow', 'clearRow', 'giveVan', 'dropVan', 'standingLoad', 'standingClear'],
    'restoreRow',
  ].map((key) => `operations.crewPlan.undo.kind.${key}`),
  // Round 28 — «عاوز الاتجاه اقدر اكتبه بايدى»: the typed text offered, and its title once saved.
  // Round 28 critic — a hand-typed direction past the ceiling is said, never cut without a word.
  ...['empty', 'useTyped', 'handTyped', 'tooLong', 'clear'].map(
    (key) => `operations.crewPlan.direction.${key}`,
  ),
  ...['open', 'hours', 'minutes', 'clear'].map((key) => `operations.crewPlan.time.${key}`),
  ...['clear', 'remove'].map((key) => `operations.crewPlan.row.${key}`),
  ...['captain', 'specialists1', 'specialists2'].map((key) => `operations.crewPlan.short.${key}`),
  ...['captain', 'dual', 'specialist'].map((key) => `operations.crewPlan.role.${key}`),
  ...['select', 'remove'].map((key) => `operations.crewPlan.chip.${key}`),
  // Round 22 — a refused drop, in words: one slot, the captain's, both specialists', the whole row;
  // then what to do about it.
  ...['full', 'captainFull', 'specialistsFull', 'rowFull', 'takeOff'].map(
    (key) => `operations.crewPlan.drop.${key}`,
  ),
  // Round 22 — the person card on a chip: where he sits in the draft, or that he sits nowhere.
  ...['seat', 'unseated'].map((key) => `operations.crewPlan.card.${key}`),
  // Round 22 E — a slot's list: its trigger, its head, its tabs and its three parts.
  ...[
    'choose.captain',
    'choose.specialist',
    'add',
    'title',
    'row',
    'free',
    'section.free',
    'section.seated',
    'section.away',
    // Round 23 — who the list offers: the slot's own role, then the captain-specialists.
    'offers',
    'then',
    'dualsLast',
  ].map((key) => `operations.crewPlan.picker.${key}`),
  // Round 22 F — away on the board's day: the chip's word, the day's, why no row takes him; the
  // refused drop, the refused save, the standing crew and a van; the card's attendance line.
  ...['absent', 'onLeave'].flatMap((away) => [
    `operations.crewPlan.away.${away}`,
    `operations.crewPlan.away.day.${away}`,
    `operations.crewPlan.away.why.${away}`,
    `operations.crewPlan.drop.${away}`,
    `operations.crewPlan.refused.${away}`,
  ]),
  ...['drop.awayWhy', 'refused.crew', 'standingAway', 'vanAway', 'vanAwayWho'].map(
    (key) => `operations.crewPlan.${key}`,
  ),
  ...['attendance', 'attendanceNone'].map((key) => `operations.crewPlan.card.${key}`),
  // Round 23 — «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى»: a slot not his
  // role's — the refused drop and why, the word over the slot, the held seat's mark, the refused
  // save, the standing crew left off, a van refused to a row holding such a seat.
  ...['notCaptain', 'notSpecialist'].flatMap((why) => [
    `operations.crewPlan.drop.${why}`,
    `operations.crewPlan.drop.${why}Why`,
    `operations.crewPlan.wrongSlot.over.${why}`,
    `operations.crewPlan.wrongSlot.badge.${why}`,
    `operations.crewPlan.wrongSlot.held.${why}`,
    `operations.crewPlan.refused.${why}`,
  ]),
  ...['refused.slot', 'standingWrongSlot', 'vanWrongSlot', 'vanWrongSlotWho'].map(
    (key) => `operations.crewPlan.${key}`,
  ),
  // §20, the code review: somebody with no role marked — the refused drop and why, the word over
  // the slot, the swap's reason, a van refused to his row, and the held seat's own words.
  ...[
    'drop.noRole',
    'drop.noRoleWhy',
    'wrongSlot.over.noRole',
    'swap.reason.noRole',
    'vanNoRoleWho',
    'wrongSlot.held.noRole',
  ].map((key) => `operations.crewPlan.${key}`),
  // Round 28b critic — the standing crew's load: the vans whose standing direction it left behind,
  // and the toggle held while the areas' list loads.
  'operations.crewPlan.standingDirectionLeft',
  'operations.crewPlan.standingDirectionLeftWho',
  'operations.crew.standing.areasLoading',
  // The board per branch (docs/12-planning/atm-crew-board.md App. A.1): «الفرع», the cash notices and
  // the row tags, the standing crew left off for the branch's pool, and the four new refusals.
  ...[
    'branch',
    'branchSelect',
    'branchNone',
    'cash.none',
    'cash.noneLink',
    'cash.noneElsewhere',
    'cash.saved',
    'cash.tag',
    'unattributed',
    'unattributedTag',
    'standingNotInPool',
    'refused.vehicle.notCash',
    'refused.vehicle.otherBranch',
    'refused.otherBranch',
    'refused.atmCrew',
    // S8 (§16): an ATM van refused by the save.
    'refused.vehicle.atm',
  ].map((key) => `operations.crewPlan.${key}`),
  // §17 — «الفرع» on the screens that pick a crew: a pick cleared by a change, and «توزيع
  // المحصنات»'s van of another branch. (The line asking for a branch is gone since §19.)
  'operations.crewBranch.cleared',
  'operations.distribution.otherBranch',
  'operations.distribution.otherBranchHint',
  'operations.distribution.otherBranchDrop',
  'operations.distribution.branchCleared',
  // The code review of §17: an empty vans column says it is the branch's.
  'operations.distribution.noVansBranch',
  ...[...PLAN_POOLS, 'free', 'search', 'filters', 'noMatch', 'dropBack', 'returnPicked'].map(
    (key) => `operations.crewPlan.pools.${key}`,
  ),
  ...PLAN_POOLS.map((pool) => `operations.crewPlan.pools.empty.${pool}`),
  // The chips' icons and the pools' filters are named by the requirements screen's own words.
  ...PLAN_FLAGS.map((flag) => `operations.crew.flag.${flag}`),
];

/**
 * Round 20 — «أنواع التشغيل» on the reference screen: «انا عاوز النوع يكون بيضاف من البيانات
 * المرجعيه». Its form, its drag order, archive and restore, and a name for every colour of the
 * palette the contract allows (each swatch is named for a reader who cannot see it).
 */
const SHIFT_TYPE_KEYS = [
  'operations.catalogs.tab.shiftTypes',
  ...[
    'add',
    'edit',
    'empty',
    'name',
    'nameEn',
    'colour',
    'colourHint',
    'nameTaken',
    'dragToOrder',
    'moveUp',
    'moveDown',
    'orderSaved',
    'orderHint',
    'archive',
    'restore',
    'archived',
    'restored',
    // Round 34 C — «مش لازم نوع يكون واخد اجبارى لون».
    'noColour',
    'noColourHint',
  ].map((key) => `operations.catalogs.shiftType.${key}`),
  ...OPERATIONS_SHIFT_TYPE_COLOURS.map(
    (colour) => `operations.catalogs.shiftType.colours.${colour}`,
  ),
];

/**
 * «القطاعات» (2026-12-01, docs/12-planning/atm-crew-board.md App. A.4) — the ATM crew board's
 * «القطاع» on the reference screen: «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو».
 * Its form, its drag order, archive and restore — no colour.
 */
const SECTOR_KEYS = [
  'operations.catalogs.tab.sectors',
  ...[
    'add',
    'edit',
    'empty',
    'name',
    'nameEn',
    'nameTaken',
    'dragToOrder',
    'moveUp',
    'moveDown',
    'orderSaved',
    'orderHint',
    'archive',
    'restore',
    'archived',
    'restored',
  ].map((key) => `operations.catalogs.sector.${key}`),
];

/**
 * Round 26 — «توزيع المحصنات»: the filters' shorter words beside the titles, and the van's card
 * («لما اقف على العربية يطلع كارت بقى بالقادة والاخصائيين اللى على العربيه والسواقيين»).
 */
const ROUND26_DISTRIBUTION_KEYS = [
  'operations.distribution.filter.searchShort',
  'operations.distribution.filter.allAreasShort',
  ...['label', 'shown', 'none', 'hidden', 'noVan'].map(
    (key) => `operations.distribution.vanCard.${key}`,
  ),
];

/** Round 33 B — «الشحنات المسلَّمة»: its row, its filter, its ✓ and undo, the ✓'s dialog. */
const DELIVERED_KEYS = [
  'operations.nav.deliveredShipments',
  'operations.cards.deliveredShipments',
  ...[
    'day',
    'empty',
    'filter',
    'filter.awaiting',
    'filter.confirmed',
    'filter.all',
    'awaiting',
    'confirmed',
    'receiptNo',
    'billedTo',
    'side.origin',
    'side.destination',
    'noPhoto',
    'confirm',
    'undo',
    'undoConfirm',
    'undone',
    'dialog.title',
    'dialog.save',
    'receipt.label',
    'receipt.hint',
    'receipt.required',
    'receipt.tooLong',
    'photo.label',
    'photo.optional',
    'photo.current',
    'photo.pick',
    'photo.change',
    'photo.warning',
    'photo.warningCannotPick',
    'side.label',
    'side.sameBank',
    'side.required',
    'done',
    'doneNoPhoto',
    'photoFailed',
    // Round 33 critic — the default day moved on under a screen left open.
    'dayMoved.title',
    'dayMoved',
  ].map((key) => `operations.delivered.${key}`),
];

const ALL_KEYS = [
  ...SHELL_KEYS,
  ...DELIVERED_KEYS,
  ...CATALOG_KEYS,
  ...BOARD_KEYS,
  ...CREW_KEYS,
  ...SECURED_KEYS,
  ...REPORT_KEYS,
  ...ATTENDANCE_KEYS,
  ...VAULT_REPORT_KEYS,
  ...ROUND12_REPORT_AND_VAULT_KEYS,
  ...AREA_KEYS,
  ...DISTRIBUTION_KEYS,
  ...ROUND26_DISTRIBUTION_KEYS,
  ...DISPATCH_DASHBOARD_KEYS,
  ...CREW_PLAN_KEYS,
  ...SHIFT_TYPE_KEYS,
  ...SECTOR_KEYS,
];

describe('operations i18n catalogs (B1–B6)', () => {
  for (const locale of LOCALES) {
    for (const key of ALL_KEYS) {
      it(`${locale}: ${key}`, () => {
        const value = translate(locale, key);
        expect(value).not.toBe(key); // a missing key falls back to itself
        expect(value.trim()).not.toBe('');
      });
    }
  }

  it('has a tab label for every catalog kind the page can show', () => {
    for (const locale of LOCALES) {
      for (const kind of OPERATIONS_CATALOG_KINDS) {
        const key = `operations.catalogs.tab.${kind}`;
        expect(translate(locale, key)).not.toBe(key);
      }
    }
  });

  it('has a label for every shipment status and type the domain can produce', () => {
    for (const locale of LOCALES) {
      for (const status of OPERATIONS_SHIPMENT_STATUSES) {
        const key = `operations.shipment.status.${status}`;
        expect(translate(locale, key)).not.toBe(key);
      }
      for (const shipmentType of OPERATIONS_SHIPMENT_TYPES) {
        const key = `operations.shipment.type.${shipmentType}`;
        expect(translate(locale, key)).not.toBe(key);
      }
    }
  });

  it('labels every crew slot the board can render', () => {
    for (const locale of LOCALES) {
      for (const slot of CREW_SLOTS) {
        const key = `operations.crew.slot.${slot}`;
        expect(translate(locale, key)).not.toBe(key);
      }
    }
  });

  it('labels every flag the screens SHOW — an unlabelled column is unusable', () => {
    // `CREW_FLAGS`, not `REQUIREMENT_FLAGS`: «سلاح» is still a column and still a filter, it is
    // just recorded in the Security register rather than here (SEC-4b), and its label would have
    // slipped out of this guard the moment it left the hand-recorded list.
    for (const locale of LOCALES) {
      for (const flag of CREW_FLAGS) {
        const key = `operations.crew.flag.${flag}`;
        expect(translate(locale, key)).not.toBe(key);
      }
    }
  });

  it('says where a flag it does NOT record is kept — the note on «سلاح»', () => {
    for (const locale of LOCALES) {
      const key = 'operations.crew.requirements.fromRegister';
      expect(translate(locale, key)).not.toBe(key);
    }
  });

  it('labels every attendance day status the crew page can render', () => {
    // The page reads HR's vocabulary directly rather than restating it, so the guard is that
    // every status HR can produce has a label — including the ones that mean "not a working day".
    for (const locale of LOCALES) {
      for (const status of ATTENDANCE_DAY_STATUSES) {
        const key = `attendance.dayStatus.${status}`;
        expect(translate(locale, key)).not.toBe(key);
      }
    }
  });

  it('keeps Arabic and English catalogs in step — no key exists in only one', () => {
    for (const key of ALL_KEYS) {
      expect(translate('en', key)).not.toBe(translate('ar', key));
    }
  });
});

// Round 17 — «4 محصنة» read wrong: a counted محصنة takes Arabic's own form for its count, as the
// day board's «في 4 شحنات» already does (`pluralForm`). Each counted key has the five forms; the
// screens ask for them through `pluralKey`, and none of the old one-form keys is left to ask for.
describe('a counted محصنة reads in its Arabic form', () => {
  const ar = (key: string, n: number, params: Record<string, string> = {}): string =>
    translate('ar', pluralKey(key, 'ar', n), { count: String(n), ...params });

  it('one, two, three to ten, eleven and on, a hundred', () => {
    const load = 'operations.distribution.loadCount';
    expect([1, 2, 4, 10, 11, 100].map((n) => ar(load, n))).toEqual([
      'محصنة واحدة',
      'محصنتان',
      '4 محصنات',
      '10 محصنات',
      '11 محصنة',
      '100 محصنة',
    ]);
    // The unit beside a figure drawn on its own (the dashboard's alerts and buckets).
    const unit = 'operations.secured.dashboard.unit';
    expect([0, 1, 2, 4, 11].map((n) => ar(unit, n))).toEqual([
      'محصنات',
      'محصنة',
      'محصنتان',
      'محصنات',
      'محصنة',
    ]);
  });

  it('agrees in the sentence around it — the dual’s verb and pronoun, the genitive after «تسليم»', () => {
    expect(ar('operations.handover.done', 2, { van: 'السيارة 101' })).toBe(
      'سُلّمت محصنتان إلى السيارة 101 وغادرتا الخزينة.',
    );
    expect(ar('operations.handover.done', 4, { van: 'السيارة 101' })).toBe(
      'سُلّمت 4 محصنات إلى السيارة 101 وغادرت الخزينة.',
    );
    // Round 24 — a crew without a van reads as a crew, never as a van called «بدون سيارة».
    expect(ar('operations.handover.done', 1, { van: 'الطاقم بدون سيارة (1)' })).toBe(
      'سُلّمت محصنة واحدة إلى الطاقم بدون سيارة (1) وغادرت الخزينة.',
    );
    expect(ar('operations.handover.confirm', 2)).toBe('تسليم محصنتين');
    expect(ar('operations.handover.confirm', 1)).toBe('تسليم محصنة واحدة');
    expect(ar('operations.handover.heldNote', 2)).toContain('لم تستلمهما الخزينة');
    expect(ar('operations.distribution.autoDone', 2)).toContain('راجعهما');
    expect(ar('operations.distribution.savedRescheduled', 2, { rescheduled: '1' })).toBe(
      'حُفظ التوزيع: محصنتان، منهما 1 متأخرة نُقل يوم تسليمها إلى هذا اليوم.',
    );
    expect(ar('operations.distribution.saved', 3)).toBe('حُفظ التوزيع: 3 محصنات.');
    expect(
      ar('operations.secured.dashboard.schedule.bar', 4, { label: 'اليوم', egp: '1,000' }),
    ).toBe('اليوم: 4 محصنات — 1,000 مصري');
  });

  it('leaves no one-form key behind for a screen to ask for', () => {
    for (const key of [
      'operations.distribution.loadCount',
      'operations.distribution.autoDone',
      'operations.distribution.saved',
      'operations.distribution.savedRescheduled',
      'operations.handover.done',
      'operations.handover.heldNote',
      'operations.handover.confirm',
      'operations.secured.dashboard.unit',
      'operations.secured.dashboard.schedule.bar',
    ]) {
      for (const locale of LOCALES) expect(translate(locale, key)).toBe(key);
    }
  });

  it('English says one and many', () => {
    expect(translate('en', pluralKey('operations.distribution.saved', 'en', 1))).toBe(
      'Distribution saved: 1 shipment.',
    );
    expect(
      translate('en', pluralKey('operations.distribution.saved', 'en', 3), { count: '3' }),
    ).toBe('Distribution saved: 3 shipments.');
  });
});

// The board per branch (docs/12-planning/atm-crew-board.md §7.6, App. A.1): the four codes the save
// answers are worded in both languages — never the server's English to an Arabic reader.
describe('the branch board’s refusals have words of their own', () => {
  it.each([
    ['OPERATIONS_CREW_VEHICLE_NOT_CASH', 422, 'السيارة ليست من سيارات نقل الأموال.'],
    ['OPERATIONS_CREW_VEHICLE_OTHER_BRANCH', 422, 'السيارة تتبع فرعًا آخر.'],
    ['OPERATIONS_CREW_MEMBER_NOT_OFFERED', 422, 'أحد الأشخاص لا يُعيَّن على تشغيلة هذا الفرع.'],
    ['OPERATIONS_CREW_BRANCH_REQUIRED', 400, 'حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.'],
    // S8 (§16): an ATM van or person on any cash-transfer crew save — the board, the standing crew
    // and «كشف الأطقم»'s flag write.
    [
      'OPERATIONS_CREW_VEHICLE_ATM',
      422,
      'السيارة من سيارات الصراف الآلي، ولا تُعيَّن على أطقم نقل الأموال.',
    ],
    [
      'OPERATIONS_CREW_MEMBER_ATM',
      422,
      'الموظف من موظفي الصراف الآلي، ولا يُعيَّن على أطقم نقل الأموال.',
    ],
    // §17: a crew row out of the caller's crew reach, on the three screens' saves.
    [
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      422,
      'الطاقم المختار من فرع لا تصل إليه صلاحيتك على الطواقم — اختر طاقمًا من فرعك.',
    ],
  ] as const)('%s', (code, status, ar) => {
    const failure = new ApiError(code, 'server words', status);
    expect(errorMessage(failure, 'ar')).toBe(ar);
    expect(errorMessage(failure, 'en')).not.toBe('server words');
    expect(errorMessage(failure, 'en')).not.toBe(ar);
  });
});

// §20 (docs/12-planning/atm-crew-board.md) — the owner, 2026-12-06: «احنا عاملين ان الاداره اللى يعلم
// عليها الناس اللى فيها تظهر فى التشغيله … انت بقى المفروض تروح تشوف القادة والاخصائيين وتعلم عليهم فى
// الشاشة عشان يظهر سواء اى ايا كان بقى المسمى». The ticked departments' employees are listed on «كشف
// الأطقم» whatever their job title, and only those marked «قائد» or «أخصائي» there are offered on the
// board and the standing crew.
describe('«إدارات العمليات» says who is listed on «كشف الأطقم» and who is offered (§20)', () => {
  it.each([
    [
      'ar',
      'يُدرَج موظفو هذه الإدارات في «كشف الأطقم» أيًّا كانت وظائفهم، ولا تعرض لوحة التشغيلة والطاقم الثابت منهم إلا مَن عُلِّم في الكشف «قائد» أو «أخصائي». تُختار كل إدارة مرة واحدة فتُحتسب في كل فرع توجد فيه، بما في ذلك الفرع الذي يضيفها لاحقًا، ومَن يُعيَّن في إدارة مختارة يُدرَج في الكشف تلقائيًا دون أن يضيفه أحد.',
    ],
    [
      'en',
      'The employees of these departments are listed on the crew roster, whatever their job title; the crew board and the standing crew offer only those marked «Captain» or «Specialist» there. Each department is chosen once and counts in every branch that has it, including a branch that adds it later; someone hired into a chosen department is listed on the roster without anyone adding them.',
    ],
  ] as const)('%s', (locale, words) => {
    expect(translate(locale, 'operations.crew.departments.hint')).toBe(words);
  });

  // The System settings description of the same setting says the same.
  it.each([
    [
      'ar',
      'يُدرَج موظفو هذه الإدارات في كشف الأطقم أيًّا كانت وظائفهم، ولا تعرض لوحة التشغيلة والطاقم الثابت منهم إلا مَن عُلِّم في الكشف «قائد» أو «أخصائي». وتُحتسب كل إدارة في كل فرع توجد فيه. وإن لم تُحدَّد أي إدارة، يقتصر الكشف على المسجَّلين فيه سابقًا ولا يظهر الموظفون الجدد.',
    ],
    [
      'en',
      'Employees of these departments are listed on the crew roster, whatever their job title; the crew board and the standing crew offer only those marked «Captain» or «Specialist» there. Each department counts in every branch that has it. When none is chosen, the roster keeps only people already on it, and new hires do not appear.',
    ],
  ] as const)('the System settings description, %s', (locale, words) => {
    expect(
      translate(locale, 'systemAdmin.settings.descriptions.operations.crewDepartmentIds'),
    ).toBe(words);
  });
});

// §20 — a pool empty because nobody on the roster is ticked for it says so, and where to tick.
describe('the pools say who they hold (§20)', () => {
  it.each([
    [
      'ar',
      'لا يظهر بين القادة إلا مَن عُلِّم «قائد» في «كشف الأطقم»، ولا يوجد أحد كذلك بعد.',
      'لا يظهر بين الأخصائيين إلا مَن عُلِّم «أخصائي» دون «قائد» في «كشف الأطقم»، ولا يوجد أحد كذلك بعد.',
      'علِّم الأخصائيين',
    ],
    [
      'en',
      'Only those marked «Captain» on the crew roster are listed among the captains, and nobody is marked so yet.',
      'Only those marked «Specialist» without «Captain» on the crew roster are listed among the specialists, and nobody is marked so yet.',
      'Mark the specialists',
    ],
  ] as const)('%s', (locale, captains, specialists, link) => {
    expect(translate(locale, 'operations.crew.pools.noCaptainsFlagged')).toBe(captains);
    expect(translate(locale, 'operations.crew.pools.noSpecialistsFlagged')).toBe(specialists);
    expect(translate(locale, 'operations.crew.pools.flagSpecialists')).toBe(link);
  });

  // Code review of §20, finding 4: a held seat of somebody ticked neither is not told to move to a
  // specialist's slot (the save refuses that too) — his own words; a captain-only keeps his.
  it.each([
    [
      'ar',
      'غير مُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم» — بقي في هذه الخانة من قبل. أخرِجه، أو علِّمه في الكشف.',
      'غير مُعلَّم «قائد» — بقي في هذه الخانة من قبل هذه القاعدة. أخرِجه، أو انقله إلى خانة أخصائي.',
    ],
    [
      'en',
      'Marked neither «Captain» nor «Specialist» on the crew roster — kept in this slot from before. Take them out, or mark them on the roster.',
      'Not ticked «Captain» — kept in this slot from before the rule. Take them out, or move them to a specialist’s slot.',
    ],
  ] as const)('the held seat’s words, %s', (locale, unmarked, specialistOnly) => {
    expect(translate(locale, 'operations.crewPlan.wrongSlot.held.noRole')).toBe(unmarked);
    expect(translate(locale, 'operations.crewPlan.wrongSlot.held.notCaptain')).toBe(specialistOnly);
  });

  // Somebody ticked neither, newly put in a specialist's slot, is refused as «not a specialist» —
  // words true of him and of a captain-only alike.
  it.each([
    ['ar', 'N ليس أخصائيًا — أخرِجه من خانة الأخصائي في هذا الصف.'],
    ['en', 'N is not a specialist — take them out of the specialist’s slot on this row.'],
  ] as const)('the refusal of a specialist’s slot, %s', (locale, words) => {
    expect(translate(locale, 'operations.crewPlan.refused.notSpecialist', { name: 'N' })).toBe(
      words,
    );
  });

  it.each([
    [
      'ar',
      'عُيِّن أحدهم في خانة لا تناسبه — قائد في خانة أخصائي، أو أخصائي في خانة القائد، أو مَن لم يُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم».',
    ],
    [
      'en',
      'Somebody is in a slot that is not their role’s — a captain in a specialist’s slot, a specialist in the captain’s, or somebody marked neither «Captain» nor «Specialist» on the crew roster.',
    ],
  ] as const)('the save’s refusal words, %s', (locale, words) => {
    const failure = new ApiError('OPERATIONS_CREW_MEMBER_WRONG_SLOT', 'x', 422);
    expect(errorMessage(failure, locale)).toBe(words);
  });
});

// §19 (2026-12-06) — the owner: «مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز يجيب على طول». A
// crew screen opens on the context's default, so no line asks for a branch while one is offered:
// the two lines that did are gone from both catalogs.
describe('no crew screen asks for a branch (§19)', () => {
  it.each(['ar', 'en'] as const)('%s', (locale) => {
    for (const key of ['operations.crewPlan.branchChoose', 'operations.crewBranch.choose']) {
      expect(translate(locale, key), key).toBe(key);
    }
  });
});
