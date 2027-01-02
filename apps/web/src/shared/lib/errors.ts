// Turn a thrown value into a user-facing message. Server error messages are already
// human-readable; we override the common codes with friendlier bilingual copy and fall back
// to the server message, then to a generic string. Kept React-free so the global Query/Mutation
// error handler (outside the component tree) can use it via the store's current locale.
import {
  ErrorCodes,
  HIRING_PAPER_SETTING_PLACEHOLDERS,
  PERMISSION_NAME_AR,
  PERMISSION_NAME_EN,
  type Locale,
} from '@ecms/contracts';
import { ApiError, unansweredAs } from './api-client';

const FRIENDLY: Record<Locale, Record<string, string>> = {
  en: {
    // P-ORG-3 — the org chart and job places (org-chart-design.md §5.5).
    ORG_UNIT_NOT_EDITABLE:
      'This unit cannot be edited here: it is not linked to the company list, or is stopped in it.',
    ORG_SECTION_NAME_TAKEN: 'This department already has a section with this name.',
    BRANCH_WITHOUT_DEPARTMENT:
      'In one of the ticked branches the department does not exist, or is not linked to the company list.',
    JOB_PLACE_NOT_ALLOWED:
      'The job cannot be placed here: the job or the section is stopped, or the section is not in this department.',
    JOB_PLACE_HAS_REPORTS:
      'Other jobs report to this one here. Change who they report to, then remove it from this place.',
    REPORTS_DECISION_REQUIRED:
      'Other employees report to this employee alone. Choose what happens to them.',
    REPORTING_TARGET_INVALID:
      'This job cannot be chosen: it is stopped, no longer in this place, or is the job itself.',
    REPORTING_LOOP: 'These jobs would report to one another in a circle. Choose another job.',
    REPORTING_SELF_APPOINTMENT:
      'This would make you the manager of other employees. Somebody else with this permission must set it.',
    REPORTING_MANAGER_NOT_SERVING:
      'This employee cannot be chosen as a manager: they are suspended, or no longer work here.',
    ORG_CATALOG_ENTRY_IN_USE: 'Jobs are placed in this entry, so it cannot be deleted.',
    APPLICANT_ALREADY_ACTIVE: 'This person has another application in progress.',
    VALIDATION_FAILED: 'Some fields need your attention.',
    FORBIDDEN: 'You do not have permission to do that.',
    NOT_FOUND: 'That item could not be found.',
    CONFLICT: 'That action conflicts with the current state.',
    STALE_DOCUMENT: 'This record changed since you loaded it — please refresh and try again.',
    // A contract refused for a required value left empty — on the draft; the company's facts on
    // the hiring papers are worded apart (`missingCompanyFacts`).
    CONTRACT_VARIABLES_MISSING:
      'The contract cannot be generated: required values are missing. Complete them with «Edit», then generate again.',
    BUSINESS_RULE: 'That action is not allowed right now.',
    // An accident's transfer from other cars, refused inside the save (nothing written). The
    // form words both with their figures (`details`); these are the same refusals without them.
    FLEET_ACCIDENT_TRANSFER_SHORT:
      'The selected cars no longer have enough left for this amount — their figures changed since they were shown.',
    FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT:
      'The amount taken is more than this accident’s negative remaining.',
    // The shipments history refuses a range holding too many shipments rather than cutting it
    // short; the page says so in place, and this is the same refusal for a background refetch.
    OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE:
      'This range holds too many shipments to show at once — narrow the dates.',
    // A shipment's dates have a floor: «مينفعش لما يجى يضيف شحنه يختار تاريخ فات», and on an edit
    // «ميقدرش يحدد يوم قبل يوم اللى كانت عليه الشحنة». The shipment form words both itself
    // (`operations.shipment.errors.*`); these are the same refusals anywhere else they surface.
    OPERATIONS_SHIPMENT_DATE_IN_PAST:
      'A shipment cannot be dated on a day that has passed — choose today or a later day.',
    OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL:
      'A shipment’s date cannot move earlier than the day it was on — keep it, or choose a later day.',
    // «تاريخ التسليم تانى يوم الاستلام افتراضى وممكن يغير»: a محصنة may be delivered the day it is
    // collected or later, never before. The shipment form words it on its own box too.
    OPERATIONS_SHIPMENT_DELIVERY_BEFORE_COLLECTION:
      'The delivery date cannot come before the collection date — choose the same day or a later one.',
    // «اعملى ايقون اقدر اجيب منه اللى اتمسح»: a restore of a shipment someone else already brought
    // back. Nothing is lost — it is on its day again — and the deleted list refreshes behind it.
    OPERATIONS_SHIPMENT_NOT_DELETED:
      'This shipment is no longer deleted — it is already back on its day.',
    // Round 10, the secured shipment's acts. «الشاشه بتاعت استلام الخزينة لما تعمل صح ميقدر حد من
    // القادة او العمليات او الخزنه يعدل عليها»: once the vault has received it, an edit, a delete, a
    // receipt photo or a pickup undo is refused — the screens offer none of them, so these reach a
    // reader whose screen was read before the vault's ✓ (or a colleague's ✓, for the pickup).
    OPERATIONS_SECURED_LOCKED:
      'The vault has received this secured shipment — it can no longer be changed.',
    // Since Round 13 the vault receives without a pickup («والخزنه تستلم عادي»), so this reaches only
    // the desk's undo of a pickup ✓ that is no longer there — a colleague's undo got there first.
    OPERATIONS_SECURED_NOT_PICKED_UP:
      'There is no confirmed pickup on this secured shipment to take back — nobody has confirmed collecting it from the bank.',
    OPERATIONS_SECURED_ALREADY_PICKED_UP:
      'The pickup of this secured shipment is already confirmed — by its captain or by Operations.',
    // A cancelled receipt asked for a shipment no longer in the vault (dispatched since, or never in).
    OPERATIONS_SECURED_NOT_IN_VAULT:
      'This secured shipment is not in the vault — its receipt can no longer be cancelled.',
    // Round 33 B — «الشحنات المسلَّمة»'s ✓ and its undo. The dialog marks its own boxes; these are
    // the same refusals wherever else they surface (a row that moved under the screen).
    OPERATIONS_SHIPMENT_NOT_DELIVERED:
      'This shipment has not reached its bank yet — it can be confirmed once it is delivered.',
    OPERATIONS_DELIVERY_ALREADY_CONFIRMED: 'This delivery is already confirmed.',
    OPERATIONS_DELIVERY_NOT_CONFIRMED:
      'This delivery is not confirmed any more — there is nothing to undo.',
    OPERATIONS_DELIVERY_RECEIPT_NUMBER_REQUIRED:
      'Enter the receipt number to confirm the delivery.',
    OPERATIONS_DELIVERY_RECEIPT_NUMBER_TOO_LONG: 'The receipt number is too long.',
    OPERATIONS_DELIVERY_BILLED_SIDE_REQUIRED:
      'Choose the bank billed for moving the shipment — “From” or “To”.',
    // Round 33 critic — the edit form, on a shipment whose delivery is confirmed with its receipt:
    // its two branches are what the bank billed was chosen between.
    OPERATIONS_DELIVERY_CONFIRMED_BRANCH_LOCKED:
      'This delivery is confirmed with its receipt, and the bank billed was chosen between its two branches. Undo the confirmation on “Delivered shipments” first, then change “From branch” or “To branch”.',
    // Round 21b — «لو موجوده عندنا لا ك محصنة يبقى مينفعش ولو دخلت وخرجت واتكرر يبقى عادى»: a seal the
    // vault still holds on another محصنة. The receive form marks the seal and names that محصنة
    // itself; these are the same refusal wherever else it surfaces.
    OPERATIONS_SEAL_HELD_IN_VAULT:
      'A seal in this receipt is still in the vault on another secured shipment — it can be received again only once that shipment has left the vault.',
    // «صرف الخزينة» (Round 10): a delivery crew is planned on the shipment's own delivery day, and a
    // release takes the shipments a vehicle was assigned. The screen offers only what fits; these
    // reach a reader whose crew plan or list changed under the open dialog.
    OPERATIONS_CREW_DAY_MISMATCH:
      'That crew is not planned on this shipment’s delivery day — choose one of that day’s crews.',
    OPERATIONS_CREW_CAPTAIN_MISMATCH: 'That captain is no longer on the chosen vehicle’s crew.',
    OPERATIONS_DELIVERY_LEG_REQUIRED:
      'A shipment has no delivery crew yet — assign its crew before releasing it.',
    // «توزيع المحصنات» (Round 12): the save is all or nothing, and each refusal names the shipment
    // (the screen marks its card). These reach a desk whose screen was read before a colleague, the
    // vault or the captain acted — or that was left open past midnight.
    OPERATIONS_DISTRIBUTION_DAY_IN_PAST:
      'That day has passed — its vans have left, and its record is view only. Distribute today or a later day.',
    OPERATIONS_DISTRIBUTION_ALREADY_DISPATCHED:
      'A secured shipment on this screen has already left the vault — it can no longer be placed on a van.',
    OPERATIONS_DISTRIBUTION_NOT_ON_DAY:
      'A secured shipment is not due on this day — it cannot be placed on this day’s vans.',
    OPERATIONS_DISTRIBUTION_LEG_STARTED:
      'Its captain has already started this delivery in the app — it can no longer be moved or taken off his van.',
    // Round 25 — only a row of the «محصنة» type takes a محصنة.
    OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED:
      'That row is not of the secured type — it takes no new secured shipment. Choose a secured row.',
    // «تسليم المحصنات» (Round 17): the server refuses a handover of any van but today's. The screen
    // offers «تسليم» on today's vans only, so this reaches a page left open from another day — or
    // past midnight — and says the same rule the screen does.
    OPERATIONS_DISPATCH_NOT_TODAY:
      'A van is handed over only on the day it goes out — this van is not one of today’s.',
    // «لوحة التشغيلة» (Round 20): a save gave a row a type archived on the reference screen since it
    // was picked, or a direction no area answers («لازم اختار من الاتجاهات اللى موجوده»). The board
    // marks the row the refusal names (`planRefusal`); these are the words said with it. Round 28
    // retired the direction's refusal («عاوز الاتجاه اقدر اكتبه بايدى»): no server sends it now, and
    // its words stay only for an older server, said without marking a row.
    OPERATIONS_UNKNOWN_SHIFT_TYPE:
      'A row was given a shift type that is no longer active on the reference screen — choose another type on the marked row.',
    OPERATIONS_DIRECTION_NOT_AN_AREA:
      'A direction is not one of the areas on the reference screen — this server still refuses a direction typed by hand.',
    // Round 22 — «لو القائد غايب … مقدرش احطه على العربيه»: somebody attendance has absent or on
    // leave that day was put on a row. The board names him on the marked row (`planRefusal`).
    OPERATIONS_CREW_MEMBER_ABSENT: 'Somebody on a row is absent or on leave on this day.',
    // Round 23 — «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى»: somebody was
    // newly put in a slot his role does not fit. The board names him on the marked row.
    // §20 (docs/12-planning/atm-crew-board.md): or somebody marked neither «قائد» nor «أخصائي».
    OPERATIONS_CREW_MEMBER_WRONG_SLOT:
      'Somebody is in a slot that is not their role’s — a captain in a specialist’s slot, a specialist in the captain’s, or somebody marked neither «Captain» nor «Specialist» on the crew roster.',
    // Round 24 — «مكان بدون سيارة … يجيب كل السيارات اللى مش عليها طاقم واقدر اختار منهم»: a row was
    // given a vehicle the save cannot take, or a row holding محصنات was deleted.
    OPERATIONS_CREW_VEHICLE_NOT_ACTIVE:
      'The vehicle given to the marked row is not in service in Fleet — choose another.',
    OPERATIONS_CREW_VEHICLE_IN_WORKSHOP:
      'The vehicle given to the marked row is in the workshop on this day — choose another.',
    // The board per branch (docs/12-planning/atm-crew-board.md §7.6, App. A.1): a van that is not
    // cash or is another branch's, somebody this branch's board may not seat, and a save from a page
    // opened before «الفرع» — which names no branch.
    OPERATIONS_CREW_VEHICLE_NOT_CASH: 'The vehicle is not a cash-transfer vehicle.',
    OPERATIONS_CREW_VEHICLE_OTHER_BRANCH: 'The vehicle belongs to another branch.',
    OPERATIONS_CREW_MEMBER_NOT_OFFERED:
      "One of the people cannot be assigned on this branch's crew board.",
    OPERATIONS_CREW_BRANCH_REQUIRED: 'Refresh the page, choose the branch, then save again.',
    // S8 (docs/12-planning/atm-crew-board.md §16): an ATM van or person on any cash-transfer crew
    // save — the board, the standing crew, «كشف الأطقم»'s flag write.
    OPERATIONS_CREW_VEHICLE_ATM:
      'The vehicle is an ATM vehicle and cannot be on a cash-transfer crew.',
    OPERATIONS_CREW_MEMBER_ATM: 'The employee is ATM staff and cannot be on a cash-transfer crew.',
    // §17 (docs/12-planning/atm-crew-board.md): a crew row from a branch the caller's crew
    // permission does not reach — the three screens that pick a crew offer one branch's.
    OPERATIONS_CREW_ROW_OUT_OF_REACH:
      'The chosen crew is of a branch your crew permission does not reach — choose one of your branch’s crews.',
    OPERATIONS_CREW_VEHICLE_TAKEN:
      'The vehicle given to the marked row already has another crew on this day — choose another.',
    OPERATIONS_CREW_ROW_HAS_SHIPMENTS:
      'A deleted row carries secured shipments. While they are in the vault, take them off it on «Secured distribution» first; once they have left the vault the row stays — it can be emptied, or given a vehicle.',
    // Round 32 — a past day is the board's record, view only: its save is refused. The board draws
    // no act on one; this reaches a board left open past midnight, or an older screen.
    OPERATIONS_CREW_DAY_IN_PAST:
      'That day has passed — its board is a record, view only. Plan today or a later day.',
    ATM_MAIL_POLL_BUSY:
      'A reading of the mailbox is already running — its result appears under «Last reading» in a moment.',
    // «فحص الآن» on «البرمجيات والإصدارات» while a check is waiting or running: the page follows that
    // check and shows its result, so the refusal promises exactly that.
    SOFTWARE_STACK_CHECK_BUSY: 'A check is already running — its result appears here in a moment.',
    // The scheduled task is paused: the operator turned the check off, so the refusal says where.
    SOFTWARE_STACK_CHECK_PAUSED:
      'The software check is paused in the scheduled tasks. It runs again once the task is resumed.',
    // «عداد الطابعة» (IT consumables, 2026-11-19): a toner goes onto a printer with its counter. The
    // issue and «تعديل الجهاز» word each on the line's own field, with the figures (`details`);
    // these are the same refusals without them, wherever else they surface.
    IT_CONSUMABLE_COUNTER_REQUIRED:
      'This item takes the printer’s counter: name the printer it goes into and its counter reading, one cartridge a line.',
    IT_CONSUMABLE_COUNTER_BELOW_PREVIOUS:
      'The counter reading must be higher than the last reading recorded for this printer — if its counter was reset, tick «The printer’s counter was reset».',
    IT_CONSUMABLE_COUNTER_ABOVE_NEXT:
      'This reading is dated before a later reading of the same printer, so it must be lower than that one.',
    // «مهمات الموظفين» (FR-23, it-employee-tasks-design.md §7.1, §13.1) — the 14 refusals of a task.
    IT_EMPLOYEE_TASK_NOT_ASSIGNEE:
      'You are not assigned to this task, so you have no step of your own to report on it.',
    IT_EMPLOYEE_TASK_NOT_MANAGER:
      'Only the person who gave this task, or a manager whose reach covers every assignee, can do this.',
    IT_EMPLOYEE_TASK_NOT_PARTICIPANT:
      'Only the person who gave the task, its assignees and its managers can comment on it.',
    IT_EMPLOYEE_TASK_NOT_UPLOADER:
      'Images are added only by whoever wrote the post or the comment, within 30 minutes of posting. While the task is open, an image is removed by whoever added it or by a manager of the task; once the task is closed, only a manager removes it.',
    IT_EMPLOYEE_TASK_OUT_OF_SCOPE:
      'Someone chosen is outside the people your permission lets you give tasks to.',
    IT_EMPLOYEE_TASK_CLOSED:
      'This task is closed — it was confirmed or cancelled — so it can no longer change.',
    IT_EMPLOYEE_TASK_NOT_AWAITING:
      'Not every assignee has finished yet — the task is confirmed or returned only once they all have.',
    IT_EMPLOYEE_TASK_SELF_ASSIGN:
      'Only the person who gave this task may add themselves to it — take yourself off the assignees.',
    IT_EMPLOYEE_TASK_NOT_ASSIGNABLE:
      'Someone chosen cannot be given tasks: their account is not an active employee login, or cannot open employee tasks.',
    IT_EMPLOYEE_TASK_NOT_IT_STAFF:
      'Someone chosen is not IT staff: tasks are given only to current employees of the departments chosen in «Help desk technicians» in the help desk settings.',
    IT_EMPLOYEE_TASK_NOTE_REQUIRED: 'Say why the task is postponed, then try again.',
    IT_EMPLOYEE_TASK_UPLOAD_WINDOW:
      'Images are added only within 30 minutes of posting — add a later image in a new comment.',
    IT_EMPLOYEE_TASK_TOO_MANY_FILES:
      'No more images fit: a task takes up to 10 and a comment up to 6.',
    IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN:
      'The program chosen is no longer active in the software register — choose another.',
    // Administrative Affairs — the master data's refusals (administration-module-design-flows.md
    // §5.15). Each dialog also words the field a refusal names beside that field, from its
    // `details`; these are the refusals themselves, wherever they surface.
    ADMINISTRATION_DUPLICATE:
      'Another record, active or retired, already has this name, code or barcode — a retired one is brought back, not added again.',
    ADMINISTRATION_CATEGORY_PARENT_INVALID:
      'This category cannot go under that parent: categories have two levels, and a category with subcategories stays at the top.',
    ADMINISTRATION_STOCK_LEVELS_ORDER:
      'The stock levels are out of order: where set, minimum ≤ reorder point ≤ maximum.',
    // An item's unit or category, one of a supplier's categories (P1b.1), a purchase request line's
    // item (P2.W1), an RFQ's supplier (P3.2), or where an order's line is delivered (P4.4): said of
    // whatever the record names, never of one kind.
    ADMINISTRATION_REFERENCE_INACTIVE:
      'A unit, category, item, supplier or warehouse chosen is retired, so no record can be given it anew — choose an active one.',
    ADMINISTRATION_SUBCATEGORY_REQUIRED:
      'The category chosen has subcategories — file the item under one of them.',
    // A warehouse's keeper, or a purchase request's requester (P2.W1): said of whoever the record
    // names; each screen words its own field beside it.
    ADMINISTRATION_EMPLOYEE_EXITED:
      'The employee named here has left the company, so this cannot be done for them.',
    ADMINISTRATION_DEACTIVATION_BLOCKED:
      'This warehouse cannot be retired while it holds stock or a document not yet ended names it.',
    ADMINISTRATION_ATTACHMENT_LIMIT:
      'This list already holds 20 documents, as many as it takes — remove one before adding another.',
    // The documents' refusals (P2.2): a sentence per code, which the request screens refine per
    // detail (P2.W1, `modules/administration/lib/refusals.ts`).
    ADMINISTRATION_INVALID_TRANSITION:
      'The document’s status no longer allows this — reload it to see where it stands now.',
    ADMINISTRATION_TRANSITION_BLOCKED:
      'This cannot be done as the document stands — a rule of the document refuses it.',
    ADMINISTRATION_ITEM_UNIT_LOCKED:
      'This item’s unit cannot change: a purchase request, a request for quotation, a purchase order or a material request already names it in that unit, or stock of it has moved.',
    ADMINISTRATION_ITEM_KIND_LOCKED:
      'Stock of this item has moved, so it cannot change between a stock item and a non-stock one.',
    // What a posting refuses of a store's stock (P5.1), and an opening balance's save of an item that
    // has moved (P5.4): said of any document that moves it, each a receipt, a return, an opening balance
    // or an adjustment. The screens name the lines.
    ADMINISTRATION_INSUFFICIENT_STOCK:
      'This takes more of an item than the warehouse holds, so nothing was posted.',
    ADMINISTRATION_OPENING_BALANCE_NOT_FIRST:
      'An opening balance is an item’s first movement in a warehouse, and an item here has already moved in this one — put its stock right with an adjustment.',
    ADMINISTRATION_ITEM_INACTIVE:
      'An item on this document has been retired, so none of it can come into the warehouse — bring the item back first.',
    ADMINISTRATION_WAREHOUSE_INACTIVE:
      'This warehouse has been retired, so nothing can move in it — bring it back first.',
    ADMINISTRATION_ITEM_UNIT_CHANGED:
      'An item’s unit has changed since its quantity was written, so the quantity no longer holds and nothing was saved or posted — write it again in the unit the item has now. If the document awaits approval, return it for amendment first.',
    ADMINISTRATION_STOCK_ROW_NOT_READY:
      'The warehouse’s record of an item here was not ready yet, so nothing was posted — try again.',
    // The approval chain's refusals (P2.3): the request screens name each detail's remedy (P2.W1). An
    // order's chain is its value band's, and more than its writer may not decide it (P4.5); an
    // adjustment's its store's department's, else its branch's, else the company's (P5.3b).
    ADMINISTRATION_APPROVAL_CHAIN_MISSING:
      'Nobody can approve this document now: no approval chain applies to its department, its branch or its value band, or nobody who may decide it holds the step it would wait on.',
    ADMINISTRATION_APPROVAL_NOT_PENDING:
      'This document is no longer awaiting a decision — reload it to see where it stands now.',
    ADMINISTRATION_APPROVAL_NOT_YOUR_STEP:
      'You stand on no approval step this document waits on, and no override of yours reaches it.',
    // The decision's refusals (P2.4): a rejection's reason, and the separation of duties.
    ADMINISTRATION_REASON_REQUIRED: 'This needs a reason — write why, then try again.',
    ADMINISTRATION_SEPARATION_OF_DUTIES:
      'You cannot do this on this document: you raised or submitted it, have already decided another of its approval steps in this round, chose the offer this purchase order was written from, wrote or edited the opening balance to be posted, or approved the purchase order whose goods receipt is to be posted.',
    // Compliance and Risks — the files page's refusals (compliance-files-design.md §8).
    COMPLIANCE_FOLDER_NAME_TAKEN: 'Another folder already has this name — choose a different one.',
    COMPLIANCE_VIEWER_INVALID:
      'A folder is shared only with people who work for the company — someone chosen has left.',
    COMPLIANCE_FILE_CONTENT_MISMATCH:
      'This file is not what its name says — a renamed picture, perhaps. Save it as a real PDF, Word or Excel file and try again.',
    COMPLIANCE_ENTRY_DUPLICATE:
      'This row is already in the list — search for its name and correct it there.',
    COMPLIANCE_IMPORT_UNREADABLE:
      'This workbook could not be read as the negative lists. It must be an .xlsx file whose sheets carry the lists’ headings (download the empty form to see them), with no more than 20,000 rows in a sheet.',
    // Marketing and Contracts (marketing-module-design.md §12.1).
    MARKETING_DUPLICATE:
      'Another row, active or retired, already has this name — bring that one back, or choose another name.',
    MARKETING_LINK_TAKEN: 'This name already belongs to another client.',
    MARKETING_LIMIT_REACHED:
      'This list already holds as many as it takes — remove one before adding another.',
    MARKETING_RETIRED_REFERENCE:
      'Something chosen here has been retired since — choose an active one in its place.',
    MARKETING_SOURCE_ROW_UNKNOWN:
      'A name or a branch chosen is no longer in its own list — reload the page and choose again.',
    MARKETING_SOURCE_UNAVAILABLE:
      'The list this comes from is not answering now, so nothing was saved — try again in a moment.',
    MARKETING_INVALID_TRANSITION:
      'This is no longer possible in the document’s present state — reload the page to see it as it is now.',
    MARKETING_DATES_INVALID:
      'One of the dates does not fit the contract — check the start, the end and the signing day.',
    MARKETING_PRICE_TABLE_INVALID:
      'The price table is not complete — correct the lines it names, then try again.',
    MARKETING_PRICE_TABLE_OUTDATED:
      'Newer prices came into force after these were copied — copy the prices again, then go on.',
    MARKETING_PERIOD_TAKEN:
      'Another contract of this client covers the same service in the same period.',
    MARKETING_APPROVAL_CHAIN_MISSING:
      'Nobody can approve this yet — ask the system administrator to complete the approval steps and who stands on them.',
    MARKETING_APPROVAL_REFUSED:
      'You cannot decide this document: whoever submitted it, or already decided another step, may not decide it.',
    MARKETING_REGISTRATION_CLOSED:
      'This signing day may not be registered without approval — submit the document for approval instead.',
    // Status officers — an officer's refusals (attendance-status-officers-design.md §4.5), in the
    // words of §4.10. Worded once here: the officer's dialog shows them in its alert box, and so
    // does any other surface they reach.
    STATUS_OFFICER_NOT_ELIGIBLE:
      'Your login is not linked to a serving employee, so you cannot set statuses.',
    STATUS_OFFICER_NOT_COVERED: 'You do not set the status of this employee.',
    STATUS_OFFICER_GROUP_NOT_YOURS: 'This group is not one of yours.',
    STATUS_OFFICER_OWN_DAY: 'You cannot set the status of your own day.',
    STATUS_OFFICER_DAY_OUT_OF_RANGE: 'This day is outside the period you can settle.',
    STATUS_OFFICER_DAY_FROZEN: 'This day was frozen for payroll.',
    STATUS_OFFICER_DAY_SETTLED: 'This day already has a status.',
    HOLIDAY_DATE_TAKEN: 'There is already a public holiday on this date.',
    LEAVE_PLAN_DAY_CLOSED:
      'Some of the days can no longer be proposed, and were removed. Review the proposal, then save it.',
    LEAVE_PLAN_OVER_BALANCE: 'The proposed days are more than you have left.',
    STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW:
      'Leave cannot be recorded for this day: it is further back than you may decide alone.',
    STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED: 'This leave type cannot be recorded here.',
    RATE_LIMITED: 'Too many requests — please slow down.',
    // The server's own sentence names the file category's internal key («…for category
    // administration-supplier-documents»), so no reader is ever shown it.
    FILE_TYPE_NOT_ALLOWED: 'This kind of file is not accepted here.',
    FILE_TOO_LARGE: 'That file is too large.',
    PAYLOAD_TOO_LARGE: 'What was sent is too large to save at once.',
    FILE_BLOCKED: 'The virus scanner blocked this file.',
    FILE_SCAN_PENDING: 'This file is still being scanned for viruses — try again in a moment.',
    // The 500 code. Without it a server fault fell through to the server's own
    // untranslated `Unexpected error`, which is what an Arabic user then read.
    INTERNAL: 'The server could not complete that request.',
    // 503: the database stopped a read at the api's ceiling (MONGO_QUERY_TIME_LIMIT_MS). Not
    // retried by itself (query-client.ts): the same read would run as long again.
    QUERY_TIMEOUT: 'This took too long to load. Narrow the search or the period and try again.',
    AUTH_TOKEN_EXPIRED: 'Your session expired — please sign in again.',
    AUTH_TOKEN_INVALID: 'Your session is no longer valid — please sign in again.',
    UNAUTHENTICATED: 'Your session has ended — please sign in again.',
    AUTH_SESSION_REVOKED: 'This session was signed out — please sign in again.',
    // ADR-043 — turning offline use on for a phone, refused. The reviewed wording is offline-mode
    // design §3.14's, held here; the enrolment card (S3a) shows these same strings.
    // The attendance card's fingerprint was answered too late, or twice.
    MOBILE_PUNCH_CHALLENGE_EXPIRED: 'The time to confirm has passed. Please try again.',
    AUTH_OFFLINE_DISABLED: 'Offline use is turned off in the company’s settings.',
    AUTH_OFFLINE_NOT_ELIGIBLE: 'This account cannot use the app offline.',
    AUTH_OFFLINE_CREDENTIAL_UNKNOWN:
      'This fingerprint sign-in device is not registered to your account. Add it on the Security page, then try again.',
    NETWORK: 'Network error — please check your connection.',
    // ADR-044: an action sent with no network fails at once and is never sent later; this says
    // which (offline-mode design §3.14, `actionNeedsConnection`). Held here, not in i18n.ts, because
    // the global toast that words it runs outside React. Only for a request that never left.
    OFFLINE: 'This action needs an internet connection.',
    // ADR-044 decision 2: a write that left and got no answer may have been done. Never «not done».
    OUTCOME_UNKNOWN:
      'The connection was lost before the server answered, so this may already have been done. Please check before trying again.',
    UNKNOWN: 'Something went wrong. Please try again.',
  },
  ar: {
    // P-ORG-3 — شجرة الهيكل التنظيمي ومكان الوظيفة.
    ORG_UNIT_NOT_EDITABLE:
      'لا يمكن تعديل هذه الإدارة أو هذا القسم من هنا: غير مربوط بقائمة الشركة أو موقوف فيها.',
    ORG_SECTION_NAME_TAKEN: 'يوجد قسم بهذا الاسم في هذه الإدارة.',
    BRANCH_WITHOUT_DEPARTMENT:
      'الإدارة غير موجودة أو غير مربوطة بقائمة الشركة في أحد الفروع المحددة.',
    JOB_PLACE_NOT_ALLOWED:
      'لا يمكن وضع الوظيفة في هذا المكان: الوظيفة أو القسم موقوف، أو القسم لا يتبع هذه الإدارة.',
    JOB_PLACE_HAS_REPORTS:
      'توجد وظائف أخرى تتبع هذه الوظيفة هنا. غيّر تبعيتها أولًا ثم أزِل الوظيفة من هذا المكان.',
    REPORTS_DECISION_REQUIRED: 'يتبع هذا الموظفَ وحده موظفون آخرون. اختر ما الذي يحدث لتبعيتهم.',
    REPORTING_TARGET_INVALID:
      'لا يمكن اختيار هذه الوظيفة: هي موقوفة، أو لم تعد في هذا المكان، أو هي الوظيفة نفسها.',
    REPORTING_LOOP: 'بهذا الاختيار تتبع الوظائف بعضها بعضًا في دائرة. اختر وظيفة أخرى.',
    REPORTING_SELF_APPOINTMENT:
      'هذا الاختيار يجعلك مديرًا لموظفين آخرين. يجب أن يحدده شخص آخر لديه هذه الصلاحية.',
    REPORTING_MANAGER_NOT_SERVING:
      'لا يمكن اختيار هذا الموظف مديرًا: هو موقوف عن العمل، أو لم يعد من العاملين بالشركة.',
    ORG_CATALOG_ENTRY_IN_USE: 'توجد وظائف موضوعة في هذا البند، فلا يمكن حذفه.',
    APPLICANT_ALREADY_ACTIVE: 'يوجد طلب توظيف آخر جارٍ لنفس الشخص.',
    VALIDATION_FAILED: 'بعض الحقول تحتاج إلى مراجعة.',
    FORBIDDEN: 'ليس لديك صلاحية للقيام بذلك.',
    NOT_FOUND: 'تعذّر العثور على هذا العنصر.',
    CONFLICT: 'هذا الإجراء يتعارض مع الحالة الحالية.',
    STALE_DOCUMENT: 'تم تعديل هذا السجل بعد تحميله — يُرجى التحديث والمحاولة مجددًا.',
    CONTRACT_VARIABLES_MISSING:
      'تعذّر توليد العقد: توجد قيم إلزامية ناقصة. أكملها من «تعديل» ثم أعد التوليد.',
    BUSINESS_RULE: 'هذا الإجراء غير مسموح حاليًا.',
    FLEET_ACCIDENT_TRANSFER_SHORT:
      'لم يعد في السيارات المحددة ما يكفي لهذا المبلغ، فقد تغيّرت أرقامها منذ عرضها.',
    FLEET_ACCIDENT_TRANSFER_OVER_DEFICIT: 'المبلغ المأخوذ أكبر من سالب هذا الحادث.',
    OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE:
      'هذه المدة تضم شحنات أكثر مما يمكن عرضه مرة واحدة — يُرجى تضييق التاريخ.',
    OPERATIONS_SHIPMENT_DATE_IN_PAST:
      'لا يمكن تسجيل الشحنة بتاريخ يوم مضى — اختر اليوم أو يومًا بعده.',
    OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL:
      'لا يمكن تقديم تاريخ الشحنة عن اليوم الذي كانت عليه — أبقِه كما هو أو اختر يومًا بعده.',
    OPERATIONS_SHIPMENT_DELIVERY_BEFORE_COLLECTION:
      'لا يمكن أن يسبق تاريخ التسليم تاريخ الاستلام — اختر اليوم نفسه أو يومًا بعده.',
    OPERATIONS_SHIPMENT_NOT_DELETED: 'هذه الشحنة لم تعد محذوفة — فقد عادت إلى يومها بالفعل.',
    OPERATIONS_SECURED_LOCKED: 'استلمت الخزينة هذه المحصنة، فلم يعد تغييرها ممكنًا.',
    OPERATIONS_SECURED_NOT_PICKED_UP:
      'لا يوجد تأكيد استلام لهذه المحصنة لإلغائه — لم يؤكد أحد استلامها من البنك.',
    OPERATIONS_SECURED_ALREADY_PICKED_UP:
      'استلام هذه المحصنة مؤكَّد بالفعل — من قائدها أو من العمليات.',
    OPERATIONS_SECURED_NOT_IN_VAULT: 'هذه المحصنة ليست بالخزينة، فلم يعد إلغاء استلامها ممكنًا.',
    OPERATIONS_SHIPMENT_NOT_DELIVERED: 'لم تصل هذه الشحنة إلى بنكها بعد، فلا يمكن تأكيد تسليمها.',
    OPERATIONS_DELIVERY_ALREADY_CONFIRMED: 'هذا التسليم مؤكَّد بالفعل.',
    OPERATIONS_DELIVERY_NOT_CONFIRMED: 'لم يعد هذا التسليم مؤكَّدًا، فلا يوجد ما يُلغى.',
    OPERATIONS_DELIVERY_RECEIPT_NUMBER_REQUIRED: 'أدخل رقم الإيصال لتأكيد التسليم.',
    OPERATIONS_DELIVERY_RECEIPT_NUMBER_TOO_LONG: 'رقم الإيصال أطول من المسموح.',
    OPERATIONS_DELIVERY_BILLED_SIDE_REQUIRED:
      'اختر البنك الذي تُحتسب عليه تكلفة النقل: «من» أو «إلى».',
    OPERATIONS_DELIVERY_CONFIRMED_BRANCH_LOCKED:
      'تسليم هذه الشحنة مؤكَّد بالإيصال، وقد اختير البنك الذي تُحتسب عليه تكلفة النقل من فرعيها. ألغِ التأكيد في «الشحنات المسلَّمة» أولًا، ثم غيِّر «من فرع» أو «إلى فرع».',
    OPERATIONS_SEAL_HELD_IN_VAULT:
      'أحد أختام هذا الاستلام ما زال في الخزينة على محصنة أخرى، ولا يُستلم مجددًا إلا بعد خروجها منها.',
    OPERATIONS_CREW_DAY_MISMATCH:
      'هذا الطاقم ليس مخططًا في يوم تسليم هذه الشحنة — اختر أحد أطقم ذلك اليوم.',
    OPERATIONS_CREW_CAPTAIN_MISMATCH: 'لم يعد هذا القائد ضمن طاقم المركبة المختارة.',
    OPERATIONS_DELIVERY_LEG_REQUIRED: 'إحدى الشحنات بلا طاقم تسليم بعد — عيّن طاقمها قبل صرفها.',
    OPERATIONS_DISTRIBUTION_DAY_IN_PAST:
      'هذا اليوم قد مضى وغادرت سياراته، وسجله للعرض فقط — وزّع على اليوم أو على يوم بعده.',
    OPERATIONS_DISTRIBUTION_ALREADY_DISPATCHED:
      'إحدى المحصنات في هذه الشاشة غادرت الخزينة بالفعل، فلم يعد وضعها على سيارة ممكنًا.',
    OPERATIONS_DISTRIBUTION_NOT_ON_DAY:
      'إحدى المحصنات ليست مستحقة التسليم في هذا اليوم، فلا يمكن وضعها على سيارات هذا اليوم.',
    OPERATIONS_DISTRIBUTION_LEG_STARTED:
      'بدأ قائدها هذا التسليم من التطبيق، فلم يعد نقلها أو إزالتها من سيارته ممكنًا.',
    OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED:
      'هذا الصف ليس من نوع محصنة، فلا يأخذ محصنات جديدة — اختر صفًا من نوع محصنة.',
    OPERATIONS_DISPATCH_NOT_TODAY:
      'التسليم يتم يوم خروج السيارة فقط — هذه السيارة ليست من سيارات اليوم.',
    OPERATIONS_UNKNOWN_SHIFT_TYPE:
      'أُعطي أحد الصفوف نوعًا لم يعد مفعّلًا في البيانات المرجعية — اختر نوعًا آخر في الصف المُعلَّم.',
    OPERATIONS_DIRECTION_NOT_AN_AREA:
      'أحد الاتجاهات ليس من المناطق المسجلة في البيانات المرجعية — ما زال الخادم يرفض الاتجاه المكتوب يدويًا.',
    OPERATIONS_CREW_MEMBER_ABSENT: 'على أحد الصفوف غائب أو من في إجازة في هذا اليوم.',
    OPERATIONS_CREW_MEMBER_WRONG_SLOT:
      'عُيِّن أحدهم في خانة لا تناسبه — قائد في خانة أخصائي، أو أخصائي في خانة القائد، أو مَن لم يُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم».',
    OPERATIONS_CREW_VEHICLE_NOT_ACTIVE:
      'السيارة المعطاة للصف المُعلَّم ليست في الخدمة في الأسطول — اختر سيارة أخرى.',
    OPERATIONS_CREW_VEHICLE_IN_WORKSHOP:
      'السيارة المعطاة للصف المُعلَّم في الصيانة في هذا اليوم — اختر سيارة أخرى.',
    OPERATIONS_CREW_VEHICLE_NOT_CASH: 'السيارة ليست من سيارات نقل الأموال.',
    OPERATIONS_CREW_VEHICLE_OTHER_BRANCH: 'السيارة تتبع فرعًا آخر.',
    OPERATIONS_CREW_MEMBER_NOT_OFFERED: 'أحد الأشخاص لا يُعيَّن على تشغيلة هذا الفرع.',
    OPERATIONS_CREW_BRANCH_REQUIRED: 'حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.',
    OPERATIONS_CREW_VEHICLE_ATM:
      'السيارة من سيارات الصراف الآلي، ولا تُعيَّن على أطقم نقل الأموال.',
    OPERATIONS_CREW_MEMBER_ATM: 'الموظف من موظفي الصراف الآلي، ولا يُعيَّن على أطقم نقل الأموال.',
    OPERATIONS_CREW_ROW_OUT_OF_REACH:
      'الطاقم المختار من فرع لا تصل إليه صلاحيتك على الطواقم — اختر طاقمًا من فرعك.',
    OPERATIONS_CREW_VEHICLE_TAKEN:
      'السيارة المعطاة للصف المُعلَّم عليها طاقم آخر في هذا اليوم — اختر سيارة أخرى.',
    OPERATIONS_CREW_ROW_HAS_SHIPMENTS:
      'على صف محذوف محصنات. ما دامت في الخزينة فأزِلها عنه في «توزيع المحصنات» أولًا؛ وإن كانت قد خرجت من الخزينة فيبقى الصف، ويمكن تفريغه أو إعطاؤه سيارة.',
    OPERATIONS_CREW_DAY_IN_PAST:
      'هذا اليوم قد مضى — لوحته سجل للعرض فقط. خطِّط لليوم أو ليوم لاحق.',
    ATM_MAIL_POLL_BUSY: 'تجري الآن قراءة للبريد — ستظهر نتيجتها في «آخر قراءة» بعد لحظات.',
    SOFTWARE_STACK_CHECK_BUSY: 'يجري فحص الآن — ستظهر نتيجته هنا بعد لحظات.',
    SOFTWARE_STACK_CHECK_PAUSED:
      'فحص البرمجيات متوقف مؤقتًا في المهام المجدولة، ولا يعمل إلا بعد استئناف المهمة.',
    IT_CONSUMABLE_COUNTER_REQUIRED:
      'هذا الصنف يتطلب عداد الطابعة: حدِّد الطابعة التي يُركَّب عليها وقراءة عدادها، حبارة واحدة في كل سطر.',
    IT_CONSUMABLE_COUNTER_BELOW_PREVIOUS:
      'قراءة العداد يجب أن تكون أكبر من آخر قراءة مسجّلة لهذه الطابعة — وإذا صُفِّر عدادها فحدِّد «تم تصفير عداد الطابعة».',
    IT_CONSUMABLE_COUNTER_ABOVE_NEXT:
      'تاريخ هذه القراءة سابق لقراءة لاحقة مسجّلة للطابعة نفسها، فيجب أن تكون أقل منها.',
    IT_EMPLOYEE_TASK_NOT_ASSIGNEE: 'لست مكلَّفًا بهذه المهمة، فلا توجد لك خطوة تسجّلها عليها.',
    IT_EMPLOYEE_TASK_NOT_MANAGER:
      'لا يقوم بهذا الإجراء إلا من أسند المهمة، أو مسؤول تشمل صلاحيته جميع المكلَّفين بها.',
    IT_EMPLOYEE_TASK_NOT_PARTICIPANT:
      'لا يعلّق على المهمة إلا من أسندها والمكلَّفون بها والمسؤولون عنها.',
    IT_EMPLOYEE_TASK_NOT_UPLOADER:
      'لا يضيف الصور إلا كاتب المنشور أو التعليق، وخلال 30 دقيقة من النشر. أما إزالتها فلمن أضافها أو للمسؤول عن المهمة ما دامت المهمة مفتوحة، فإذا أُغلقت فلا يزيلها إلا المسؤول عنها.',
    IT_EMPLOYEE_TASK_OUT_OF_SCOPE: 'بين من اخترتهم من هو خارج نطاق صلاحيتك في إسناد المهام.',
    IT_EMPLOYEE_TASK_CLOSED: 'هذه المهمة مغلقة — فقد أُكِّد إنجازها أو أُلغيت — فلا يمكن تغييرها.',
    IT_EMPLOYEE_TASK_NOT_AWAITING:
      'لم ينهِ جميع المكلَّفين المهمة بعد — ولا تُؤكَّد المهمة أو تُعاد إلا بعد أن ينهوها جميعًا.',
    IT_EMPLOYEE_TASK_SELF_ASSIGN:
      'لا يضيف نفسه إلى المهمة إلا من أسندها — احذف نفسك من المكلَّفين.',
    IT_EMPLOYEE_TASK_NOT_ASSIGNABLE:
      'لا يمكن إسناد مهام إلى أحد من اخترتهم: فحسابه ليس حساب موظف نشطًا، أو لا يملك صلاحية عرض مهمات الموظفين.',
    IT_EMPLOYEE_TASK_NOT_IT_STAFF:
      'بين من اخترتهم من ليس من موظفي تقنية المعلومات: لا تُسنَد المهام إلا إلى الموظفين الحاليين في الإدارات المختارة في «فنيو الدعم الفني» بإعدادات الدعم الفني.',
    IT_EMPLOYEE_TASK_NOTE_REQUIRED: 'اذكر سبب تأجيل المهمة، ثم أعد المحاولة.',
    IT_EMPLOYEE_TASK_UPLOAD_WINDOW:
      'لا تُضاف الصور إلا خلال 30 دقيقة من النشر — أضف الصورة اللاحقة في تعليق جديد.',
    IT_EMPLOYEE_TASK_TOO_MANY_FILES: 'لا مكان لصور أخرى: تتسع المهمة لعشر صور، والتعليق لست صور.',
    IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN:
      'البرنامج المختار لم يعد نشطًا في سجل البرمجيات — اختر برنامجًا آخر.',
    ADMINISTRATION_DUPLICATE:
      'هذا الاسم أو الكود أو الباركود مسجَّل لسجل آخر، نشطًا كان أو موقوفًا — والموقوف يُعاد تفعيله ولا يُضاف مرة أخرى.',
    ADMINISTRATION_CATEGORY_PARENT_INVALID:
      'لا يمكن وضع هذا التصنيف تحت ذلك التصنيف: للتصنيفات مستويان، والتصنيف الذي له تصنيفات فرعية يبقى رئيسيًا.',
    ADMINISTRATION_STOCK_LEVELS_ORDER:
      'حدود المخزون غير مرتبة: عند تحديدها يكون الحد الأدنى ≤ حد إعادة الطلب ≤ الحد الأقصى.',
    ADMINISTRATION_REFERENCE_INACTIVE:
      'وحدة أو تصنيف أو صنف أو مورد أو مخزن مما اخترته موقوف، فلا يُسنَد إلى أي سجل من جديد — اختر بديلًا نشطًا.',
    ADMINISTRATION_SUBCATEGORY_REQUIRED: 'للتصنيف المختار تصنيفات فرعية — أدرج الصنف تحت أحدها.',
    ADMINISTRATION_EMPLOYEE_EXITED: 'ترك الموظف المذكور هنا العمل، فلا يمكن تنفيذ هذا الإجراء له.',
    ADMINISTRATION_DEACTIVATION_BLOCKED:
      'لا يمكن إيقاف هذا المخزن ما دام فيه رصيد أو يشير إليه مستند لم يُغلق بعد.',
    ADMINISTRATION_ATTACHMENT_LIMIT:
      'تضم هذه القائمة عشرين مستندًا، وهو أقصى ما تتسع له — أزِل أحدها قبل إضافة غيره.',
    ADMINISTRATION_INVALID_TRANSITION:
      'لم تعد حالة المستند تسمح بهذا الإجراء — أعد تحميله لترى حالته الآن.',
    ADMINISTRATION_TRANSITION_BLOCKED:
      'لا يمكن تنفيذ هذا الإجراء على المستند في وضعه الحالي، لأن إحدى قواعده تمنعه.',
    ADMINISTRATION_ITEM_UNIT_LOCKED:
      'لا يمكن تغيير وحدة هذا الصنف، لأن بندًا في طلب شراء أو طلب عروض أسعار أو أمر شراء أو طلب صرف يذكره بهذه الوحدة، أو لأن له حركة في المخزون.',
    ADMINISTRATION_ITEM_KIND_LOCKED:
      'لا يمكن تغيير نوع هذا الصنف بين مخزني وغير مخزني، لأن له حركة في المخزون.',
    ADMINISTRATION_INSUFFICIENT_STOCK:
      'الكمية المطلوب خصمها من أحد الأصناف أكبر من رصيده في المخزن، فلم يُرحَّل شيء.',
    ADMINISTRATION_OPENING_BALANCE_NOT_FIRST:
      'الرصيد الافتتاحي هو أول حركة للصنف في المخزن، وفي هذا المستند صنف سبقت له حركة في هذا المخزن — صحِّح رصيده بتسوية مخزنية.',
    ADMINISTRATION_ITEM_INACTIVE:
      'في هذا المستند صنف أُوقف، فلا يدخل منه شيء إلى المخزن — أعد تفعيل الصنف أولًا.',
    ADMINISTRATION_WAREHOUSE_INACTIVE:
      'هذا المخزن موقوف، فلا تُسجَّل فيه أي حركة — أعد تفعيله أولًا.',
    ADMINISTRATION_ITEM_UNIT_CHANGED:
      'تغيَّرت وحدة أحد الأصناف بعد كتابة كميته، فلم تعد الكمية صحيحة، ولم يُحفظ شيء ولم يُرحَّل — اكتبها من جديد بوحدة الصنف الحالية. وإن كان المستند بانتظار الاعتماد فأعِده للتعديل أولًا.',
    ADMINISTRATION_STOCK_ROW_NOT_READY:
      'لم يكن سجل رصيد أحد الأصناف في المخزن جاهزًا بعد، فلم يُرحَّل شيء — أعد المحاولة.',
    ADMINISTRATION_APPROVAL_CHAIN_MISSING:
      'لا يوجد الآن من يعتمد هذا المستند: لا ينطبق على إدارته أو فرعه أو على شريحة قيمته مسار موافقة، أو لا يشغل الخطوة المنتظرة أحد ممن يجوز لهم البت فيها.',
    ADMINISTRATION_APPROVAL_NOT_PENDING:
      'لم يعد هذا المستند بانتظار قرار — أعد تحميله لترى حالته الآن.',
    ADMINISTRATION_APPROVAL_NOT_YOUR_STEP:
      'لست على خطوة ينتظرها هذا المستند في مسار الموافقة، ولا تمتد إليه صلاحية التجاوز لديك.',
    ADMINISTRATION_REASON_REQUIRED: 'يتطلب هذا الإجراء ذكر سببه — اكتب السبب ثم أعد المحاولة.',
    ADMINISTRATION_SEPARATION_OF_DUTIES:
      'لا يجوز لك اتخاذ هذا الإجراء: فأنت من أنشأ هذا المستند أو قدّمه للاعتماد، أو سبق لك البت في خطوة أخرى من مسار الموافقة عليه في هذه الجولة، أو أنت من اختار العرض الذي كُتب أمر الشراء على أساسه، أو من كتب الرصيد الافتتاحي المطلوب ترحيله أو عدّله، أو من اعتمد أمر الشراء المطلوب ترحيل إذن استلامه.',
    COMPLIANCE_FOLDER_NAME_TAKEN: 'يوجد مجلد آخر بهذا الاسم — اختر اسمًا غيره.',
    COMPLIANCE_VIEWER_INVALID:
      'لا يُشارَك المجلد إلا مع موظفين يعملون بالشركة، وبين من اخترتهم من ترك العمل.',
    COMPLIANCE_FILE_CONTENT_MISMATCH:
      'محتوى هذا الملف لا يطابق امتداده — ربما صورة غُيِّر اسمها. احفظه ملف PDF أو Word أو Excel حقيقيًا ثم أعد المحاولة.',
    COMPLIANCE_ENTRY_DUPLICATE: 'هذا الصف موجود في القائمة من قبل — ابحث عن اسمه وعدِّله من مكانه.',
    COMPLIANCE_IMPORT_UNREADABLE:
      'تعذّرت قراءة هذا الملف كقوائم سلبية. يجب أن يكون ملف ‎.xlsx وفي أوراقه عناوين أعمدة القوائم (نزِّل النموذج الفارغ لتراها)، وألا تزيد الورقة على 20,000 صف.',
    MARKETING_DUPLICATE:
      'هذا الاسم مسجَّل من قبل، نشطًا أو موقوفًا — أعد تفعيل المسجَّل أو اختر اسمًا آخر.',
    MARKETING_LINK_TAKEN: 'هذا الاسم مربوط بعميل آخر بالفعل.',
    MARKETING_LIMIT_REACHED: 'وصلت هذه القائمة إلى الحد الأقصى — أزِل واحدًا قبل إضافة غيره.',
    MARKETING_RETIRED_REFERENCE: 'أُوقف أحد الاختيارات هنا بعد اختياره — اختر غيره.',
    MARKETING_SOURCE_ROW_UNKNOWN:
      'الاسم أو الفرع المختار لم يعد في قائمته — أعد تحميل الصفحة ثم اختر من جديد.',
    MARKETING_SOURCE_UNAVAILABLE:
      'القائمة المصدر لا تستجيب الآن، فلم يُحفظ شيء — حاول مرة أخرى بعد قليل.',
    MARKETING_INVALID_TRANSITION:
      'لم يعد هذا الإجراء متاحًا في حالة المستند الحالية — أعد تحميل الصفحة لعرض حالته الآن.',
    MARKETING_DATES_INVALID:
      'أحد التواريخ لا يتوافق مع العقد — راجع تاريخ البداية والنهاية والتوقيع.',
    MARKETING_PRICE_TABLE_INVALID: 'جدول الأسعار غير مكتمل — صحّح السطور المذكورة ثم أعد المحاولة.',
    MARKETING_PRICE_TABLE_OUTDATED:
      'أصبحت أسعار أحدث سارية بعد نسخ هذه الأسعار — انسخ الأسعار من جديد ثم أكمل.',
    MARKETING_PERIOD_TAKEN: 'يوجد عقد آخر للعميل نفسه يغطي الخدمة نفسها في الفترة نفسها.',
    MARKETING_APPROVAL_CHAIN_MISSING:
      'لا يوجد حاليًا من يعتمد هذا المستند — اطلب من مدير النظام استكمال خطوات الاعتماد ومن يتولاها.',
    MARKETING_APPROVAL_REFUSED:
      'لا يمكنك البتّ في هذا المستند: لا يبتّ فيه من أرسله ولا من سبق أن بتّ في خطوة أخرى.',
    MARKETING_REGISTRATION_CLOSED:
      'لا يمكن التسجيل بهذا التاريخ دون اعتماد — أرسل المستند للاعتماد بدلًا من ذلك.',
    STATUS_OFFICER_NOT_ELIGIBLE: 'حسابك غير مرتبط بموظف على رأس العمل، فلا يمكنك تحديد المواقف.',
    STATUS_OFFICER_NOT_COVERED: 'هذا الموظف ليس من الموظفين الذين تحدد مواقفهم.',
    STATUS_OFFICER_GROUP_NOT_YOURS: 'هذه المجموعة ليست من مجموعاتك.',
    STATUS_OFFICER_OWN_DAY: 'لا يمكنك تحديد موقف يومك.',
    STATUS_OFFICER_DAY_OUT_OF_RANGE: 'هذا اليوم خارج الفترة المتاحة.',
    STATUS_OFFICER_DAY_FROZEN: 'جُمّد هذا اليوم للرواتب.',
    STATUS_OFFICER_DAY_SETTLED: 'هذا اليوم له موقف بالفعل.',
    HOLIDAY_DATE_TAKEN: 'توجد عطلة رسمية مسجّلة في هذا التاريخ بالفعل.',
    LEAVE_PLAN_DAY_CLOSED: 'أيام من المقترح لم تعد متاحة وأُزيلت منه. راجع المقترح ثم احفظه.',
    LEAVE_PLAN_OVER_BALANCE: 'الأيام المقترحة أكثر من المتبقي من رصيدك.',
    STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW:
      'لا يمكن تسجيل إجازة لهذا اليوم، فهو أقدم من الأيام التي تبتّ فيها منفردًا.',
    STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED: 'لا يمكن تسجيل هذا النوع من الإجازات من هنا.',
    RATE_LIMITED: 'طلبات كثيرة جدًا — يُرجى التمهّل.',
    FILE_TYPE_NOT_ALLOWED: 'هذا النوع من الملفات غير مقبول هنا.',
    FILE_TOO_LARGE: 'هذا الملف كبير جدًا.',
    PAYLOAD_TOO_LARGE: 'حجم البيانات المُرسَلة أكبر من أن تُحفظ دفعة واحدة.',
    FILE_BLOCKED: 'حظر فاحص الفيروسات هذا الملف.',
    FILE_SCAN_PENDING: 'ما زال هذا الملف قيد فحص الفيروسات — حاول مجددًا بعد لحظات.',
    INTERNAL: 'تعذّر على الخادم إتمام هذا الطلب.',
    QUERY_TIMEOUT:
      'استغرق تحميل هذه البيانات وقتًا أطول من المسموح، يُرجى تضييق البحث أو الفترة والمحاولة مجددًا.',
    AUTH_TOKEN_EXPIRED: 'انتهت جلستك — يُرجى تسجيل الدخول مجددًا.',
    AUTH_TOKEN_INVALID: 'لم تعد جلستك صالحة — يُرجى تسجيل الدخول مجددًا.',
    UNAUTHENTICATED: 'انتهت جلستك — يُرجى تسجيل الدخول مجددًا.',
    AUTH_SESSION_REVOKED: 'تم إنهاء هذه الجلسة — يُرجى تسجيل الدخول مجددًا.',
    MOBILE_PUNCH_CHALLENGE_EXPIRED: 'انتهت مهلة التأكيد. حاول مرة أخرى.',
    AUTH_OFFLINE_DISABLED: 'الاستخدام دون اتصال غير مفعّل في إعدادات الشركة.',
    AUTH_OFFLINE_NOT_ELIGIBLE: 'لا يمكن استخدام التطبيق دون اتصال بهذا الحساب.',
    AUTH_OFFLINE_CREDENTIAL_UNKNOWN:
      'جهاز الدخول بالبصمة هذا غير مسجّل لحسابك. أضفه من صفحة الأمان، ثم أعد المحاولة.',
    NETWORK: 'خطأ في الشبكة — تحقق من اتصالك.',
    OFFLINE: 'هذا الإجراء يحتاج إلى اتصال بالإنترنت.',
    OUTCOME_UNKNOWN:
      'انقطع الاتصال قبل وصول رد الخادم، وقد يكون الإجراء قد نُفِّذ. يُرجى التحقق قبل إعادة المحاولة.',
    UNKNOWN: 'حدث خطأ ما. يُرجى المحاولة مجددًا.',
  },
};

