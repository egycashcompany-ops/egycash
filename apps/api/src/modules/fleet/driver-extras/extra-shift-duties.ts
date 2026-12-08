// «تمام الإضافي» — the boot's seed of the catalog «إضافي السائقين» picks «التمام» from. Called by
// `seedFleet`, after the go-live reset (which clears this kind, so a reset database is planted
// again on the same boot).
import { fleetCatalogItemService } from '../catalogs/catalog-item.service';
import { fleetCatalogItemRepository } from '../catalogs/catalog-item.repository';

/** «تمام الإضافي» as the owner named it — what the list holds the first time it is read. */
export const EXTRA_SHIFT_DUTIES: readonly { ar: string; en: string }[] = [
  { ar: 'ATM', en: 'ATM' },
  { ar: 'عمليات', en: 'Operations' },
  { ar: 'احتياطي', en: 'Standby' },
];

/**
 * «تمام الإضافي»: what a driver's extra shift was on, so «إضافي السائقين» opens with the three the
 * owner named. Ordinary catalog data — renamable, archivable, extendable from /fleet/catalogs.
 *
 * ONCE, on the boot that finds the kind empty — archived and deleted items counted — and never
 * again. `ensure` looks an item up by its Arabic name among live ones, so a per-boot ensure would
 * put «عمليات» back after an admin renamed it to «عمليات خاصة» (or «احتياطي» after a spelling fix
 * to «احتياطى»): a second, active duty in the picker and its own column in the period's workbook,
 * on every deploy. What the department did to the list after it arrived is the list.
 */
export const seedExtraShiftDuties = async (): Promise<void> => {
  if (await fleetCatalogItemRepository.everHadKind('extraShiftDuty')) return;
  for (const name of EXTRA_SHIFT_DUTIES) {
    await fleetCatalogItemService.ensure({ kind: 'extraShiftDuty', name, countsForAlarm: false });
  }
};
