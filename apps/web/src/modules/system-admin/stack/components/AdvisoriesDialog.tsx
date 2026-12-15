// The advisories behind one row's security badge: each one, worst first, with what it is against,
// how the row reaches it, where it is fixed, and whether a waiver covers it.
//
// What the registries say is shown as they say it — in English, `lang="en"` and left to right — and
// never as markup: React escapes every string, and an advisory's link is shown only when the API
// kept it (https on a known advisory host); otherwise the advisory is text. A package name or a
// version inside an Arabic sentence is isolated left to right (`ltrIsolate`).
//
// Focus: the shared `Dialog` neither moves focus into the panel nor traps or restores it. This one
// moves focus to its list when it opens and gives it back to whatever opened it (the security
// badge) when it closes; Tab is still not trapped inside — that is the shared dialog's to add.
import { useEffect, useRef } from 'react';
import { type Locale, type SoftwareComponentDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Badge, Dialog, StatusBadge } from '../../../../shared/ui';
import { ExternalLinkIcon } from '../../../../shared/ui/icons';
import { formatDate } from '../../../../shared/lib/format';
import { SECURITY_TONE, ltrIsolate, shownTone, sortAdvisories } from '../lib/stack-status';

/** A `YYYY-MM-DD` day as the reader writes dates, the same day wherever the browser is. */
export const dayText = (ymd: string, locale: Locale): string =>
  formatDate(`${ymd}T00:00:00.000Z`, locale, { dateStyle: 'medium', timeZone: 'UTC' });

export const AdvisoriesDialog = ({
  row,
  onClose,
}: {
  row: SoftwareComponentDto | null;
  onClose: () => void;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const listRef = useRef<HTMLUListElement>(null);
  const openFor = row?.id ?? null;
  useEffect(() => {
    if (openFor === null) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    listRef.current?.focus();
    return () => {
      if (opener?.isConnected === true) opener.focus();
    };
  }, [openFor]);
  if (row === null) return null;
  const advisories = sortAdvisories(row.security.advisories);

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('systemAdmin.stack.advisories.title', { name: ltrIsolate(row.name) })}
    >
      <ul ref={listRef} tabIndex={-1} className="space-y-3 focus:outline-none">
        {advisories.map((advisory) => (
          <li
            key={`${advisory.package}@${advisory.version}:${advisory.id}`}
            className="rounded-md border border-slate-200 p-3 dark:border-slate-800"
          >
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                tone={shownTone(SECURITY_TONE[advisory.severity], row)}
                label={t(`systemAdmin.stack.security.${advisory.severity}`)}
              />
              <bdi dir="ltr" className="font-mono text-xs text-slate-700 dark:text-slate-200">
                {advisory.id}
              </bdi>
              {advisory.waivedUntil !== null && (
                <Badge size="sm" tone="neutral">
                  {t('systemAdmin.stack.security.waived', {
                    date: dayText(advisory.waivedUntil, locale),
                  })}
                </Badge>
              )}
            </div>

            <p lang="en" dir="ltr" className="mt-2 text-sm text-slate-800 dark:text-slate-100">
              {advisory.title}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <bdi dir="ltr" className="font-mono">
                {advisory.package}@{advisory.version}
              </bdi>
              <span>
                {advisory.path === 'direct'
                  ? t('systemAdmin.stack.advisories.direct')
                  : t('systemAdmin.stack.advisories.via', {
                      package: ltrIsolate(advisory.package),
                    })}
              </span>
              {advisory.fixedIn.length > 0 && (
                <span>
                  {t('systemAdmin.stack.advisories.fixedIn', {
                    versions: ltrIsolate(advisory.fixedIn.join(', ')),
                  })}
                </span>
              )}
              {advisory.aliases.length > 0 && (
                <bdi dir="ltr" className="font-mono">
                  {advisory.aliases.join(' · ')}
                </bdi>
              )}
            </div>

            {advisory.url !== null && (
              <a
                href={advisory.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline dark:text-brand-300"
              >
                {t('systemAdmin.stack.advisories.open')}
                <span className="sr-only">{t('systemAdmin.stack.advisories.newTab')}</span>
                <ExternalLinkIcon className="h-3.5 w-3.5" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
};
