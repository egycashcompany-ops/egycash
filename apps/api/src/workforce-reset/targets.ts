// What a workforce reset touches, and — more importantly — how it refuses to touch anything it has
// not been told about.
//
// THE PROBLEM WITH A HAND-WRITTEN LIST. Employee-scoped data lives in dozens of collections across
// four modules, and the set grows: every feature that files something against a person adds one. A
// list written today is wrong the first time somebody ships a new one, and wrong SILENTLY — the
// reset reports success while leaving records pointing at people who no longer exist, and the next
// import lands on top of them.
//
// THE PROBLEM WITH PURE DERIVATION. "Delete every collection with an employee reference" is worse.
// `users` carries `employeeId`, so that rule deletes every account including the administrators
// running the reset. `hr_job_offers` carries `hiredEmployeeId`, and a job offer is RECRUITMENT
// history that happens to name who was hired — deleting the offer to remove the person destroys the
// record of a hiring decision.
//
// SO: DERIVE THE SET, CLASSIFY IT BY HAND, AND FAIL ON ANYTHING UNCLASSIFIED. The schemas are
// walked at run time, so a new employee-scoped collection is always FOUND; it then has to appear in
// the table below or the reset refuses to start, naming it. A future feature cannot be silently
// skipped, and cannot be silently wiped either — somebody has to decide which it is.
import mongoose, { type Schema } from 'mongoose';

/** Any schema path that names an employee: `employeeId`, `captainEmployeeIds`, `hiredEmployeeId`. */
const EMPLOYEE_PATH = /employeeid/i;
/** Any schema path that names an applicant: `applicantId`, `items[].applicantId`. */
const APPLICANT_PATH = /applicantid/i;

export type Action =
  /** The row exists only because the employee (or applicant) does. It goes. */
  | 'purge'
  /**
   * The row is a record in its own right that happens to name an employee. NOTHING is written to
   * it — not even to clear the reference.
   *
   * Clearing it would look tidy and would be a destructive edit to a record nobody asked to change:
   * a traffic violation stops saying who was driving, a gold receipt stops saying who signed for
   * the metal. A reference pointing at a deleted employee is the honest state — the record still
   * says what happened, and the employee it names can still be traced through the audit trail.
   */
  | 'keep'
  /** Not the employee rule's business — the user rule owns this collection. */
  | 'users'
  /** Not the applicant rule's business — the employee rule already decided this collection. */
  | 'employees';

/**
 * Every path on `schema` whose NAME matches, including paths inside subdocument arrays and nested
 * schemas.
 *
 * `schema.paths` alone stops at the top level, and that gap is not theoretical:
 * `hr_evaluation_batches` holds its candidates only in `items[].applicantId`, so a flat walk does
 * not see the collection AT ALL — a reset would report success and leave it full of names. The
 * employee side was checked the same way and hides nothing this way, so the derived employee set
 * is identical under either walk; this is strictly a widening.
 *
 * `ancestors` guards against a schema that contains itself. It is the ancestor CHAIN rather than a
 * global visited set on purpose: one sub-schema reused by two sibling fields must be walked for
 * both, or the second field's paths go missing.
 */
const pathsMatching = (
  schema: Schema,
  pattern: RegExp,
  prefix = '',
  ancestors: readonly Schema[] = [],
): string[] => {
  if (ancestors.includes(schema)) return [];
  const chain = [...ancestors, schema];
  const found: string[] = [];
  for (const [name, type] of Object.entries(schema.paths)) {
    const full = prefix === '' ? name : `${prefix}.${name}`;
    if (pattern.test(name)) found.push(full);
    const nested = (type as { schema?: Schema | null }).schema;
    if (nested !== undefined && nested !== null) {
      found.push(...pathsMatching(nested, pattern, full, chain));
    }
  }
  return found;
};

/** Collection name → the matching paths on it, unioned across models that share a collection. */
const collectionsMatching = (pattern: RegExp): Map<string, Set<string>> => {
  const byCollection = new Map<string, Set<string>>();
  for (const model of Object.values(mongoose.models)) {
    const paths = pathsMatching(model.schema, pattern);
    if (paths.length === 0) continue;
    // Two models can share one collection (the notification preference/quiet-hours pair does), so
    // the union of their paths is what that collection actually holds.
    const known = byCollection.get(model.collection.name) ?? new Set<string>();
    for (const p of paths) known.add(p);
    byCollection.set(model.collection.name, known);
  }
  return byCollection;
};

