// ATM rollout — additive, boot-time, idempotent. The same answer, for the same reason, as
// operations.seed.ts: `ensureSystemRole` never widens an existing role, so on a database seeded
// before this module existed no account holds an `atm*` key and every endpoint answers 403.
// Strictly additive to `super-admin` only; a second run finds nothing to add.
//
// The crew plan's notices (docs/12-planning/atm-crew-board.md §25) are ensured next: created once, an
// administrator's own words never overwritten.
//
// Then the two deploy steps the register needs (spec §5.11), in this order: the indexes the ATM
// schemas declare (DEC-26 — `autoIndex` is off in production, and `ux_open_period_per_code` is what
// D6 rests on), and the legacy master rows' missing `__v`/timestamps (DEC-23). No role other than
// `super-admin` is widened here: granting the new Operations and Efficiency keys is an
// administrator's step (lead override O-1, rollout §12.2).
//
// The bank catalog (DEC-35) adds two steps after those, in this order: the six seeds into
// `atm_banks` (after the indexes, so `ux_bank_code` and `ux_bank_ops_label_keys` already guard the
// insert), then the `bankCode` of the Operations spellings written before spellings had one (after
// the seed, because it maps a spelling through the catalog's labels). Both idempotent; a second boot
// writes nothing.
//
// Then ATM's own sectors and types, copied from the lists it shared with Operations, and the days of
// a linked branch's vans moved to its own crew board (docs/12-planning/atm-crew-lists.md §4.1) —
// after the indexes, whose unique names guard the copy, and after Operations' own seed, which runs
// first (modules/index.ts). Then the owner's sheets, on the release that carries them (§4.2).
//
// Last, the area labels (DEC-38): every area an active machine or an open or pending register entry
// carries becomes a data-edit label of its branch, so data-edit's list finally shows what the
// register holds (the owner: «مش مسمعه»). Idempotent, and a name Operations deleted, archived or
// renamed is never brought back. Just before it, once per row, an area label written before
// `formerNames` existed gets the old names its audit trail remembers — the old rename kept none,
// so without it the first backfill would bring back every name renamed before this release.
import { logger } from '../../infrastructure/logging/logger';
import { rbacService } from '../../platform/rbac';
import { atmPermissions } from './atm.module';
import { migrateAtmIndexes } from './atm-indexes';
import { migrateAtmLegacyTimestamps } from './machines/machine.migration';
import { backfillAtmAreaLabels, recoverAreaFormerNames } from './catalogs/area-labels';
import { backfillBankLabelCodes, seedAtmBankCatalog } from './catalogs/catalog.migration';
import { importAtmCrewLists } from './crew-lists/crew-lists.import';
import { migrateAtmCrewLists } from './crew-lists/crew-lists.migration';
import { ensureAtmCrewTemplates } from './crew/crew-release.templates';

export const seedAtm = async (): Promise<void> => {
  const keys = atmPermissions.map((permission) => permission.key);
  const added = await rbacService.addSystemRoleGrants('super-admin', keys);
  if (added > 0) {
    logger.info(
      // `grants`, not `keys`: the logger redacts any `keys` field (the register's key codes, §5.4).
      { added, grants: keys.length },
      'atm: super-admin widened with the ATM grants (pre-existing install)',
    );
  }
  await ensureAtmCrewTemplates();
  await migrateAtmIndexes();
  const backfilled = await migrateAtmLegacyTimestamps();
  if (backfilled.versioned > 0 || backfilled.timestamped > 0) {
    logger.info(
      backfilled,
      'atm: legacy machine and label rows given their version and timestamps',
    );
  }
  await migrateAtmCrewLists();
  await importAtmCrewLists();
  await seedAtmBankCatalog();
  await backfillBankLabelCodes();
  await recoverAreaFormerNames();
  await backfillAtmAreaLabels();
};
