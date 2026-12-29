// «عايزك تضيف Toggle جنب الطباعة فوق بين المقر الرئيسي والأفرع يبدل بين الهيكلين» (design §12). Drawn as
// the interview queue draws its list and board switch in the same place, the header's actions.
import { ORG_STRUCTURES, type OrgStructure } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';

export const StructureSwitch = ({
  value,
  onChange,
}: {
  value: OrgStructure;
  onChange: (next: OrgStructure) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t('organization.chart.structure.label')}
      className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
    >
      {ORG_STRUCTURES.map((structure) => (
        <button
          key={structure}
          type="button"
          aria-pressed={value === structure}
          onClick={() => onChange(structure)}
          className={cn(
            'rounded-md px-3 py-1 text-xs font-medium',
            value === structure
              ? 'bg-brand-600 text-white'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200',
          )}
        >
          {t(`organization.chart.structure.${structure}`)}
        </button>
      ))}
    </div>
  );
};
