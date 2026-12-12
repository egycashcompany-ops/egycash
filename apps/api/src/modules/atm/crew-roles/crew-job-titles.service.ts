// The HR job titles of the ATM crew — `atm.crewJobTitleIds`, ticked on /atm/settings «طاقم الصراف
// الآلي — الوظائف» (`GET/PUT /atm/crew-job-titles`; docs/12-planning/atm-crew-board.md §21, RT-1–RT-3).
//
// The owner, 2026-12-08: «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع
// يظهر فى شاشة», and asked how the titles are chosen: «أعلّم عليها في الإعدادات» — so a title added
// later is a tick here, never a release; no title's name is written in code. While the setting holds
// ids, «القادة والأخصائيون» (and so the ATM board) is every employed holder of one of them, each in
// their branch (`atmCrewPeople`); empty, the leader list's departments decide as before.
//
// The card is `atmSettings.manage` at organization scope (shared/settings-authority.ts), as the
// leader card is: who is the ATM crew is one fact about the company. Its save goes THROUGH the
// platform settings service (`asSettingsEditor`), so it is audited `platform.setting` like every
// other ATM setting. A stored title retired in HR since is read as saved — its holders stay the
// crew — and the card names it so it can be unticked (RT-3).
import {
  AtmSettingKeys,
  type AtmCrewJobTitlesDto,
  type AtmCrewRetiredJobTitleDto,
  type SaveAtmCrewJobTitles,
} from '@ecms/contracts';
import { listDirectoryEmployeesByJobTitles } from '../../../platform/directory';
import { jobTitleRepository, jobTitleService } from '../../../platform/organization';
import { settingsService } from '../../../platform/settings';
import { ValidationError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { asSettingsEditor, assertAtmSettingsManager } from '../shared/settings-authority';

const ORG_SUBJECT = { userId: null, branchId: null };

/** Lower-cased, each once, in the stored order. */
const tidy = (ids: readonly string[]): string[] => [...new Set(ids.map((id) => id.toLowerCase()))];

class AtmCrewJobTitlesService {
  /**
   * The stored ids, lower-cased, each once — the ONE ATM reader of the key (`atmCrewPeople`). A raw
   * write through System settings may hold capitals: `objectId()` takes A–F.
   */
  async configured(): Promise<string[]> {
    return tidy(
      await settingsService.resolve<string[]>(AtmSettingKeys.CrewJobTitleIds, ORG_SUBJECT),
    );
  }

  /** The card: the stored ids, the retired among them, and how many hold them now. */
  async get(ctx: AuthContext): Promise<AtmCrewJobTitlesDto> {
    assertAtmSettingsManager(ctx);
    const stored = await this.configured();
    const active = new Set(
      (await jobTitleService.options()).map((title) => title.id.toLowerCase()),
    );
    const retiredIds = stored.filter((id) => !active.has(id));

    // Deleted and inactive records alike (`findByIdsSystem` reads every state).
    const records = new Map(
      (await jobTitleRepository.findByIdsSystem(retiredIds)).map((record) => [
        String(record._id).toLowerCase(),
        record,
      ]),
    );
    const retired: AtmCrewRetiredJobTitleDto[] = retiredIds.flatMap(
      (id): AtmCrewRetiredJobTitleDto[] => {
        const record = records.get(id);
        if (record === undefined) return [{ id, name: null, status: 'missing' }];
        const name = { ar: record.name.ar, en: record.name.en };
        if (record.isDeleted) return [{ id, name, status: 'missing' }];
        return record.status === 'inactive' ? [{ id, name, status: 'inactive' }] : [];
      },
    );

    // Employed only (the seam's rule), company-wide, each once — the leader card's count.
    const holders = new Set(
      (await listDirectoryEmployeesByJobTitles(stored))
        .filter((employee) => employee.status !== 'exited')
        .map((employee) => employee.employeeId),
    );
    return { jobTitleIds: stored, retired, employees: holders.size };
  }

  /**
   * The ticked titles, replacing the stored list; `[]` returns to the leader list's departments.
   * 400 at the index naming a title that is not active — one already stored may stay, so a card
   * showing a title retired since can still be saved without unticking it first (the leader card's
   * rule, leaders.service.ts).
   */
  async save(input: SaveAtmCrewJobTitles, ctx: AuthContext): Promise<AtmCrewJobTitlesDto> {
    assertAtmSettingsManager(ctx);
    const [stored, active] = await Promise.all([this.configured(), jobTitleService.options()]);
    const allowed = new Set([...active.map((title) => title.id.toLowerCase()), ...stored]);
    // Judged in the body's own order, so the 400 names the entry the caller sent at that index;
    // only what is stored is deduplicated.
    const issues = input.jobTitleIds.flatMap((id, index) =>
      allowed.has(id.toLowerCase())
        ? []
        : [
            {
              field: `body.jobTitleIds.${String(index)}`,
              code: 'JOB_TITLE_NOT_ACTIVE',
              message: 'the job title does not exist or is not active',
            },
          ],
    );
    if (issues.length > 0) throw new ValidationError(issues);

    await settingsService.set(asSettingsEditor(ctx), {
      key: AtmSettingKeys.CrewJobTitleIds,
      scope: 'organization',
      value: tidy(input.jobTitleIds),
    });
    return this.get(ctx);
  }
}

export const crewJobTitlesService = new AtmCrewJobTitlesService();
