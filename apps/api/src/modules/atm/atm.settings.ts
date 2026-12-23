// ATM settings — declared at module load, before boot resolves any value.
import { z } from 'zod';
import {
  ATM_DEFAULT_BANK_LABELS_SETTING,
  ATM_DEFAULT_DISPLAY,
  AtmDisplaySettingSchema,
  AtmBranchLinksSettingSchema,
  AtmRegisterBankLabelsSettingSchema,
  AtmBankCodeSchema,
  AtmRegisterBranchCodesSettingSchema,
  AtmSettingKeys,
  ATM_CREW_JOB_TITLES_MAX,
  ATM_CREW_RELEASE_NONE,
  AtmCrewReleaseSettingSchema,
  objectId,
  utf16Max,
} from '@ecms/contracts';
import { declareSetting } from '../../platform/settings';

export const registerAtmSettings = (): void => {
  declareSetting({
    key: AtmSettingKeys.Display,
    // The owner (2026-11-03): «خلى حجم الكلام فى الصفحات وإذا كان Bold أو لأ + درجة لون خطوط
    // الجداول .. أقدر أتحكم فيها من /atm/settings».
    description:
      "How every ATM page reads: the text size (a percentage of the app's own, 100 as always), " +
      "every text bold or not, and how dark the tables' lines are drawn. Set on /atm/settings, " +
      '«شكل الصفحات»; changes nothing about the data.',
    schema: AtmDisplaySettingSchema,
    defaultValue: ATM_DEFAULT_DISPLAY,
    // Organization only: one look for every ATM page, as the rest of /atm/settings is one fact
    // about the company.
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: AtmSettingKeys.MaintenanceLeaderDepartmentIds,
    description:
      'HR department ids whose employees populate the leader pickers (the maintenance close and ' +
      'both kinds of edit dialog) and, while no ATM crew job title is set (atm.crewJobTitleIds), ' +
      '«القادة والأخصائيون», each in their branch; of them, the ATM crew board offers only those ' +
      'whose role is set there. The legacy hardcoded the ' +
      'department NAME "الصراف الالى" ' +
      '(contad_app.js:1110-1112). Empty means that rule: every active department named for ATM ' +
      '("الصراف الآلي", "ATM"). A non-empty list replaces it — only the departments listed are ' +
      'used, as ticked: a branch whose department copy is not ticked has no crew on the board. ' +
      'Ticked on /atm/settings, «موظفو الصراف الآلي — قائمة القائد», which shows the effect.',
    schema: z.array(objectId()).max(50),
    defaultValue: [],
    // Organization only: who staffs the ATM department is one fact about the company, not a
    // per-branch opinion (the operations CrewDepartmentIds precedent).
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: AtmSettingKeys.CrewJobTitleIds,
    // The owner (2026-12-08): «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير
    // القطاع يظهر فى شاشة», and the titles «أعلّم عليها في الإعدادات» — ticked on the card, never
    // written in code (docs/12-planning/atm-crew-board.md §21, RT-1). Cash transfer never reads it:
    // «نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك» (§21, G-35).
    description:
      'HR job-title ids of the ATM crew. While it holds ids, «القادة والأخصائيون» lists every ' +
      'employed holder of one of them, each in their branch and whatever their department, and ' +
      'the ATM crew board offers only those whose role is set there. Cash transfer does not ' +
      'read it: a holder in a cash-transfer department is offered there as before. Empty means ' +
      'the departments of atm.maintenanceLeaderDepartmentIds decide, as before. A ticked title ' +
      'made inactive or deleted in HR since still counts. Ticked on /atm/settings, «طاقم الصراف ' +
      'الآلي — الوظائف», which shows how many hold them.',
    schema: z.array(objectId()).max(ATM_CREW_JOB_TITLES_MAX),
    defaultValue: [],
    // Organization only: who is the ATM crew is one fact about the company, as the leader list's
    // departments are.
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: AtmSettingKeys.CrewRelease,
    // The owner (2026-12-23): «عاوز لما اعمل التشغيله يبقى فيه زرار فوق بحدد الوقت اللى المفروض
    // التشغيلة تروح فيه للقادة والاخصائيين … والوقت دا بختاره مره واحده واقدر اعدل عليه بس ادام
    // اخترت يفضل موجود» (docs/12-planning/atm-crew-board.md §25).
    description:
      "When a branch's saved ATM crew plan goes out to its leaders and specialists: each sees " +
      "their own row on their ECMS home page and is told. `time` is Cairo's clock, 'HH:mm' " +
      '(null: the plan goes to nobody); `dayBefore` — on the day before the plan’s own, or on the ' +
      'day itself. Set on the ATM crew board by whoever plans that branch (atmCrew.plan).',
    schema: AtmCrewReleaseSettingSchema,
    defaultValue: ATM_CREW_RELEASE_NONE,
    // Branch only: «كل فرع لوحده» — each branch plans its own board, at its own hour.
    allowedScopes: ['branch'],
  });
  declareSetting({
    key: AtmSettingKeys.MailBranchCategories,
    description:
      "branchId → the mailbox category that marks a maintenance mail as that branch's. The " +
      'legacy reader tagged everything with one hard-coded "Green Category" ' +
      '(Automation/src/index.js:224), which worked while each branch had its own reader; one ' +
      'central reader needs the tag to say which branch. Empty means nothing is tagged — the ' +
      'message is still marked read, because the ticket is the record and the tag a convenience.',
    schema: z
      .array(
        z
          .object({ branchId: objectId(), category: z.string().min(1).check(utf16Max(64)) })
          .strict(),
      )
      .max(100),
    defaultValue: [],
    // Organization only: which colour means which branch is one fact about one shared mailbox.
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: AtmSettingKeys.RegisterBranchCodes,
    description:
      "The register workbook's `EGYCASH-n` branch codes (column A of the ATMs sheet) → the ECMS " +
      'branch each one is (D4). Empty means no register receipt is possible (DEC-10) and the ' +
      'workbook import is blocked (`branchUnmapped`); nothing is guessed — which branch EGYCASH-7 ' +
      'is, is the administrator’s answer (EG-18). Read through `atm.branchLinks`: a code ' +
      'mapped to a branch linked to work as another is filed, shown and counted under that one.',
    schema: AtmRegisterBranchCodesSettingSchema,
    defaultValue: [],
    // Organization only: what a code on the owner's sheet means is one fact about the company.
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: AtmSettingKeys.RegisterBankLabels,
    description:
      'RETIRED — read once by the bank catalog seed (DEC-35). It mapped a register bank code → ' +
      'the bank label written on the Operations machine (`atm_machines.bankName`, D5); each ' +
      "catalog bank's own `opsLabel` does that now, edited on the register's banks dialog. Still " +
      'declared so a stored value keeps validating; changing it changes nothing.',
    schema: AtmRegisterBankLabelsSettingSchema,
    defaultValue: ATM_DEFAULT_BANK_LABELS_SETTING,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: AtmSettingKeys.SettlementBanks,
    description:
      'The banks the Settlements, Preparation and Control pages offer. Al Baraka first (S-10); a ' +
      'bank is added once its import profile exists (docs/12-planning/atm-settlements-phase1.md ' +
      '§7.4, DS-24). Codes of the bank catalog (DEC-35): a bank added there is plannable once it ' +
      'is listed here; a code the catalog does not know is ignored, an archived one still counts.',
    // The catalog's codes, not the six: a seventh bank is enabled exactly as the five non-BRK
    // banks are today. 50 is a ceiling on a hand-kept list, not a business rule.
    schema: z.array(AtmBankCodeSchema).max(50),
    defaultValue: ['BRK'],
    // Organization only: which banks the settlement pages offer is one fact about the company.
    allowedScopes: ['organization'],
  });
  // The owner (2026-10-28), for ATM only: «فرع أكتوبر شغال هو والمهندسين مع بعض بكل بياناتهم
  // والبيانات دي متسجله إنها المهندسين». Read on every ATM request (branch-links/link-context.ts).
  declareSetting({
    key: AtmSettingKeys.BranchLinks,
    description:
      'Branches that work as one in ATM: on an ATM request a user placed in `branchId` is ' +
      'answered as if placed in `actsAsBranchId` — they see its ATM data and what they write is ' +
      'filed under it; nothing outside ATM changes. Empty means no branch acts as another. ' +
      'Edited on /atm/settings, which also checks that both branches exist and are active.',
    schema: AtmBranchLinksSettingSchema,
    defaultValue: [],
    // Organization only: which branch works as which is one fact about the company.
    allowedScopes: ['organization'],
  });
};
