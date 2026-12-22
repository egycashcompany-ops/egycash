// The ONE place ATM touches Operations (docs/12-planning/atm-crew-board.md §8.3, §2.3, D5).
//
// ATM's crews have their own sectors, lines and types (crew-lists/, docs/12-planning/
// atm-crew-lists.md CL-2). What is still Operations' is read HERE: «المناطق» and the CIT board's store
// rule, for the «الاتجاه» of a row whose sector has no line yet (CL-6), and the cash-transfer types,
// for the copy ATM's own list began as.
//
// READ functions only, over the catalogs' own repositories and Operations' own mappers — nothing of
// the crew boards, no setting and no service that writes. A source spec pins the imports
// (operations-boundary.spec.ts), and an ESLint `no-restricted-imports` block makes this file the only
// one under `modules/atm/` that may import from `modules/operations`.
import { type OperationsShiftTypeDto } from '@ecms/contracts';
import { operationsAreaRepository } from '../operations/areas/area.repository';
import { operationsShiftTypeRepository } from '../operations/shift-types/shift-type.repository';
import { byShiftTypeOrder } from '../operations/shift-types/shift-type.service';
import { toShiftTypeDto } from '../operations/operations.mappers';

/** «المناطق» — the active areas' names: what such a row's «الاتجاه» offers and respells (Round 20). */
export const activeAreaNames = (): Promise<string[]> => operationsAreaRepository.activeNames();

/** «أنواع التشغيل» — every live cash-transfer type, archived included, in the catalog's order. */
export const shiftTypesInOrder = async (): Promise<OperationsShiftTypeDto[]> =>
  (await operationsShiftTypeRepository.listAll()).sort(byShiftTypeOrder).map(toShiftTypeDto);

/**
 * «الاتجاه» as the CIT board stores it, exactly: an unchanged direction kept as written, a new one
 * naming areas respelled as the areas spell them, anything else stored as typed up to 80 characters
 * (400 `TOO_BIG`), never one naming nothing (400 `TOO_SMALL`).
 */
export { directionResolver, type DirectionToStore } from '../operations/crew/crew-direction';