/**
 * Is there actually a thrown value here?
 *
 * TanStack Query reports "this query has not failed" as `error: null`, never `undefined`. A
 * presence test written as `error !== undefined` therefore calls every SUCCESSFUL query a
 * failure. That is not hypothetical: it is why eleven Operations screens drew the generic
 * "something went wrong" panel on top of a perfectly good — and in the reported case, empty —
 * result set, while the requests behind them all returned 200.
 *
 * Both absent forms mean the same thing. This is the one place that says so, so that passing a
 * query's `error` straight into a component is correct rather than a trap the caller has to know
 * to work around.
 */
export const hasError = (error: unknown): boolean => error !== undefined && error !== null;

/**
 * Round 28c critic — «المناطق» refuses a name another area already holds in any spelling (folded:
 * «المعادى» beside «المعادي», an archived one too), and names that area in its detail
 * (`AREA_ACTIVE` / `AREA_ARCHIVED`). Wherever it surfaces — the catalog's own dialog among them —
 * it is said in the reader's language, naming the area, not as the server's English sentence.
 */
const AREA_HELD: Record<Locale, { active: string; archived: string }> = {
  en: {
    active: '«Areas» already has “{area}” under this name.',
    archived:
      '«Areas» has “{area}” under this name, but archived — restore it instead of adding it again.',
  },
  ar: {
    active: 'في «المناطق» منطقة «{area}» بهذا الاسم.',
    archived: 'في «المناطق» منطقة «{area}» بهذا الاسم لكنها موقوفة — فعّلها بدل إضافتها مرة أخرى.',
  },
};

