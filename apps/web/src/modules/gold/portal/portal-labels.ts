// The portal's own status words — the old portal's `ST` map (PortalApp.jsx:20), carried across.
//
// WHY NOT `gold-labels`. The staff screens read a confirmed receipt as «معتمد» and a reverted one as
// «مُتراجَع عنه»; the customer portal never did. It had its own short list — مؤكد / مُلغى for a
// document, نشط / مُرتجع for a key, بالخزينة / مُسلّمة / محوّلة / مؤرشفة for a bar — and that is
// what a customer who used the old portal reads. So the portal keeps its own words, and the staff
// screens keep theirs.
//
// Every key is a literal `t('gold.portal.status.…')` call rather than a template, so the portal's
// i18n spec (gold-portal-i18n.spec.ts) sees each one and checks it resolves in both languages.
import { type GoldBarStatus, type GoldDocumentStatus } from '@ecms/contracts';
import { barStatusLabel } from '../components/gold-labels';

type T = (key: string, params?: Record<string, string | number>) => string;

export const portalDocStatusLabel = (t: T, status: GoldDocumentStatus): string => {
  switch (status) {
    case 'draft':
      return t('gold.portal.status.draft');
    case 'confirmed':
      return t('gold.portal.status.confirmed');
    case 'reverted':
      return t('gold.portal.status.reverted');
  }
};

export const portalBarStatusLabel = (t: T, status: GoldBarStatus): string => {
  switch (status) {
    case 'in_vault':
      return t('gold.portal.status.in_vault');
    case 'delivered':
      return t('gold.portal.status.delivered');
    case 'transferred':
      return t('gold.portal.status.transferred');
    case 'archived':
      return t('gold.portal.status.archived');
    // The old map had no word for the rest (a `modified` bar printed its raw code); the staff
    // label is the honest fallback, never an English code on a customer's screen.
    default:
      return barStatusLabel(t, status);
  }
};

/** A key handover: نشط while the delegate holds it, مُرتجع once it is back. */
export const portalKeyStatusLabel = (t: T, status: string): string =>
  status === 'active' ? t('gold.portal.status.active') : t('gold.portal.status.returned');
