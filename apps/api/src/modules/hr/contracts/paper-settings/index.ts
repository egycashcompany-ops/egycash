// Public surface of «بيانات الشركة في أوراق التعيين» (A29) — the company's facts the hiring papers
// print. The routes live beside the branding profile's, in `contract-template.routes.ts`.
export {
  HIRING_PAPER_SETTINGS_GRANT,
  canEditHiringPaperSettings,
  hiringPaperSettingsService,
  hiringPaperSettingsValues,
  toHiringPaperSettingsDto,
} from './hiring-paper-settings.service';
export {
  HIRING_PAPER_SETTINGS_KEY,
  HiringPaperSettingsModel,
  ensureHiringPaperSettingsIndexes,
  type HiringPaperSettingsDoc,
} from './hiring-paper-settings.model';
export { hiringPaperSettingsRepository } from './hiring-paper-settings.repository';