/** Apply a classification table, refusing — by name — anything it does not cover. */
const classify = (
  byCollection: Map<string, Set<string>>,
  table: Record<string, { action: Action; why: string }>,
  refusal: string,
): Target[] => {
  const targets: Target[] = [];
  const unclassified: string[] = [];
  for (const [collection, paths] of byCollection) {
    const decision = table[collection];
    if (decision === undefined) {
      unclassified.push(`${collection} (${[...paths].join(', ')})`);
      continue;
    }
    targets.push({
      collection,
      action: decision.action,
      paths: [...paths].sort(),
      why: decision.why,
    });
  }
  if (unclassified.length > 0) {
    throw new Error(`${refusal}\n  ${unclassified.sort().join('\n  ')}`);
  }
  return targets.sort((a, b) => a.collection.localeCompare(b.collection));
};

export interface Target {
  collection: string;
  action: Action;
  /** The employee-naming paths on it, for the report. */
  paths: string[];
  why: string;
}

/**
 * The decision per collection. Every entry is a judgement about what the record IS, not about which
 * module it came from.
 */
const CLASSIFICATION: Record<string, { action: Action; why: string }> = {
  // ── Employee-scoped: the record is a fact ABOUT a person and is meaningless without them ──
  hr_attendance_days: { action: 'purge', why: 'a day worked by somebody' },
  hr_attendance_punches: { action: 'purge', why: 'a punch by somebody' },
  hr_attendance_regularizations: { action: 'purge', why: 'a correction to somebody’s attendance' },
  hr_attendance_day_decisions: { action: 'purge', why: 'a decision about somebody’s day' },
  hr_attendance_enrollments: { action: 'purge', why: 'somebody’s device enrolment' },
  // Task 2 — the backfill's bookkeeping. A chunk says «recompute this person's days», which is
  // meaningless once the person is gone; the run document beside it names nobody and is left
  // alone, so a finished backfill still reads as having happened.
  hr_attendance_backfill_chunks: {
    action: 'purge',
    why: 'work queued against somebody’s days',
  },
  hr_attendance_mobile_devices: { action: 'purge', why: 'the phone somebody checks in from' },
  hr_attendance_punch_attempts: { action: 'purge', why: 'a refused check-in by somebody' },
  // «استعلام عن أشخاص»: a note is filed on an employee OR an applicant. Emptying the workforce empties
  // the collection, the applicants' notes with it; one person's permanent delete takes theirs only.
  hr_inquiry_notes: { action: 'purge', why: 'what a reader wrote about somebody' },
  // A status officers group is HR's configuration, not a fact about a person: its named include and
  // exclude lists only narrow a filter. Kept, an id of somebody who is gone simply matches nobody,
  // and so does an officer who is gone (officers are employee ids too): the officers left still
  // see whoever is left.
  hr_attendance_status_officer_groups: {
    action: 'keep',
    why: 'HR’s configuration — who settles whose days; a named id that is gone matches nobody',
  },
  // Platform-owned, and purged for the same reason as the check-in phone above: an offline grant
  // (ADR-043) is the record that somebody's phone may keep a locked copy of THEIR data, with the
  // phone's label, address and browser on it. It means nothing once they are gone, and the phone's
  // next contact answers «wipe» whether the row was purged or merely revoked.
  offline_grants: { action: 'purge', why: 'a phone somebody may use the app offline on' },
  hr_shift_assignments: { action: 'purge', why: 'somebody’s shift' },
  hr_leave_requests: { action: 'purge', why: 'somebody’s leave request' },
  hr_leave_balances: { action: 'purge', why: 'somebody’s leave balance' },
  hr_leave_plans: { action: 'purge', why: 'the annual leave somebody proposes to take' },
  hr_leave_ledger: { action: 'purge', why: 'the ledger behind somebody’s balance' },
  hr_payslips: { action: 'purge', why: 'somebody’s payslip' },
  hr_payroll_adjustments: { action: 'purge', why: 'an adjustment to somebody’s pay' },
  hr_payroll_leave_snapshots: { action: 'purge', why: 'a payroll snapshot of somebody’s leave' },
  hr_employee_pay_items: { action: 'purge', why: 'somebody’s recurring pay item' },
  hr_contracts: { action: 'purge', why: 'somebody’s employment contract' },
  hr_candidate_drafts: { action: 'purge', why: 'the papers somebody was printed and hired with' },
  hr_employee_paper_values: { action: 'purge', why: "the values typed in for somebody's papers" },
  hr_employee_loans: { action: 'purge', why: 'somebody’s loan' },
  hr_loan_installments: { action: 'purge', why: 'an installment of somebody’s loan' },
  hr_loan_repayments: { action: 'purge', why: 'a repayment of somebody’s loan' },
  hr_medical_profiles: { action: 'purge', why: 'somebody’s medical profile' },
  hr_medical_events: { action: 'purge', why: 'somebody’s medical event' },
  hr_medical_insurance: { action: 'purge', why: 'somebody’s medical insurance card' },
  hr_training_records: { action: 'purge', why: 'what somebody was taught' },
  hr_training_enrollments: { action: 'purge', why: 'somebody’s seat on a session' },
  hr_training_nominations: { action: 'purge', why: 'somebody’s nomination' },
  hr_performance_goals: { action: 'purge', why: 'somebody’s goal' },
  hr_performance_reviews: { action: 'purge', why: 'somebody’s review' },
  hr_employee_actions: { action: 'purge', why: 'a personnel action applied to somebody' },
  hr_employee_files: { action: 'purge', why: 'somebody’s electronic file' },
  hr_employee_id_card_prints: {
    action: 'purge',
    why: 'a company ID card printed for somebody, and whether they took it',
  },
  hr_cost_center_assignments: { action: 'purge', why: 'where somebody’s cost is reported' },
  hr_hiring_documents: { action: 'purge', why: 'the documents collected to hire somebody' },
  hr_job_requisition_fills: { action: 'purge', why: 'the record that somebody filled a seat' },
  fleet_driver_profiles: { action: 'purge', why: 'somebody’s driver profile' },
  fleet_driver_unavailability: { action: 'purge', why: 'when somebody is unavailable to drive' },
  fleet_driver_extras: { action: 'purge', why: 'the days somebody drove an extra shift' },
  operations_crew_assignments: { action: 'purge', why: 'a crew made of specific people' },
  operations_crew_requirements: { action: 'purge', why: 'somebody’s place in a crew requirement' },
  operations_standing_crews: { action: 'purge', why: 'a standing crew made of specific people' },
  operations_shipment_assignments: { action: 'purge', why: 'a shipment captained by somebody' },
  // The ATM crew board (docs/12-planning/atm-crew-board.md §11.1), beside their CIT twins: a crew row
  // is made of specific people, and a role is an attribute row about one person.
  atm_crew_assignments: { action: 'purge', why: 'an ATM crew made of specific people' },
  atm_crew_roles: { action: 'purge', why: 'somebody’s role on the ATM crews' },
  // «اسم الشهرة» (§27): a name of one person, as personal as HR's own.
  atm_crew_nicknames: { action: 'purge', why: 'somebody’s nickname on the ATM crews' },
  // «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.10.5, SC-23): a standing row
  // is made of specific people; its head names nobody, so the walk never finds it.
  atm_standing_crews: { action: 'purge', why: 'an ATM standing crew made of specific people' },
  it_asset_assignments: {
    action: 'purge',
    why: 'an asset held by somebody, or by a department on somebody’s signature — the ASSET survives',
  },
  it_custody_receipts: { action: 'purge', why: 'the paper somebody signed for what they hold' },
  it_mobile_line_receipts: {
    action: 'purge',
    why: 'the paper somebody signed for a line they hold',
  },
  // The memo names its signer as HR did that day; the ledger rows that point at it then offer no
  // paper — a memo that is gone is not offered (`it.mappers.ts`, the lines' `paperOf`).
  it_consumable_memos: {
    action: 'purge',
    why: 'the memo somebody signed for the consumables they were issued',
  },
  // Purged, and the backup is the reason it is not even a close call. The row records taking ONE
  // person off ONE fingerprint machine, and it holds their fingerprint TEMPLATES, sealed, kept
  // indefinitely so a rehire can be put back («keep fingerprint backups forever no expiry», owner,
  // 2026-12-08). Reset the workforce and there is no rehire to put back and no person the
  // templates describe — keeping them would leave the most personal thing this system stores
  // behind a `keep` row whose only remaining content is whose fingers they were.
  it_fp_removals: {
    action: 'purge',
    why: 'taking somebody off a fingerprint machine, with their sealed fingerprints on it',
  },
  fleet_duty_assignments: { action: 'purge', why: 'a day’s duty roster, made of specific people' },
  fleet_fixed_crews: { action: 'purge', why: 'a fixed crew IS the pairing of two drivers' },
  // Purged, like the driver profile and the employment contract: a weapon licence is extracted FOR
  // a person and has no subject without them. Nothing survives it the way an ASSET survives its
  // custody row — `weaponRef` names a weapon the company still owns, and the company's record of
  // owning it is not this row (ADR-042).
  security_weapon_licenses: { action: 'purge', why: 'somebody’s weapon licence' },
  // KEPT, and the contrast with the licence above is the whole point. A weapon is the company's
  // ASSET: the row is the company's record of owning it, and the handovers are the record of where
  // it has been. Purging it to remove a man would destroy the register's answer to «فين السلاح
  // ده؟» — which is what a weapon register exists for — and leave the company unable to say who
  // last had a weapon it still owns. The handover keeps the id and the code it was written with,
  // pointing at a deleted employee, which is the truthful state; the NAME was never stored here,
  // so there is nothing to rewrite.
  security_weapons: {
    action: 'keep',
    why: 'the company’s own weapon, and the record of whose hands it has been in',
  },
  // Purged: a licence cycle IS the extraction of one person's practising licence — the five steps
  // are where THEIR papers are, and there is nothing left to be at a step once they are gone.
  security_professional_licenses: {
    action: 'purge',
    why: 'the extraction of somebody’s practising licence',
  },
  // Purged for the same reason: a letter to a police station asks it to licence SPECIFIC people,
  // and with no workforce there is nothing it asks about. A batch sheet names several, which does
  // not make it a record in its own right — the station holds the paper that was filed, and this
  // row is our copy of a request about people who are gone.
  security_licence_letters: {
    action: 'purge',
    why: 'a request to licence specific people, with their national IDs on it',
  },
  // Purged, and of everything this census classifies it is the one where purging is not merely the
  // right answer but the only defensible one. The row is a guard's family — his brothers' and his
  // sisters' husbands' national IDs — held under a purpose that is ONE licence for ONE employee
  // (design §4.1). Reset the workforce and the employee is gone, so the purpose is gone, so the
  // strangers' data has no justification left for a single day. Its own sweep says the same thing
  // on a slower clock (`relatives.retention.ts`); this says it when the whole workforce goes.
  security_licence_relatives: {
    action: 'purge',
    why: 'somebody’s family — the national IDs of people who never worked here',
  },
  // KEPT, both gate logs, and the distinction is the one this table is built on. A visit exists
  // because a VISITOR came; a movement exists because a MACHINE moved. The employee each names is
  // the guard who was on the gate, the officer who authorised the exit, the person who signed for
  // the equipment — a record in its own right that happens to name an employee, which is exactly
  // the `keep` case. Purging them would be deleting the record of who came through the door to
  // remove the guard who wrote it down.
  //
  // The visitor log has its own clock and does not need this one: a row is swept a year after the
  // visit (`gate-log.retention.ts`, §9 Q7), so `keep` here is «not the reset's business», never
  // «kept for ever». The equipment log is deliberately not swept — «تحت الإصلاح» is read off its
  // open rows, and a machine still outside the building has to stay readable however long it has
  // been out.
  security_visitor_visits: {
    action: 'keep',
    why: 'a visitor’s visit, which names the guard who was on the gate',
  },
  security_equipment_movements: {
    action: 'keep',
    why: 'the company’s own property moving, and who authorised it',
  },
  // KEPT, and of the three security logs this is the clearest: an incident exists because
  // something HAPPENED. A theft, a break-in, an alarm at three in the morning — the row is the
  // company's record of a security event, and the employee on it is whoever filed it. Deleting the
  // record of a break-in to remove the guard who reported it would be destroying the one thing an
  // incident log is for.
  security_incidents: {
    action: 'keep',
    why: 'a security event that happened, named by whoever reported it',
  },

  // ── Records in their own right, which merely name an employee. NOT TOUCHED AT ALL ──
  //
  // Each of these is a thing that happened, filed against a vehicle, a machine, a vault or a
  // recruitment decision — not against a person. Deleting one to remove somebody destroys a company
  // record; clearing its reference edits a record nobody asked to change. The reference is left
  // pointing at a deleted employee, which is the truthful state.
  hr_job_offers: { action: 'keep', why: 'recruitment history — an offer that was really made' },
  fleet_violations: { action: 'keep', why: 'a traffic violation is a legal record' },
  fleet_accidents: {
    action: 'keep',
    why: 'an accident is a record about the VEHICLE and the money — the driver is named on it',
  },
  fleet_odometer_logs: { action: 'keep', why: 'a reading taken from a vehicle at a moment' },
  fleet_notices: {
    action: 'keep',
    why: 'an insurance notice is paperwork already sent to the insurer',
  },
  fleet_maintenance_visits: {
    action: 'keep',
    why: 'a workshop visit is a record about the vehicle',
  },
  fleet_receipts: {
    action: 'keep',
    why: 'a fuel, tyre or washing receipt is a record about the vehicle and the money — the driver is named on it',
  },
  atm_maintenances: { action: 'keep', why: 'a maintenance visit is a record about the machine' },
  // NOT purged like the devices' intervals: a line's custody is not only people's — the tracker
  // SIMs are held by CARS, which no workforce reset is about — and the line itself says it is
  // handed over, so an interval deleted under it would leave a line nobody can return or hand
  // over again. Kept, an employee's open interval simply names somebody who is gone, and the IT
  // team records the line's return as for any other.
  it_mobile_line_assignments: {
    action: 'keep',
    why: 'who holds each SIM line — cars as well as people; the line says it is handed over',
  },
  // NOT purged: it is the consumables' stock LEDGER. Every item's on-hand, issued and scrapped
  // figures are the sum of these rows — deleting the issues that name somebody would leave each
  // store's quantities with no movements to explain them. Kept, an issue simply names somebody
  // who is gone, as a gold receipt does.
  it_consumable_movements: {
    action: 'keep',
    why: 'the consumables stock ledger — every on-hand figure is the sum of its rows',
  },
  gold_receiving_receipts: { action: 'keep', why: 'a printed financial record of received metal' },
  gold_delivery_receipts: { action: 'keep', why: 'a printed financial record of delivered metal' },
  gold_transfers: { action: 'keep', why: 'a financial record of metal moved between vaults' },
  // A warehouse names its keeper («أمين المخزن»), and is a record in its own right that outlives
  // them: from P5 the stock ledger and every store document cite it. Purged, those would point at
  // nothing; kept, its keeper id resolves to nobody until somebody names another, which the
  // screen flags (OD-64 A, keeper (i)).
  administration_warehouses: {
    action: 'keep',
    why: 'a warehouse is a record in its own right and outlives its keeper',
  },
  // A purchase request names its requester, and is a need and a spending decision the later
  // documents cite — the RFQ, the PO and, through it, the receipt (OD-64 A; design §15.3.3).
  // Purged, they would cite nothing; kept, its requester's name is rewritten by HR's permanent
  // delete (`employee-name-copies.ts`), and its id resolves to nobody.
  administration_purchase_requests: {
    action: 'keep',
    why: 'a need and a spending decision that later documents cite',
  },
  // A stock adjustment names its store's keeper, as its paper was signed, and says why a store's
  // figures were put right: the ledger's movements cite it. HR's permanent delete rewrites the name.
  administration_stock_adjustments: {
    action: 'keep',
    why: 'why a store’s stock was put right, which the ledger’s movements cite',
  },
  // A goods receipt names its store's keeper, as its paper will be signed, and says what arrived of a
  // purchase order: the order and the ledger's movements cite it. HR's permanent delete rewrites the name.
  administration_goods_receipts: {
    action: 'keep',
    why: 'what a store took in of a purchase order, which the ledger’s movements cite',
  },
  // A supplier return names its store's keeper too, and says what went back of a goods receipt: the receipt
  // and the ledger's movements cite it. HR's permanent delete rewrites the name.
  administration_supplier_returns: {
    action: 'keep',
    why: 'what a store gave back of a goods receipt, which the ledger’s movements cite',
  },
  // A material request names its requester, and says what a department asked a store for and who agreed to
  // it: what the store gives out cites it. HR's permanent delete rewrites the name.
  administration_material_requests: {
    action: 'keep',
    why: 'what a department asked a store for, which the goods given out cite',
  },
  // A stock issue names its recipient and its store's keeper, as its paper will be signed, and says what a
  // store gave out of a material request: the ledger's movements cite it. HR's permanent delete rewrites the
  // names.
  administration_stock_issues: {
    action: 'keep',
    why: 'what a store gave out of a material request, which the ledger’s movements cite',
  },
  // A stock return names whoever handed the goods back and its store's keeper, and says what came back of an
  // issue: the ledger's movements cite it. HR's permanent delete rewrites the names.
  administration_stock_returns: {
    action: 'keep',
    why: 'what came back of a stock issue, which the ledger’s movements cite',
  },

  // Compliance and Risks (`compliance-files-design.md` §4.3). A folder is the department's own shelf:
  // its viewers only say who may open it, like a status officers group's lists — a viewer who is
  // gone simply matches nobody, and the people left still see it.
  compliance_folders: {
    action: 'keep',
    why: 'the department’s shelf; a named viewer who is gone matches nobody',
  },
  // The «seen» log is the department's evidence that a person opened a rule they are bound by. It is
  // a record in its own right — the reason it exists is to outlive any argument about who saw what.
  compliance_document_access: {
    action: 'keep',
    why: 'evidence of who opened a compliance file, and when',
  },
  // A row of the negative lists may name who entered it (the table's first day only). The row is about
  // the person LISTED, whom the company must still screen against.
  compliance_list_entries: {
    action: 'keep',
    why: 'the department’s screening list; who typed a row says nothing of who is on it',
  },

  // ── Owned by the user rule, not this one ──
  //
  // `users.employeeId` is the Employee ← one User link. If the employee rule owned this collection
  // it would delete every account in the system, administrators included, on the first run.
  users: {
    action: 'users',
    why: 'accounts are decided by the user rule, never by the employee rule',
  },
};

