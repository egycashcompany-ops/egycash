// The ONE place ATM touches Operations (docs/12-planning/atm-crew-board.md §8.3, §2.3, D5).
//
// «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — the ATM crew board's «القطاع»,
// «الاتجاه» and «النوع» are Operations' reference data: «القطاعات», «المناطق» and «أنواع التشغيل» on
// «البيانات المرجعية». ATM reads them HERE, inside its own board payload, so an ATM reader needs only
// the ATM key; it copies none of them, and «الاتجاه» is stored by the CIT board's own rule.
//
// READ functions only, over the catalogs' own repositories and Operations' own mappers — nothing of
// the crew boards, no setting and no service that writes. A source spec pins the imports
// (operations-boundary.spec.ts), and an ESLint `no-restricted-imports` block makes this file the only
// one under `modules/atm/` that may import from `modules/operations`.
import { type OperationsSectorDto, type OperationsShiftTypeDto } from '@ecms/contracts';
import { operationsAreaRepository } from '../operations/areas/area.repository';
import { operationsSectorRepository } from '../operations/sectors/sector.repository';
import { bySectorOrder } from '../operations/sectors/sector.service';
import { operationsShiftTypeRepository } from '../operations/shift-types/shift-type.repository';
import { byShiftTypeOrder } from '../operations/shift-types/shift-type.service';
import { toSectorDto, toShiftTypeDto } from '../operations/operations.mappers';

/** «المناطق» — the active areas' names: what «الاتجاه» offers and respells (Round 20). */
export const activeAreaNames = (): Promise<string[]> => operationsAreaRepository.activeNames();

/** «القطاعات» — every live sector, archived included (a row keeps one), in the catalog's order. */
export const sectorsInOrder = async (): Promise<OperationsSectorDto[]> =>
  (await operationsSectorRepository.listAll()).sort(bySectorOrder).map(toSectorDto);

/** Of these sectors, the live ones and whether each is active — one read for a whole save. */
export const sectorsByIds = async (
  ids: readonly string[],
): Promise<{ id: string; isActive: boolean }[]> =>
  (await operationsSectorRepository.findLiveByIds(ids)).map((sector) => ({
    id: String(sector._id),
    isActive: sector.isActive,
  }));

/** «أنواع التشغيل» — every live type, archived included, in the catalog's order. */
export const shiftTypesInOrder = async (): Promise<OperationsShiftTypeDto[]> =>
  (await operationsShiftTypeRepository.listAll()).sort(byShiftTypeOrder).map(toShiftTypeDto);

/** Of these types, the live ones and whether each is active — one read for a whole save. */
export const shiftTypesByIds = async (
  ids: readonly string[],
): Promise<{ id: string; isActive: boolean }[]> =>
  (await operationsShiftTypeRepository.findLiveByIds(ids)).map((type) => ({
    id: String(type._id),
    isActive: type.isActive,
  }));

/**
 * «الاتجاه» as the CIT board stores it, exactly: an unchanged direction kept as written, a new one
 * naming areas respelled as the areas spell them, anything else stored as typed up to 80 characters
 * (400 `TOO_BIG`), never one naming nothing (400 `TOO_SMALL`).
 */
export { directionResolver, type DirectionToStore } from '../operations/crew/crew-direction';
