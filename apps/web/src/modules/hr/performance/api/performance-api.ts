// Performance api/ surface (ADR-013 — P-HR-PRF, phase P2).
//
// Two resources: the round, and the rows opening it writes. There is no `createPerformanceReview`
// and there will not be one — a review is materialized by opening a cycle (D2), and a call that
// minted one by hand would put somebody in a round the cycle's scope does not name.
import {
  type AssignPerformanceEvaluator,
  type ClosePerformanceCycle,
  type ClosePerformanceGoal,
  type CreatePerformanceCycle,
  type CreatePerformanceGoal,
  type ExcusePerformanceReview,
  type FinalizePerformanceReview,
  type Paginated,
  type PerformanceCycleDto,
  type PerformanceCycleOpenResultDto,
  type PerformanceGoalDto,
  type PerformanceReviewDto,
  type PerformanceReviewToWriteDto,
  type ProgressPerformanceGoal,
  type ReturnPerformanceReview,
  type SubmitPerformanceReview,
  type OpenPerformanceCycle,
  type UpdatePerformanceCycle,
} from '@ecms/contracts';
import {
  buildQuery,
  get,
  getPage,
  patch,
  post,
  type QueryParams,
} from '../../../../shared/lib/api-client';

const CYCLES = '/hr/performance/cycles';
const REVIEWS = '/hr/performance/reviews';
const GOALS = '/hr/performance/goals';

// ── Cycles ──────────────────────────────────────────────────────────────────

export const listPerformanceCycles = (
  params: QueryParams,
): Promise<Paginated<PerformanceCycleDto>> =>
  getPage<PerformanceCycleDto>(`${CYCLES}${buildQuery(params)}`);

export const getPerformanceCycle = (id: string): Promise<PerformanceCycleDto> =>
  get<PerformanceCycleDto>(`${CYCLES}/${id}`);

export const createPerformanceCycle = (
  body: CreatePerformanceCycle,
): Promise<PerformanceCycleDto> => post<PerformanceCycleDto>(CYCLES, body);

export const updatePerformanceCycle = (
  id: string,
  body: UpdatePerformanceCycle,
): Promise<PerformanceCycleDto> => patch<PerformanceCycleDto>(`${CYCLES}/${id}`, body);

/** Opening returns the cycle AND the receipt — see the controller for why both. */
export const openPerformanceCycle = (
  id: string,
  body: OpenPerformanceCycle,
): Promise<{ cycle: PerformanceCycleDto; result: PerformanceCycleOpenResultDto }> =>
  post<{ cycle: PerformanceCycleDto; result: PerformanceCycleOpenResultDto }>(
    `${CYCLES}/${id}/open`,
    body,
  );

export const closePerformanceCycle = (
  id: string,
  body: ClosePerformanceCycle,
): Promise<PerformanceCycleDto> => post<PerformanceCycleDto>(`${CYCLES}/${id}/close`, body);

// ── Reviews ─────────────────────────────────────────────────────────────────

export const listPerformanceReviews = (
  params: QueryParams,
): Promise<Paginated<PerformanceReviewDto>> =>
  getPage<PerformanceReviewDto>(`${REVIEWS}${buildQuery(params)}`);

export const getPerformanceReview = (id: string): Promise<PerformanceReviewDto> =>
  get<PerformanceReviewDto>(`${REVIEWS}/${id}`);

export const assignPerformanceEvaluator = (
  id: string,
  body: AssignPerformanceEvaluator,
): Promise<PerformanceReviewDto> => patch<PerformanceReviewDto>(`${REVIEWS}/${id}/evaluator`, body);

export const submitPerformanceReview = (
  id: string,
  body: SubmitPerformanceReview,
): Promise<PerformanceReviewDto> => post<PerformanceReviewDto>(`${REVIEWS}/${id}/submit`, body);

export const returnPerformanceReview = (
  id: string,
  body: ReturnPerformanceReview,
): Promise<PerformanceReviewDto> => post<PerformanceReviewDto>(`${REVIEWS}/${id}/return`, body);

export const finalizePerformanceReview = (
  id: string,
  body: FinalizePerformanceReview,
): Promise<PerformanceReviewDto> => post<PerformanceReviewDto>(`${REVIEWS}/${id}/finalize`, body);

export const excusePerformanceReview = (
  id: string,
  body: ExcusePerformanceReview,
): Promise<PerformanceReviewDto> => post<PerformanceReviewDto>(`${REVIEWS}/${id}/excuse`, body);

/**
 * D15 — the caller's own finalized reviews.
 *
 * It takes only paging. There is no status argument and there will not be one: the server shows
 * finalized reviews and nothing else, and a parameter here would suggest otherwise to whoever
 * reads this file next.
 */
export const listMyPerformanceReviews = (
  params: QueryParams,
): Promise<Paginated<PerformanceReviewDto>> =>
  getPage<PerformanceReviewDto>(`${REVIEWS}/me${buildQuery(params)}`);

/** What the caller has to write, as the evaluator a review names. No key, and every one of them. */
export const listPerformanceReviewsToWrite = (): Promise<PerformanceReviewToWriteDto[]> =>
  get<PerformanceReviewToWriteDto[]>(`${REVIEWS}/to-write`);

// ── Goals ───────────────────────────────────────────────────────────────────

export const listPerformanceGoals = (params: QueryParams): Promise<Paginated<PerformanceGoalDto>> =>
  getPage<PerformanceGoalDto>(`${GOALS}${buildQuery(params)}`);

export const createPerformanceGoal = (body: CreatePerformanceGoal): Promise<PerformanceGoalDto> =>
  post<PerformanceGoalDto>(GOALS, body);

export const progressPerformanceGoal = (
  id: string,
  body: ProgressPerformanceGoal,
): Promise<PerformanceGoalDto> => post<PerformanceGoalDto>(`${GOALS}/${id}/progress`, body);

export const closePerformanceGoal = (
  id: string,
  body: ClosePerformanceGoal,
): Promise<PerformanceGoalDto> => post<PerformanceGoalDto>(`${GOALS}/${id}/close`, body);