/**
 * Walk the registered schemas and classify every collection that names an employee.
 *
 * Throws when it finds one the table does not cover. That is the whole point: a new
 * employee-scoped collection must be a deliberate decision by whoever adds it, taken here, rather
 * than a row this tool quietly leaves behind or quietly destroys.
 *
 * Requires the module graph to be loaded (the CLI boots the platform first) — an unregistered model
 * is an invisible one.
 */
export const employeeTargets = (): Target[] =>
  classify(
    collectionsMatching(EMPLOYEE_PATH),
    CLASSIFICATION,
    'the workforce reset found collections holding an employee reference that it has no ' +
      'instruction for. Each one has to be classified in `workforce-reset/targets.ts` — purge ' +
      '(the record is a fact about a person), keep (the record outlives them), or users:',
  );

/** The applicant registry. Not in the derived set — it has no `applicantId`, it IS the applicant. */
export const APPLICANT_REGISTRY = 'hr_applicants';

/**
 * The recruitment pipeline, purged only when the operator asks for it (`--include-recruitment`).
 *
 * SEPARATE FROM THE EMPLOYEE RULE ON PURPOSE. Emptying the workforce says nothing about whether
 * the people who were mid-application should also go: a normal pre-go-live reset keeps them, and
 * only a deliberate "empty the system completely" clears them out. So this is a second, opt-in
 * decision with its own table and its own refusal.
 */
