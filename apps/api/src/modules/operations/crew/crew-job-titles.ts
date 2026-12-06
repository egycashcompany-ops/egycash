// §18 (docs/12-planning/atm-crew-board.md) — who holds a cash-transfer crew job title, for the two
// crew saves (the day's board and the standing crew). The owner, 2026-12-06: «دى انواع القادة وانواع
// الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال». The rule is the contracts' (`isCitCrewJobTitle`:
// «قائد طاقم», «أخصائي نقل أموال» or «اخصائى نقل اموال مندوب خ…»), read on the title's NAME in the
// organization catalogue — the names the pool's «الوظيفة» shows (`crew-requirements.service.ts`), so
// the pool and the saves cannot disagree. Nobody without a job title holds one.
import { isCitCrewJobTitle } from '@ecms/contracts';
import { jobTitleRepository } from '../../../platform/organization';

/**
 * The answer for these people's job titles, read in ONE read of the catalogue: does a title id name
 * a cash-transfer crew title? None asked → nothing read.
 */
export const citCrewTitled = async (
  people: readonly { jobTitleId: string | null }[],
): Promise<(jobTitleId: string | null | undefined) => boolean> => {
  const ids = [
    ...new Set(people.flatMap((person) => (person.jobTitleId === null ? [] : [person.jobTitleId]))),
  ];
  if (ids.length === 0) return () => false;
  const crewTitles = new Set(
    (await jobTitleRepository.findByIdsSystem(ids))
      .filter((title) => isCitCrewJobTitle(title.name.ar))
      .map((title) => String(title._id)),
  );
  return (jobTitleId) => jobTitleId != null && crewTitles.has(jobTitleId);
};
