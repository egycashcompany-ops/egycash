// «يحتاج إلى تدخل» and «يحتاج إلى متابعة» — two shapes and two colours, never a colour alone.
import { type CompanyFigureLevel } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Badge } from '../../../shared/ui/Badge';
import { StrokeIcon } from '../../../shared/ui/StrokeIcon';
import { AlertIcon } from '../../../shared/ui/icons';
import { cn } from '../../../shared/lib/cn';

export type ProblemLevel = Exclude<CompanyFigureLevel, 'ok'>;

const CIRCLE = ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8v5M12 16h.01'] as const;

export const LevelIcon = ({
  level,
  className,
}: {
  level: ProblemLevel;
  className: string;
}): JSX.Element =>
  level === 'critical' ? (
    <StrokeIcon d={CIRCLE} className={className} />
  ) : (
    <AlertIcon className={className} />
  );

/** A figure past its limit: the figure in a chip that also says so to a screen reader. */
export const LevelChip = ({
  level,
  children,
}: {
  level: ProblemLevel;
  children: string;
}): JSX.Element => {
  const t = useT();
  return (
    <Badge tone={level === 'critical' ? 'danger' : 'warning'}>
      <LevelIcon level={level} className="h-3.5 w-3.5 shrink-0" />
      <span className="sr-only">{t(`executive.level.${level}`)}</span>
      <span className="whitespace-nowrap">{children}</span>
    </Badge>
  );
};

/** What the two chips mean, beside the table that uses them. */
export const LevelLegend = ({ className }: { className: string }): JSX.Element => {
  const t = useT();
  return (
    <span className={cn('flex-wrap items-center gap-2', className)} data-level-legend="">
      {(['critical', 'warn'] as const).map((level) => (
        <Badge key={level} tone={level === 'critical' ? 'danger' : 'warning'}>
          <LevelIcon level={level} className="h-3.5 w-3.5 shrink-0" />
          {t(`executive.level.${level}`)}
        </Badge>
      ))}
    </span>
  );
};
