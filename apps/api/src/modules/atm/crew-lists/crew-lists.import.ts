// The owner's sheets, once: «انا مديك الشيتات اصلا عشان انت تضيفها» (2026-12-22) — the branches' sectors
// and their lines, loaded into «القطاعات والخطوط» at boot (docs/12-planning/atm-crew-lists.md §4.2).
//
// THE NAMES ARE NOT HERE. They arrive in the service's private variable ATM_CREW_LISTS_IMPORT, set for
// one release and removed after it; the repository is no place for a sheet's content (railway-deployment
// §4c). The list as JSON: `[{ "branch": "<اسم الفرع>", "sector": "<اسم القطاع>", "lines": ["…"] }]`.
//
// ALL OR NONE, AND ONCE. A branch is found by its Arabic name; a list that names one that is not there, or
// two, writes nothing and says so. So does a list any of whose sectors its branch holds already: it was
// loaded, or somebody typed it — either way what stands is theirs, and a later boot never brings back
// what they renamed. The logs carry counts and places in the list, never a sector's or a line's name.
import { z } from 'zod';
import { CreateAtmCrewSectorSchema, foldOperationsAreaName } from '@ecms/contracts';
import { env } from '../../../infrastructure/config/env';
import { logger } from '../../../infrastructure/logging/logger';
import { userService } from '../../../platform/users';
import { atmCrewActiveBranches } from '../crew/crew-branch';
import { atmCrewListsService } from './crew-lists.service';

const { name, lines } = CreateAtmCrewSectorSchema.shape;
const ImportSchema = z
  .array(z.object({ branch: z.string().trim().min(1), sector: name, lines }).strict())
  .min(1)
  .max(200);

const parsed = (text: string): z.infer<typeof ImportSchema> | null => {
  try {
    const result = ImportSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
};

/** «فرع المهندسين» and «المهندسين» are one branch. */
const branchKey = (value: string): string => foldOperationsAreaName(value).replace(/^فرع /, '');

export const importAtmCrewLists = async (
  text: string = env.ATM_CREW_LISTS_IMPORT,
): Promise<void> => {
  if (text.trim() === '') return;
  const list = parsed(text);
  if (list === null) {
    logger.error('atm: ATM_CREW_LISTS_IMPORT is not a list of sectors — nothing was added');
    return;
  }
  const branches = await atmCrewActiveBranches();
  const found = list.map(({ branch }) =>
    branches.filter((one) => branchKey(one.name.ar) === branchKey(branch)),
  );
  const unknown = found.flatMap((hits, at) => (hits.length === 1 ? [] : [at]));
  if (unknown.length > 0) {
    logger.error(
      { unknown, branches: branches.map((branch) => branch.name.ar) },
      'atm: ATM_CREW_LISTS_IMPORT names a branch that is not one active branch — nothing was added',
    );
    return;
  }
  const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
  if (admin === null) {
    logger.error('atm: no seeded admin to author the crew lists — nothing was added');
    return;
  }
  const result = await atmCrewListsService.importSectors(
    list.map((item, at) => ({
      branchId: found[at]?.[0]?.id ?? '',
      name: item.sector,
      nameEn: null,
      lines: item.lines,
    })),
    String(admin._id),
  );
  logger.info(
    result,
    'held' in result
      ? 'atm: the sectors of ATM_CREW_LISTS_IMPORT are there already — left as they are'
      : 'atm: crew lists added from ATM_CREW_LISTS_IMPORT — the variable can be removed',
  );
};