const APPLICANT_CLASSIFICATION: Record<string, { action: Action; why: string }> = {
  // ── The pipeline itself: every row exists because somebody applied ──
  hr_screenings: { action: 'purge', why: 'somebody’s screening' },
  hr_interviews: { action: 'purge', why: 'somebody’s interview' },
  hr_evaluations: { action: 'purge', why: 'somebody’s evaluation' },
  hr_evaluation_batches: { action: 'purge', why: 'a batch made of specific candidates' },
  hr_applicant_document_sets: { action: 'purge', why: 'the documents somebody uploaded' },
  hr_past_applications: {
    action: 'purge',
    why: 'HR’s answer that an old application is, or is not, this applicant’s',
  },
  hr_inquiry_notes: { action: 'purge', why: 'what a reader wrote about somebody' },
  hr_recruitment_timeline: { action: 'purge', why: 'the history of somebody’s application' },
  hr_recruitment_events: { action: 'purge', why: 'the workflow events behind that history' },
  // The one reversal, and it is deliberate. The employee rule classifies job offers `keep`, because
  // an offer is recruitment history that merely names who was hired. Clearing the pipeline is the
  // one operation for which that reasoning does not hold: an offer made to an applicant who is
  // being erased is not history worth keeping, it is a dangling half of a deleted record. It is
  // purged ONLY under this opt-in rule, and the report says so explicitly.
  hr_job_offers: { action: 'purge', why: 'an offer made to an applicant being erased' },

  // ── Already decided by the employee rule; this rule must not double-handle them ──
  hr_employees: { action: 'employees', why: 'the employee registry — the employee rule owns it' },
  hr_employee_files: { action: 'employees', why: 'purged by the employee rule' },
  hr_hiring_documents: { action: 'employees', why: 'purged by the employee rule' },
  hr_job_requisition_fills: { action: 'employees', why: 'purged by the employee rule' },
};

