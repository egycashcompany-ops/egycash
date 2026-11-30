// What the ADR-042 backfill WOULD write — decided before anything is written, and pure.
//
// The expand step of expand → migrate → contract: every `officer.weaponLicense` on an employee
// record becomes a row in `security_weapon_licenses`, which is the authoritative store from SEC-3
// onward. HR's field is not touched here (SEC-3b does that) and nothing is deleted ever.
//
// IDEMPOTENT BY CONSTRUCTION, because the ADR promises a re-runnable backfill and promises it as
// the remedy for the drift window: a holder who already has a licence of that ownership in the new
// collection is SKIPPED, not duplicated. The key is (employee, ownership) rather than the whole
// row, so a clerk who has since corrected an expiry date in the new register does not get the old
// HR value copied back over their correction on the second run.

/** One holder, as HR's record carries them — the projected read's four values. */
export interface HrWeaponLicenceRow {
  employeeId: string;
  code: string;
  branchId: string | null;
  /** HR's own vocabulary, which has THREE values — see `unmapped` below. */
  type: string;
  expiry: Date | null;
}

/** One row the backfill would insert. Deliberately the stored shape, not the DTO. */
export interface PlannedWeaponLicence {
  employeeId: string;
  employeeCode: string;
  branchId: string | null;
  ownership: 'company' | 'personal';
  expiresAt: Date | null;
}

export interface WeaponLicenceBackfillPlan {
  create: PlannedWeaponLicence[];
  /** Already in the new collection for that (employee, ownership) — the second run's whole output. */
  alreadyHeld: { employeeCode: string; ownership: string }[];
  /**
   * HR'S THIRD VALUE, WHICH HAS NO HOME HERE.
   *
   * `officer.weaponLicense.type` is `personal | company | motorcycle`. The first two are the two
   * halves of the owner's «رخص السلاح» sheet; «motorcycle» is neither, and nothing in the sheet
   * the module was designed from says what it means — most likely a licence of another kind that
   * was typed into the nearest available field.
   *
   * It is REPORTED, never guessed. Filing it as a company licence would put a weapon in a register
   * that records weapons the company is answerable for; filing it as personal would hide it. So
   * the backfill copies what it understands, lists these by employee code, and leaves them in HR's
   * field — where they are today — for the owner to answer
   * (security-module-design §9 Q8). Re-running the backfill after the answer picks them up.
   */
  unmapped: { employeeCode: string; type: string }[];
}

/** `${employeeId}:${ownership}` — what "this holder already has one of these" means. */
export const heldKey = (employeeId: string, ownership: string): string =>
  `${employeeId}:${ownership}`;

const OWNERSHIP_OF: Record<string, 'company' | 'personal' | undefined> = {
  company: 'company',
  personal: 'personal',
};

/**
 * The plan: what to create, what is already there, and what nobody can map.
 *
 * `held` is the set of `heldKey`s the new collection already holds — read once by the caller for
 * all the holders at a time, never per row.
 */
export const planWeaponLicenceBackfill = (
  rows: readonly HrWeaponLicenceRow[],
  held: ReadonlySet<string>,
): WeaponLicenceBackfillPlan => {
  const plan: WeaponLicenceBackfillPlan = { create: [], alreadyHeld: [], unmapped: [] };
  // Rows planned in THIS run count as held too: two HR records cannot name one employee, but a
  // source that ever did must not produce two inserts the unique read never saw.
  const seen = new Set(held);
  for (const row of rows) {
    const ownership = OWNERSHIP_OF[row.type];
    if (ownership === undefined) {
      plan.unmapped.push({ employeeCode: row.code, type: row.type });
      continue;
    }
    const key = heldKey(row.employeeId, ownership);
    if (seen.has(key)) {
      plan.alreadyHeld.push({ employeeCode: row.code, ownership });
      continue;
    }
    seen.add(key);
    plan.create.push({
      employeeId: row.employeeId,
      employeeCode: row.code,
      branchId: row.branchId,
      ownership,
      // A PERSONAL licence carries no expiry in the new shape (the halves rule), so HR's expiry on
      // a personal row is dropped — reported in the log rather than silently, see `apply.ts`.
      expiresAt: ownership === 'company' ? row.expiry : null,
    });
  }
  return plan;
};

/** Company rows whose expiry HR holds but the new shape drops — none, unless the data surprises us. */
export const droppedPersonalExpiries = (
  rows: readonly HrWeaponLicenceRow[],
): { employeeCode: string; expiry: Date }[] =>
  rows.flatMap((row) =>
    row.type === 'personal' && row.expiry !== null
      ? [{ employeeCode: row.code, expiry: row.expiry }]
      : [],
  );
