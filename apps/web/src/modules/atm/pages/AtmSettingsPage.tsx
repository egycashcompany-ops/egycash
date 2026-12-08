// /atm/settings — «إعدادات الصراف الآلي»: the things about ATM that are one fact for the
// whole company, so all sit behind `atmSettings.manage` (organization scope on the server):
//   · the Banque Misr maintenance mailbox the central reader polls, and the branches it files
//     mail for — switched on one at a time, Mohandessin first (the owner, 2026-10-28);
//   · the branches that work as one in ATM — October as Mohandessin;
//   · whose names the leader pickers offer — the ATM department, by name or as ticked;
//   · the HR job titles of the ATM crew — whom «القادة والأخصائيون» lists (2026-12-08, §21);
//   · how every ATM page reads — the text size, bold or not, the tables' lines (2026-11-03);
//   · the old system's history, copied into each branch (2026-11-25).
// A THIN shell, as the register import page is: the header carries the title only
// (page-header-has-no-subtitle.spec.ts) and the work lives in `components/settings/*`. It reads no
// URL parameter, so the remembered-filters census files it as not filter-capable.
import { useT } from '../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { BranchLinksCard } from '../components/settings/BranchLinksCard';
import { CrewJobTitlesCard } from '../components/settings/CrewJobTitlesCard';
import { DisplaySettingsCard } from '../components/settings/DisplaySettingsCard';
import { LeaderDepartmentsCard } from '../components/settings/LeaderDepartmentsCard';
import { LegacyHistoryCard } from '../components/settings/LegacyHistoryCard';
import { MailboxSettingsCard } from '../components/settings/MailboxSettingsCard';

export const AtmSettingsPage = (): JSX.Element => {
  const t = useT();
  return (
    <PageContainer>
      <PageHeader title={t('atm.settings.title')} />
      <div className="space-y-4">
        <MailboxSettingsCard />
        <BranchLinksCard />
        <LeaderDepartmentsCard />
        <CrewJobTitlesCard />
        <DisplaySettingsCard />
        <LegacyHistoryCard />
      </div>
    </PageContainer>
  );
};