/**
 * A contract refused for a required value left empty (`CONTRACT_VARIABLES_MISSING`) — said in the
 * reader's language and pointing where it is filled, never the server's English sentence with raw
 * keys. Each empty value is a detail (`field` its placeholder): one of the company's facts (A29) is
 * set on «بيانات الشركة في أوراق التعيين», which no screen of the contract offers, and is said here;
 * anything else is typed on the draft (the code's line in `FRIENDLY`).
 */
const COMPANY_FACTS_MISSING: Record<Locale, string> = {
  en: 'The contract cannot be generated: the company facts on the hiring papers are incomplete. Complete them on the «Contract templates» page, then generate again.',
  ar: 'تعذّر توليد العقد: «بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» ثم أعد التوليد.',
};

/**
 * The same refusal as a toast. A toast's title is one line, cut short with … past its width, so the
 * title is the short sentence and the rest — where the facts are completed — is its description,
 * which wraps. Together they say what `COMPANY_FACTS_MISSING` says.
 */
const COMPANY_FACTS_MISSING_TOAST: Record<Locale, { title: string; description: string }> = {
  en: {
    title: 'The contract cannot be generated.',
    description:
      'The company facts on the hiring papers are incomplete. Complete them on the «Contract templates» page, then generate again.',
  },
  ar: {
    title: 'تعذّر توليد العقد.',
    description:
      '«بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» ثم أعد التوليد.',
  },
};

