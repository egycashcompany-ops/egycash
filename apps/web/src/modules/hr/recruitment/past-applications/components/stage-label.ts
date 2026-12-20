// A stage in the reader's words: the round or the phase by its own name, else the stage's.
import { type ApplicationStageDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { localized } from '../../../../../shared/lib/format';

export const useStageLabel = (): ((stage: ApplicationStageDto) => string) => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  return (stage) =>
    stage.name === null ? t(`recruitment.step.${stage.kind}`) : localized(stage.name, locale);
};
