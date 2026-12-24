// What a write on a record does once the server answers. Administrative Affairs' (ADR-013), shared
// since Marketing's writes do the same.
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from './api-client';

/**
 * A success re-reads every subtree its row is shown in; a refusal for a moved `version` (409
 * `STALE_DOCUMENT`) re-reads them too, so the screen behind the dialog shows the row as it now is;
 * any other refusal changed nothing, so nothing is re-read. A write whose refusals can also mean the
 * record moved on — a document whose status another act changed — names those codes in `rereadOn`.
 * Pure over the client, so a spec proves each answer without a browser.
 */
export const writeCallbacks = (
  qc: QueryClient,
  subtrees: readonly (readonly unknown[])[],
  rereadOn: readonly string[] = [ErrorCodes.STALE_DOCUMENT],
): { onSuccess: () => void; onError: (error: unknown) => void } => {
  const reread = (): void => {
    for (const queryKey of subtrees) void qc.invalidateQueries({ queryKey });
  };
  return {
    onSuccess: reread,
    onError: (error) => {
      if (error instanceof ApiError && rereadOn.includes(error.code)) reread();
    },
  };
};

export type WriteCallbacks = ReturnType<typeof writeCallbacks>;

/** A write, and the subtrees its success — or a refusal meaning the record moved — re-reads. */
export const useRecordWrite = <TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  subtrees: readonly (readonly unknown[])[],
  rereadOn?: readonly string[],
) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn, ...writeCallbacks(qc, subtrees, rereadOn) });
};