/** Does this refusal name one of the company's facts on the hiring papers (A29)? */
export const missingCompanyFacts = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.code === ErrorCodes.CONTRACT_VARIABLES_MISSING &&
  (error.details ?? []).some(
    (detail) =>
      detail.field !== undefined && HIRING_PAPER_SETTING_PLACEHOLDERS.includes(detail.field),
  );

const companyFactsMissingMessage = (error: ApiError, locale: Locale): string | null =>
  missingCompanyFacts(error) ? COMPANY_FACTS_MISSING[locale] : null;

/**
 * A refusal for a company fact (A29), as a toast's title and description — `null` for any other
 * failure, which keeps its one-line toast (`errorMessage`).
 */
export const companyFactsMissingToast = (
  error: unknown,
  locale: Locale,
): { title: string; description: string } | null =>
  missingCompanyFacts(error) ? COMPANY_FACTS_MISSING_TOAST[locale] : null;

/**
 * «لا يمكنك إسناد صلاحيات لا تملكها» — the escalation guard, said as a sentence about permissions.
 *
 * The server's own wording is an English sentence ending in raw keys
 * («…permissions you do not hold: applicant.returnToStage»), which in a narrow toast arrived
 * clipped and naming something no screen in the product shows. The refusal carries the keys named
 * instead (`PERMISSION_NOT_HELD`, `field` the key and `message` its Arabic name), so this says
 * which authorities they were.
 */
