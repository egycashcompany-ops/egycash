// The three lists as ATM's boards read them (docs/12-planning/atm-crew-lists.md §5.3): read whole —
// a company's sectors, lines and types are a few hundred short rows — then cut to one branch.
import { type AtmCrewSectorDto, type AtmCrewTypeDto } from '@ecms/contracts';
import { type AtmCrewLineDoc } from './crew-line.model';
import { type LinesBySector } from './crew-line';
import {
  atmCrewLineRepository,
  atmCrewSectorRepository,
  atmCrewTypeRepository,
} from './crew-lists.repository';
import { type AtmCrewSectorDoc } from './crew-sector.model';
import { type AtmCrewTypeDoc } from './crew-type.model';

export const toAtmCrewTypeDto = (doc: AtmCrewTypeDoc): AtmCrewTypeDto => ({
  id: String(doc._id),
  name: doc.name,
  nameEn: doc.nameEn ?? null,
  colour: doc.colour ?? null,
  sortOrder: doc.sortOrder,
  isActive: doc.isActive,
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

export interface AtmCrewLists {
  sectors: readonly AtmCrewSectorDoc[];
  linesOf: LinesBySector;
  lineDocsOf: ReadonlyMap<string, readonly AtmCrewLineDoc[]>;
  types: readonly AtmCrewTypeDoc[];
}

/** Every live sector, line and type, stopped ones included, in their order. */
export const readAtmCrewLists = async (): Promise<AtmCrewLists> => {
  const [sectors, lines, types] = await Promise.all([
    atmCrewSectorRepository.inOrder(),
    atmCrewLineRepository.inOrder(),
    atmCrewTypeRepository.inOrder(),
  ]);
  const lineDocsOf = new Map<string, AtmCrewLineDoc[]>();
  for (const line of lines) {
    const id = String(line.sectorId);
    const of = lineDocsOf.get(id);
    if (of === undefined) lineDocsOf.set(id, [line]);
    else of.push(line);
  }
  return { sectors, linesOf: lineDocsOf, lineDocsOf, types };
};

/** Is this sector offered on the branch's board? Its own active one, or one with no branch (CL-4). */
const offeredOn = (sector: AtmCrewSectorDoc, branchId: string): boolean =>
  sector.isActive && (sector.branchId == null || String(sector.branchId) === branchId);

/** Sector id → whether the branch's board offers it — what a save asks of one newly chosen. */
export const offeredSectors = (lists: AtmCrewLists, branchId: string): Map<string, boolean> =>
  new Map(lists.sectors.map((sector) => [String(sector._id), offeredOn(sector, branchId)]));

/** Type id → whether it is active. */
export const activeTypes = (lists: AtmCrewLists): Map<string, boolean> =>
  new Map(lists.types.map((type) => [String(type._id), type.isActive]));

/** The sectors a branch's board offers, and any other one of its rows holds, each with its lines. */
export const boardSectors = (
  lists: AtmCrewLists,
  branchId: string,
  held: ReadonlySet<string>,
): AtmCrewSectorDto[] =>
  lists.sectors.flatMap((sector) => {
    const id = String(sector._id);
    const isActive = offeredOn(sector, branchId);
    if (!isActive && !held.has(id)) return [];
    return [
      {
        id,
        name: sector.name,
        nameEn: sector.nameEn ?? null,
        isActive,
        lines: (lists.lineDocsOf.get(id) ?? []).map((line) => ({
          id: String(line._id),
          name: line.name,
          isActive: line.isActive,
          formerKeys: [...line.formerKeys],
        })),
      },
    ];
  });

export const boardTypes = (lists: AtmCrewLists): AtmCrewTypeDto[] =>
  lists.types.map(toAtmCrewTypeDto);
