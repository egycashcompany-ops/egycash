// «السيارات» and «السائقين» for a branch user — what the BROWSER offers (owner, 2026-12-22):
// «عاوز ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس لسواق او يعدل تاريخ
// انتهاء الرخصه» — «الكلام دا على اى حد مفتوحله فرع او اتنين بس مش مهندسين او الشركة كلها».
//
// Design: docs/12-planning/fleet-module-design.md, ««السيارات» and «السائقين» for a branch user».
//
// The SERVER decides who is a full writer: organization-wide, or a grant that reaches the full-edit
// branch (a company setting resolved by name against live branch data). The browser does not
// resolve that branch. It asks `GET /fleet/edit-rights` once and shows the buttons by the answer,
// so a button and its route never disagree. These are the pure halves; the hooks are in
// `use-fleet-full-edit.ts`.
import {
  FLEET_FULL_EDIT_KEYS,
  type FleetEditRightsDto,
  type FleetFullEditKey,
} from '@ecms/contracts';
import {
  foldActiveBranch,
  readerBranchesFor,
  type FleetReader,
  type ReaderBranches,
} from './reader-branches';

/** The two narrow licence keys. Each is offered beside `fleetDriver.manage` (`authorizeAny`). */
export type DriverLicenceNarrowKey =
  'fleetDriver.editLicenseExpiry' | 'fleetDriver.uploadLicenseImage';

/**
 * Does this reader need the server's answer at all? Only when he holds a full-edit key below
 * organization scope. An organization-wide holder edits in full without asking, and the route
 * refuses a holder of no full-edit key (a narrow-key holder alone never asks).
 */
export const asksEditRights = (reader: FleetReader | null | undefined): boolean =>
  FLEET_FULL_EDIT_KEYS.some((key) => {
    const held = reader?.permissions[key];
    return held !== undefined && held !== 'organization';
  });

/**
 * May this reader make the full write `key`? `false`: not held. `true`: organization-wide. Below
 * that, the server's answer — `undefined` until it arrives, and then a caller shows neither the
 * full action nor the narrow one, so nothing flashes and then goes.
 */
export const fullEditOf = (
  reader: FleetReader | null | undefined,
  key: FleetFullEditKey,
  served: FleetEditRightsDto | undefined,
): boolean | undefined => {
  const held = reader?.permissions[key];
  if (reader == null || held === undefined) return false;
  if (held === 'organization') return true;
  return served?.full[key];
};

/** Both reaches at once — `null` (every branch) gives way to the other. */
const bothBranches = (a: ReaderBranches, b: ReaderBranches): ReaderBranches =>
  a === null ? b : b === null ? a : a.filter((id) => b.includes(id));

/**
 * Where a narrow licence action is OFFERED — the server's `licenceReach`, so no button is drawn
 * that would answer 404. `[]` means nowhere:
 * - a full `fleetDriver.manage` writer keeps today's controls, and gets no narrow one;
 * - while the server's answer is on its way (`fullManage` `undefined`), neither shows;
 * - otherwise the branches `manage` reaches, and the branches the narrow key reaches cut to the
 *   reader's `fleetDriver.view` reach, as the server cuts them. Each key keeps to its own reach:
 *   `manage` held somewhere never lifts the narrow key's cut elsewhere.
 */
export const licenceActionBranches = (
  reader: FleetReader | null | undefined,
  narrow: DriverLicenceNarrowKey,
  fullManage: boolean | undefined,
  active: string | null = null,
): ReaderBranches => {
  if (reader == null || fullManage !== false) return [];
  const manage = readerBranchesFor(reader, 'fleetDriver.manage', active);
  const own = bothBranches(
    readerBranchesFor(reader, narrow, active),
    readerBranchesFor(reader, 'fleetDriver.view', active),
  );
  if (manage === null || own === null) return foldActiveBranch(null, active);
  return foldActiveBranch([...new Set([...manage, ...own])], active);
};