const PERMISSION_NOT_HELD: Record<Locale, string> = {
  en: 'You cannot hand out permissions you do not hold: {names}',
  ar: 'لا يمكنك إسناد صلاحيات لا تملكها: {names}',
};

const permissionNotHeldMessage = (error: ApiError, locale: Locale): string | null => {
  if (error.code !== ErrorCodes.PERMISSION_NOT_HELD) return null;
  const details = error.details ?? [];
  // The refusal carries each permission's name in both languages; take this reader's, and fall
  // back to the other rather than dropping a permission out of the list it belongs in.
  const wanted = locale === 'ar' ? PERMISSION_NAME_AR : PERMISSION_NAME_EN;
  const mine = details.filter((detail) => detail.code === wanted);
  const named = (mine.length > 0 ? mine : details)
    .map((detail) => (detail.message !== '' ? detail.message : (detail.field ?? '')))
    .filter((name) => name !== '');
  if (named.length === 0) return null;
  return PERMISSION_NOT_HELD[locale].replace(
    '{names}',
    [...new Set(named)].join(locale === 'ar' ? '، ' : ', '),
  );
};

const areaHeldMessage = (error: ApiError, locale: Locale): string | null => {
  if (error.code !== 'DUPLICATE') return null;
  const held = error.details?.find(
    (detail) => detail.code === 'AREA_ACTIVE' || detail.code === 'AREA_ARCHIVED',
  );
  if (held === undefined || held.message === '') return null;
  const words = AREA_HELD[locale][held.code === 'AREA_ARCHIVED' ? 'archived' : 'active'];
  return words.replace('{area}', held.message);
};

