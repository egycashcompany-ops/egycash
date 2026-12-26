// The module's notices (design §12.2, M2.4 and M2.5), in the app and by email, each in both languages.
// A notice carries the document's number, or a term's last day; no price and no client's name.
import { MarketingTemplates } from '@ecms/contracts';
import { notificationTemplateService } from '../../platform/notifications';

type Template = Parameters<typeof notificationTemplateService.ensure>[0];

const TEMPLATES: readonly Pick<Template, 'key' | 'category' | 'subject' | 'body' | 'variables'>[] =
  [
    {
      key: MarketingTemplates.AwaitingDecision,
      category: 'approval',
      subject: { ar: 'عقد بانتظار قرارك', en: 'Contract awaiting your decision' },
      body: {
        ar: 'العقد {{number}} بانتظار قرارك.',
        en: 'Contract {{number}} is awaiting your decision.',
      },
      variables: ['number'],
    },
    {
      key: MarketingTemplates.Approved,
      category: 'workflow',
      subject: { ar: 'تم اعتماد عقد', en: 'Contract approved' },
      body: { ar: 'تم اعتماد العقد {{number}}.', en: 'Contract {{number}} was approved.' },
      variables: ['number'],
    },
    {
      key: MarketingTemplates.Rejected,
      category: 'workflow',
      subject: { ar: 'تم رفض عقد', en: 'Contract rejected' },
      body: {
        ar: 'تم رفض العقد {{number}}، وسبب الرفض مكتوب في صفحته.',
        en: 'Contract {{number}} was rejected; the reason is on its page.',
      },
      variables: ['number'],
    },
    {
      key: MarketingTemplates.ReadyToSign,
      category: 'workflow',
      subject: { ar: 'عقد جاهز للتوقيع', en: 'Contract ready to be signed' },
      body: {
        ar: 'العقد {{number}} معتمد، وبانتظار تسجيل توقيعه.',
        en: 'Contract {{number}} is approved, and its signing is to be recorded.',
      },
      variables: ['number'],
    },
    {
      key: MarketingTemplates.TermEnding,
      category: 'workflow',
      subject: { ar: 'مدة عقد قاربت على الانتهاء', en: 'A contract’s term is about to end' },
      body: {
        ar: 'تنتهي مدة العقد {{number}} في {{endsOn}}.',
        en: 'The term of contract {{number}} ends on {{endsOn}}.',
      },
      variables: ['number', 'endsOn'],
    },
  ];

export const ensureMarketingTemplates = async (): Promise<void> => {
  for (const template of TEMPLATES) {
    await notificationTemplateService.ensure({
      ...template,
      priority: 'normal',
      channels: ['inApp', 'email'],
      defaultExpiryHours: null,
    });
  }
};
