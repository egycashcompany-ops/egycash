// A record page before its record is there: being read, or not to be read.
import { PageContainer } from '../../../platform/layout/PageContainer';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';

export const RecordNotShown = ({
  isPending,
  error,
  onRetry,
}: {
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
}): JSX.Element => (
  <PageContainer>
    {isPending ? <LoadingState /> : <ErrorState error={error} onRetry={onRetry} />}
  </PageContainer>
);