/**
 * `NETWORK`'s words, for a request that met no answer and changed nothing whatever its method: a
 * preview or a form's check the page draws (`toastUnlessUnanswered`), where «may already have been
 * done» would claim an action nobody took.
 */
export const networkErrorMessage = (locale: Locale): string =>
  FRIENDLY[locale].NETWORK ?? 'Network error';

/** The jobs a refusal names (`job.ar`, `job.en`), in the reader's language. */
export const jobsInError = (error: unknown, locale: Locale): string[] =>
  error instanceof ApiError
    ? (error.details ?? [])
        .filter((detail) => detail.code === `job.${locale}`)
        .map((detail) => detail.message)
    : [];

/** «توجد وظائف أخرى تتبع هذه الوظيفة هنا…», and which: a stopped one is not on the chart to be seen. */
const answeredToMessage = (error: ApiError, locale: Locale): string | null => {
  const words = FRIENDLY[locale][ErrorCodes.JOB_PLACE_HAS_REPORTS];
  if (error.code !== ErrorCodes.JOB_PLACE_HAS_REPORTS || words === undefined) return null;
  const jobs = jobsInError(error, locale);
  return jobs.length === 0 ? words : `${words} (${jobs.join(locale === 'ar' ? '، ' : ', ')})`;
};

export const errorMessage = (error: unknown, locale: Locale): string => {
  const table = FRIENDLY[locale];
  if (error instanceof ApiError) {
    const notHeld = permissionNotHeldMessage(error, locale);
    if (notHeld !== null) return notHeld;
    const held = areaHeldMessage(error, locale);
    if (held !== null) return held;
    const missing = companyFactsMissingMessage(error, locale);
    if (missing !== null) return missing;
    const answeredTo = answeredToMessage(error, locale);
    if (answeredTo !== null) return answeredTo;
    return table[error.code] ?? (error.message !== '' ? error.message : (table.UNKNOWN ?? 'Error'));
  }
  // A request that met no answer says what is known of it, as the api client recorded when it was
  // to be sent (ADR-044): it never left (`OFFLINE`), or it was a write that may have been done.
  // Read from the request, never from `navigator.onLine` now: a write whose reply was lost as the
  // signal dropped would read as «not done», and be repeated.
  const unanswered = unansweredAs(error);
  if (unanswered === 'notSent') return table.OFFLINE ?? 'Offline';
  if (unanswered === 'outcomeUnknown') return table.OUTCOME_UNKNOWN ?? 'Outcome unknown';
  if (error instanceof TypeError) return networkErrorMessage(locale);
  if (error instanceof Error && error.message !== '') return error.message;
  return table.UNKNOWN ?? 'Error';
};

/** Field-level validation details, when the server returned a VALIDATION_ERROR envelope. */
export const validationDetails = (error: unknown): { field?: string; message: string }[] =>
  error instanceof ApiError && error.details !== undefined ? error.details : [];

/**
 * The technical identity of a failure: the server's error code and the id it filed the request
 * under (`ApiFailure.requestId`, also on the `X-Request-Id` header).
 *
 * Friendly copy is for the person; this is for whoever has to find out what happened. A failure a
 * user can only describe as "something went wrong" is a failure nobody can look up, and the API
 * has been minting a correlation id for every one of them that the client never read.
 *
 * Returns `null` when the value carries no server identity — a network drop or a client-side
 * throw has nothing to correlate, and an empty reference is worse than none.
 */
export const errorDiagnostic = (error: unknown): { code: string; requestId?: string } | null => {
  if (!(error instanceof ApiError)) return null;
  const { code, requestId } = error;
  return requestId === undefined || requestId === '' ? { code } : { code, requestId };
};
