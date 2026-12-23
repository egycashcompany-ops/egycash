// The words of the crew plan's notices (docs/12-planning/atm-crew-board.md §25). Each says the day and
// no more — no van, no line, no colleague: a phone shows it locked, and the card behind the login is
// where the row is read. The planners' own names the branch too, by its Arabic name in both languages:
// a declared variable is said in each (the template screen's rule). Ensured at boot (atm.seed.ts); an administrator may reword them after.
import { AtmCrewTemplates, type CreateNotificationTemplate } from '@ecms/contracts';
import { notificationTemplateService } from '../../../platform/notifications';

const forCrew = (
  key: string,
  subject: { ar: string; en: string },
  body: { ar: string; en: string },
): CreateNotificationTemplate => ({
  key,
  category: 'atm',
  priority: 'normal',
  subject,
  body,
  channels: ['inApp', 'push'],
  variables: ['date'],
  defaultExpiryHours: null,
});

export const ATM_CREW_NOTICE_TEMPLATES: readonly CreateNotificationTemplate[] = [
  forCrew(
    AtmCrewTemplates.Out,
    { ar: 'تشغيلتك جاهزة', en: 'Your crew plan is ready' },
    {
      ar: 'نزلت تشغيلة يوم {{date}}، ومكانك فيها معروض في الصفحة الرئيسية.',
      en: 'The crew plan of {{date}} is out; your place on it is on your home page.',
    },
  ),
  forCrew(
    AtmCrewTemplates.Changed,
    { ar: 'تغيّرت تشغيلتك', en: 'Your crew plan changed' },
    {
      ar: 'تغيّر مكانك في تشغيلة يوم {{date}}، والمكان الجديد معروض في الصفحة الرئيسية.',
      en: 'Your place on the crew plan of {{date}} changed; the new one is on your home page.',
    },
  ),
  forCrew(
    AtmCrewTemplates.Off,
    { ar: 'لست في التشغيلة', en: 'You are off the crew plan' },
    {
      ar: 'لم تعد ضمن تشغيلة يوم {{date}}.',
      en: 'You are no longer on the crew plan of {{date}}.',
    },
  ),
  {
    key: AtmCrewTemplates.NotSaved,
    category: 'atm',
    priority: 'normal',
    subject: { ar: 'تشغيلة الصراف الآلي لم تُحفظ', en: 'The ATM crew plan is not saved' },
    body: {
      ar: 'حان وقت نزول تشغيلة يوم {{date}} في فرع {{branch}} ولم تُحفظ بعد. تنزل للقادة والأخصائيين فور حفظها.',
      en: 'The crew plan of {{date}} at {{branch}} is due and is not saved yet. It goes out to the leaders and specialists once it is saved.',
    },
    channels: ['inApp', 'push'],
    variables: ['date', 'branch'],
    defaultExpiryHours: 24,
  },
];

export const ensureAtmCrewTemplates = async (): Promise<void> => {
  for (const template of ATM_CREW_NOTICE_TEMPLATES) {
    await notificationTemplateService.ensure(template);
  }
};
