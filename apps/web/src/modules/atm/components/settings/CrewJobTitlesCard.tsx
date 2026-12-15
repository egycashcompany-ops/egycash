// «طاقم الصراف الآلي — الوظائف»: the HR job titles whose holders are the ATM crew
// (`atm.crewJobTitleIds`; docs/12-planning/atm-crew-board.md §21, RT-1–RT-3).
//
// The owner (2026-12-08): «atm/crew-roles عاوز اى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع
// يظهر فى شاشة», and asked how the titles are chosen: «أعلّم عليها في الإعدادات». So the titles are
// ticked here, from HR's own list of active job titles — a title added later is a tick, never a
// release, and no title's name is written in code. While any is ticked, «القادة والأخصائيون» (and so
// the ATM crew board) lists every holder of one of them, each in their branch and whatever their
// department. Cash transfer does not read them (§21, G-35: «نقل الاموال ليه قادة واخصائيين تانيين
// ملكش دعوة به دلوقتى»). None ticked: the leader list's departments decide, as before; «استخدام
// موظفي قائمة القائد» returns to them.
//
// The leader card's frame (LeaderDepartmentsCard): title, hint, the field, the count, the buttons. A
// stored title retired in HR since is read as saved — its holders stay the crew — so it is listed
// after the active ones with its tag, and can be unticked. The ids are compared as the server
// answers them, lower case. The server answers `atmSettings.manage` at organization scope, as the
// page's other cards.
import { useEffect, useState } from 'react';
import {
  type AtmCrewRetiredJobTitleDto,
  type Locale,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../../store';
import { useT } from '../../../../platform/localization/useT';
import { Card, CardBody, CardHeader } from '../../../../shared/ui/Card';
import { Button } from '../../../../shared/ui/Button';
import { Badge } from '../../../../shared/ui/Badge';
import { MultiSelect, type MultiSelectOption } from '../../../../shared/ui/MultiSelect';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { localized } from '../../../../shared/lib/format';
import { useJobTitleReferenceOptions } from '../../../organization/shared/references';
import { useAtmCrewJobTitles, useSaveAtmCrewJobTitles } from '../../api/settings-queries';
import { sameIds } from './LeaderDepartmentsCard';

/**
 * Pure: the field's options — HR's active job titles, each named in the locale and sorted by the
 * Arabic name (as HR's own job-title filter lists them), then each stored title that is not active,
 * tagged «موقوفة» or «غير موجودة», a nameless one «وظيفة غير معروفة». Ids lower-cased, as the server
 * answers the stored ones.
 */
export const crewJobTitleOptions = (
  active: readonly OrgUnitOptionDto[],
  retired: readonly AtmCrewRetiredJobTitleDto[],
  locale: Locale,
  t: (key: string) => string,
): MultiSelectOption[] => [
  ...[...active]
    .sort((a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'))
    .map((title) => ({ value: title.id.toLowerCase(), label: localized(title.name, locale) })),
  ...retired.map((title) => ({
    value: title.id.toLowerCase(),
    label:
      title.name === null ? t('atm.settings.crewTitles.unknown') : localized(title.name, locale),
    tag: (
      <Badge tone="warning">
        {t(
          title.status === 'inactive'
            ? 'atm.settings.crewTitles.inactive'
            : 'atm.settings.crewTitles.missing',
        )}
      </Badge>
    ),
  })),
];

export const CrewJobTitlesCard = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const query = useAtmCrewJobTitles();
  const titles = useJobTitleReferenceOptions();
  const save = useSaveAtmCrewJobTitles();

  const stored = query.data?.jobTitleIds ?? [];
  const [draft, setDraft] = useState<string[]>(stored);
  // Follow the server once it answers, and after every save — keyed on CONTENT, as the leader card.
  const storedSignature = [...stored].sort().join(',');
  const [followed, setFollowed] = useState<string | null>(null);
  useEffect(() => {
    if (followed === storedSignature) return;
    setFollowed(storedSignature);
    setDraft(stored);
  }, [storedSignature, followed, stored]);

  const write = (jobTitleIds: string[]): void => {
    save.mutate(
      { jobTitleIds },
      // A refused save is toasted by the global handler — the save declares no `onError`.
      {
        onSuccess: (saved) => {
          setFollowed([...saved.jobTitleIds].sort().join(','));
          setDraft(saved.jobTitleIds);
          toast.success(t('atm.settings.crewTitles.saved'));
        },
      },
    );
  };

  const failed = query.isError ? query : titles.isError ? titles : null;

  return (
    <Card>
      <CardHeader
        title={t('atm.settings.crewTitles.title')}
        description={t('atm.settings.crewTitles.hint')}
      />
      <CardBody className="space-y-4">
        {failed !== null ? (
          <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
        ) : query.isPending || titles.isPending ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
        ) : (
          <>
            <MultiSelect
              label={t('atm.settings.crewTitles.label')}
              options={crewJobTitleOptions(titles.data ?? [], query.data?.retired ?? [], locale, t)}
              value={draft}
              onChange={(next) => setDraft(next.map((id) => id.toLowerCase()))}
              showSelectedValues
              chips
              // Fifteen titles picked must leave the list room to pick a sixteenth (2026-12-14).
              chipsScroll
              fullWidth
              // The list as wide as the box: at the default 14rem fifteen picked titles stood one
              // per line and a title's end — «( موتوسيكل )», «( تحميل )» — was cut off (2026-12-14).
              panelWidth="w-full"
            />
            {draft.length === 0 && (
              <p
                className="text-xs text-slate-600 dark:text-slate-300"
                data-crew-titles-empty="true"
              >
                {t('atm.settings.crewTitles.empty')}
              </p>
            )}
            {stored.length > 0 && (
              <p
                className="text-sm text-slate-600 dark:text-slate-300"
                data-crew-titles-count="true"
              >
                {t('atm.settings.crewTitles.count', { count: query.data?.employees ?? 0 })}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {stored.length > 0 && (
                <Button
                  variant="ghost"
                  disabled={save.isPending}
                  onClick={() => write([])}
                  data-crew-titles-action="reset"
                >
                  {t('atm.settings.crewTitles.reset')}
                </Button>
              )}
              <Button
                loading={save.isPending}
                disabled={sameIds(draft, stored)}
                onClick={() => write(draft)}
                data-crew-titles-action="save"
              >
                {t('common.save')}
              </Button>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
};
