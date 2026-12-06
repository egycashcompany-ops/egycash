// نظرة عامة — what the customer has with us right now.
//
// Current inventory and confirmed movement, exactly as gold's overview computed it, restricted to
// this one customer by the server. Nothing here is a projection or an estimate.
import { useT } from '../../../../platform/localization/useT';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { fmtKilos, fmtNumber, fmtWeightValue } from '../../lib/gold-format';
import { BoxesGlyph, GemGlyph, GoldStatCard, ScaleGlyph } from '../../components/GoldStatCard';
import { useGoldPortalOverview } from '../api/portal-queries';
import { PortalSection } from '../PortalList';
import {
  ArrowDownToLineGlyph,
  ArrowUpFromLineGlyph,
  KeyRoundGlyph,
  RepeatGlyph,
  UsersGlyph,
} from '../portal-glyphs';

// The old overview's ten tiles (PortalApp.jsx:169-184), each with its glyph in a gold square and,
// under every weight, the same weight in kilos. `StatStrip` has no icon square of that shape and no
// line under the figure, so the tiles are the module's `GoldStatCard` — the old `Stat`, rebuilt —
// laid out in the old grids: four counts, then three weights, then three movement counts.
export const PortalOverviewPage = (): JSX.Element => {
  const t = useT();
  const { data, isLoading, isError, error, refetch } = useGoldPortalOverview();

  if (isLoading) return <LoadingState />;
  if (isError) {
    return (
      <ErrorState
        error={error}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const grams = (value: number | undefined): string =>
    t('gold.common.grams', { value: fmtWeightValue(value) });
  const kilos = (value: number | undefined): string =>
    t('gold.common.kilos', { value: fmtKilos(value) });

  return (
    <div className="space-y-6">
      <PortalSection title={t('gold.portal.overview.inventory')}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <GoldStatCard
            compact
            icon={GemGlyph}
            label={t('gold.portal.overview.bars')}
            value={fmtNumber(data?.totalBars)}
          />
          <GoldStatCard
            compact
            icon={BoxesGlyph}
            label={t('gold.portal.overview.drawers')}
            value={fmtNumber(data?.totalDrawers)}
          />
          <GoldStatCard
            compact
            icon={KeyRoundGlyph}
            label={t('gold.portal.overview.keys')}
            value={fmtNumber(data?.keysCount)}
          />
          <GoldStatCard
            compact
            icon={UsersGlyph}
            label={t('gold.portal.overview.delegates')}
            value={fmtNumber(data?.representativesCount)}
          />
        </div>
      </PortalSection>

      <PortalSection title={t('gold.portal.overview.weights')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <GoldStatCard
            compact
            icon={ScaleGlyph}
            label={t('gold.portal.overview.totalWeight')}
            value={grams(data?.totalWeight)}
            hint={kilos(data?.totalWeight)}
          />
          <GoldStatCard
            compact
            icon={GemGlyph}
            label={t('gold.portal.overview.goldWeight')}
            value={grams(data?.goldWeight)}
            hint={kilos(data?.goldWeight)}
          />
          <GoldStatCard
            compact
            icon={GemGlyph}
            label={t('gold.portal.overview.silverWeight')}
            value={grams(data?.silverWeight)}
            hint={kilos(data?.silverWeight)}
          />
        </div>
      </PortalSection>

      <PortalSection
        title={t('gold.portal.overview.movement')}
        description={t('gold.portal.confirmedOnly')}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <GoldStatCard
            compact
            icon={ArrowDownToLineGlyph}
            label={t('gold.portal.tabs.receiving')}
            value={fmtNumber(data?.receivingCount)}
          />
          <GoldStatCard
            compact
            icon={ArrowUpFromLineGlyph}
            label={t('gold.portal.tabs.delivery')}
            value={fmtNumber(data?.deliveryCount)}
          />
          <GoldStatCard
            compact
            icon={RepeatGlyph}
            label={t('gold.portal.overview.transferCount')}
            value={fmtNumber(data?.transferCount)}
          />
        </div>
      </PortalSection>
    </div>
  );
};