/**
 * The recruitment collections, classified the same way and with the same refusal: a new collection
 * that files something against an applicant must be a decision somebody takes here.
 *
 * Reference catalogues — sources, forms, interview stages, evaluation phases, document types, job
 * requisitions — carry no `applicantId` and so are never in this set. That is right: they are
 * configuration the next recruitment round needs, not records about a person.
 */
export const applicantTargets = (): Target[] =>
  classify(
    collectionsMatching(APPLICANT_PATH),
    APPLICANT_CLASSIFICATION,
    'the workforce reset found collections holding an applicant reference that it has no ' +
      'instruction for. Each one has to be classified in `workforce-reset/targets.ts` — purge ' +
      '(the record is part of somebody’s application) or employees (the employee rule owns it):',
  );

/**
 * Collections keyed on a USER that go with a deleted account.
 *
 * Not derived: these are few, they are platform-owned, and each is a deliberate statement about
 * what a deleted account leaves behind. The audit trail is the conspicuous absence — it records
 * what somebody did, and history is not rewritten because the actor's account was removed.
 */
export const USER_SCOPED_COLLECTIONS: readonly { collection: string; path: string; why: string }[] =
  [
    {
      collection: 'sessions',
      path: 'userId',
      why: 'a live session for a deleted account must not survive',
    },
    {
      collection: 'role_assignments',
      path: 'userId',
      why: 'grants to an account that no longer exists',
    },
    {
      collection: 'notification_preferences',
      path: 'userId',
      why: 'preferences of a deleted account',
    },
    {
      collection: 'push_subscriptions',
      path: 'userId',
      why: 'a push endpoint for a deleted account',
    },
    {
      collection: 'user_applications',
      path: 'userId',
      why: 'navigation grants of a deleted account',
    },
    {
      collection: 'user_activity_days',
      path: 'userId',
      why: 'the minutes a deleted account worked — the active users page has nobody to show them under',
    },
  ];

/** The roles whose holders survive. Everything else about an account is irrelevant to survival. */
export const SURVIVING_ROLE_KEYS = ['super-admin', 'platform-admin'] as const;
