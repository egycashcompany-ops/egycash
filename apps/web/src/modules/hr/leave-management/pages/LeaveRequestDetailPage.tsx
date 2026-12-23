// Request detail (frozen design §11): approval-chain stepper + status-aware actions —
// approve/reject (current manager or HR — the server authorizes by relationship, R9),
// cancel, early return, attachments. «البديل» (leave design §17): the colleague named answers here,
// and whoever may decide names or changes one. Visibility itself is server-enforced.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { isPastPeriodLeave, LEAVE_ATTACHMENT_MIMES, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { ApprovalChainPanel } from '../../../../platform/approvals/ApprovalChainPanel';
import { useAppSelector } from '../../../../store';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import {
  Button,
  Card,
  CardBody,
  Dialog,
  ErrorState,
  LoadingState,
} from '../../../../shared/ui';
import { Field, Input, Textarea } from '../../../../shared/ui/form';
import { formatDate, toReaderNumeral } from '../../../../shared/lib/format';
import {
  useAnswerLeaveSubstitute,
  useAssignLeaveSubstitute,
  useAttachToLeaveRequest,
  useCancelLeaveRequest,
  useDecideLeaveRequest,
  useLeaveInvalidation,
  useLeaveRequest,
  useLeaveSubstituteCandidates,
  useLeaveTypes,
  useReturnLeaveRequest,
} from '../api/leave-queries';
import { LeaveAttachments } from '../components/LeaveAttachments';
import { LeaveStatusBadge } from '../components/LeaveStatusBadge';
import { SubstitutePicker } from '../components/SubstitutePicker';
import { typeLabel } from '../components/typeLabel';
import { mayDecideOn, showsDeskCard, showsHandedToHr } from '../lib/leave-request-view';
import { leaveRefusalText } from '../lib/leave-refusal';
import {
  managerNamesSubstitute,
  readsAsSubstitute,
  substituteStateKey,
} from '../lib/leave-substitute';

type Act =
  | 'approve'
  | 'reject'
  | 'cancel'
  | 'return'
  | 'acceptSubstitute'
  | 'declineSubstitute'
  | 'assignSubstitute'
  | null;

export const LeaveRequestDetailPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { id = '' } = useParams();
  const { data: request, isLoading, isError, refetch } = useLeaveRequest(id);
  const [act, setAct] = useState<Act>(null);
  const [comment, setComment] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [substituteId, setSubstituteId] = useState('');
  const decide = useDecideLeaveRequest();
  const cancel = useCancelLeaveRequest();
  const doReturn = useReturnLeaveRequest();
  const attach = useAttachToLeaveRequest();
  const answer = useAnswerLeaveSubstitute();
  const assign = useAssignLeaveSubstitute();
  const refresh = useLeaveInvalidation();
  const candidates = useLeaveSubstituteCandidates(id, act === 'assignSubstitute');
  const { data: types } = useLeaveTypes();

  if (isLoading) return <PageContainer><LoadingState /></PageContainer>;
  if (isError || request === undefined) {
    return <PageContainer><ErrorState onRetry={() => void refetch()} /></PageContainer>;
  }

  // The engine's own status counts as pending here: the page's «may I act» gates are about the
  // request being open, and WHO may act is answered separately — by the chain while the request is
  // on it (`pendingApproval`), and by the manager and HR rules otherwise: a request with no chain,
  // one routed off a chain nobody staffs, and one the chain handed to HR's step.
  const pending =
    request.status === 'pendingManager' ||
    request.status === 'pendingHr' ||
    request.status === 'pendingApproval';
  const needsDocument =
    types?.find((type) => type.id === request.typeId)?.requiresAttachment === true;
  /**
   * Whether to offer the decision at all.
   *
   * While the ENGINE runs a request the chain has already answered this, against the reader's own
   * roles and delegations — so the screen offers exactly what the save would accept, instead of a
   * button that turns into a 403. The trail's flags answer only while the request is on the chain:
   * off it leave clears them, and a request the chain handed to HR's step is decided as any manager
   * and HR request. There the two-desk rules decide, and they are enforced on the server against a
   * relationship the screen cannot see; the button stays offered to anybody who can open a pending
   * request, as it always was.
   */
  const mayDecide = mayDecideOn(request);
  // The colleague named to cover answers, and does nothing else here.
  const asSubstitute = readsAsSubstitute(request);
  const { substitute } = request;
  const named = substitute !== null && substitute.employeeId !== null;
  // A name no longer on the list, as when they filed leave of their own meanwhile, is chosen again.
  const chosen = candidates.data?.some((c) => c.employeeId === substituteId) === true;
  const busy =
    decide.isPending ||
    cancel.isPending ||
    doReturn.isPending ||
    answer.isPending ||
    assign.isPending;
  const activeError =
    (decide.isError ? decide.error : null) ??
    (cancel.isError ? cancel.error : null) ??
    (doReturn.isError ? doReturn.error : null) ??
    (attach.isError ? attach.error : null);
  // The substitute's two actions are refused in their dialog; the page is read again as it closes.
  const substituteRefusal = answer.error ?? assign.error;

  const close = (): void => {
    setAct(null);
    setComment('');
    setReturnDate('');
    setSubstituteId('');
    if (substituteRefusal !== null || candidates.isError) refresh();
    answer.reset();
    assign.reset();
  };
  const run = (): void => {
    if (act === 'approve' || act === 'reject') {
      decide.mutate(
        {
          id,
          verdict: act,
          body: { ...(comment.trim() === '' ? {} : { comment: comment.trim() }), version: request.version },
        },
        { onSuccess: close },
      );
    } else if (act === 'cancel') {
      cancel.mutate(
        { id, body: { ...(comment.trim() === '' ? {} : { reason: comment.trim() }), version: request.version } },
        { onSuccess: close },
      );
    } else if (act === 'return' && returnDate !== '') {
      doReturn.mutate(
        { id, body: { actualReturnDate: new Date(returnDate), version: request.version } },
        { onSuccess: close },
      );
    } else if (act === 'acceptSubstitute' || act === 'declineSubstitute') {
      answer.mutate(
        {
          id,
          body: {
            accept: act === 'acceptSubstitute',
            ...(comment.trim() === '' ? {} : { comment: comment.trim() }),
          },
        },
        { onSuccess: close },
      );
    } else if (act === 'assignSubstitute' && chosen && substitute !== null) {
      assign.mutate(
        {
          id,
          body: { employeeId: substituteId, state: substitute.state, version: request.version },
        },
        { onSuccess: close },
      );
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={`${typeLabel(t, request.typeCode)} — ${request.employeeName}`}
        breadcrumbs={[{ label: t('leave.module.title'), to: '/leave' }, { label: t('leave.detail.title') }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {mayDecide && (
              <>
                <Button size="sm" onClick={() => setAct('approve')}>{t('leave.actions.approve')}</Button>
                <Button size="sm" variant="danger" onClick={() => setAct('reject')}>{t('leave.actions.reject')}</Button>
              </>
            )}
            {request.viewer?.mayAnswerSubstitute === true && (
              <>
                {/* Beside the decision itself, for a manager named to cover, these two are quieter. */}
                <Button
                  size="sm"
                  variant={mayDecide ? 'secondary' : 'primary'}
                  onClick={() => setAct('acceptSubstitute')}
                >
                  {t('leave.actions.acceptSubstitute')}
                </Button>
                <Button
                  size="sm"
                  variant={mayDecide ? 'secondary' : 'danger'}
                  onClick={() => setAct('declineSubstitute')}
                >
                  {t('leave.actions.declineSubstitute')}
                </Button>
              </>
            )}
            {request.viewer?.mayAssignSubstitute === true && (
              <Button size="sm" variant="secondary" onClick={() => setAct('assignSubstitute')}>
                {t(named ? 'leave.actions.changeSubstitute' : 'leave.actions.assignSubstitute')}
              </Button>
            )}
            {!asSubstitute && (pending || request.status === 'approved') && (
              <Button size="sm" variant="secondary" onClick={() => setAct('cancel')}>{t('leave.actions.cancel')}</Button>
            )}
            {/* A status officer's leave is final once recorded, and the server refuses its return. */}
            {!asSubstitute && request.status === 'active' && request.recordedBy !== 'statusOfficer' && (
              <Button size="sm" variant="secondary" onClick={() => setAct('return')}>{t('leave.actions.return')}</Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <dt className="text-slate-500">{t('leave.columns.status')}</dt>
              <dd><LeaveStatusBadge status={request.status} /></dd>
              <dt className="text-slate-500">{t('leave.columns.span')}</dt>
              <dd>
                {t('leave.columns.spanRange', {
                  from: formatDate(request.startDate, locale),
                  to: formatDate(request.endDate, locale),
                })}
                {request.halfDayStart ? ` · ${t('leave.request.halfDayStart')}` : ''}
                {request.halfDayEnd ? ` · ${t('leave.request.halfDayEnd')}` : ''}
              </dd>
              <dt className="text-slate-500">{t('leave.columns.days')}</dt>
              <dd><strong>{toReaderNumeral(request.days, locale)}</strong></dd>
              {isPastPeriodLeave({ startDate: request.startDate, filedAt: request.createdAt }) && (
                <>
                  <dt className="text-slate-500">{t('leave.detail.note')}</dt>
                  <dd className="text-amber-700 dark:text-amber-400">
                    {t('leave.detail.pastPeriod', { date: formatDate(request.createdAt, locale) })}
                  </dd>
                </>
              )}
              {substitute !== null && (
                <>
                  <dt className="text-slate-500">{t('leave.request.substitute')}</dt>
                  <dd>
                    {substitute.employeeName === null ? (
                      t(substituteStateKey(request, substitute))
                    ) : (
                      <>
                        {substitute.employeeName}{' '}
                        <span className="font-mono text-xs text-slate-500" dir="ltr">
                          {substitute.employeeCode}
                        </span>{' '}
                        — {t(substituteStateKey(request, substitute))}
                      </>
                    )}
                    {substitute.comment !== null && (
                      <span className="block text-xs text-slate-500">{substitute.comment}</span>
                    )}
                    {managerNamesSubstitute(request) && (
                      <span className="block text-xs text-amber-700 dark:text-amber-400">
                        {t('leave.substitute.managerNames')}
                      </span>
                    )}
                  </dd>
                </>
              )}
              {request.reason !== null && (
                <>
                  <dt className="text-slate-500">{t('leave.detail.reason')}</dt>
                  <dd>{request.reason}</dd>
                </>
              )}
              {request.actualReturnDate !== null && (
                <>
                  <dt className="text-slate-500">{t('leave.detail.actualReturn')}</dt>
                  <dd>{formatDate(request.actualReturnDate, locale)}</dd>
                </>
              )}
              {request.cancelReason !== null && (
                <>
                  <dt className="text-slate-500">{t('leave.detail.cancelReason')}</dt>
                  <dd>{request.cancelReason}</dd>
                </>
              )}
              {request.statusDriveOutcome === 'failed' && (
                <>
                  <dt className="text-slate-500">{t('leave.detail.statusDrive')}</dt>
                  <dd className="text-red-600">{t('leave.detail.statusDriveFailed')}</dd>
                </>
              )}
            </dl>
            {!asSubstitute && (pending || request.attachments.length > 0) && (
              <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
                <h3 className="mb-3 text-sm font-semibold">{t('leave.detail.attachments')}</h3>
                {/* Why «اعتماد» is refused until a file is here: the type needs one (sick leave). */}
                {pending && needsDocument && request.attachments.length === 0 && (
                  <p className="mb-3 text-xs text-amber-700 dark:text-amber-400">
                    {t('leave.detail.attachmentRequired')}
                  </p>
                )}
                <LeaveAttachments requestId={id} count={request.attachments.length} />
                {pending && (
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-brand-600">
                    <input
                      type="file"
                      className="hidden"
                      accept={LEAVE_ATTACHMENT_MIMES.join(',')}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file !== undefined) attach.mutate({ id, file });
                        // The same file chosen again after a refusal is a change too.
                        e.target.value = '';
                      }}
                    />
                    {attach.isPending ? t('common.loading') : t('leave.actions.attach')}
                  </label>
                )}
              </div>
            )}
          </CardBody>
        </Card>

        {/* A request the engine runs shows its configured chain instead of the two-desk list —
            the two describe different machines and drawing both would invite the reader to read
            one as a summary of the other. They are drawn together only on a request the chain
            handed to HR's step, which ran on both: the card then reads "HR step" and says why, so
            the two never share the title "Approval chain" (leave design §16.2 item 7). They share
            the grid's third column, so the card sits under the panel it explains. */}
        <div className="space-y-4">
          <ApprovalChainPanel trail={request.approvalTrail} />

          {showsDeskCard(request) && (
            <Card>
              <CardBody>
                <h3 className="mb-3 text-sm font-semibold">
                  {t(showsHandedToHr(request) ? 'leave.detail.hrStep' : 'leave.detail.approvals')}
                </h3>
                {showsHandedToHr(request) && (
                  <p className="mb-3 text-xs text-amber-700 dark:text-amber-400">
                    {t('leave.detail.handedToHr')}
                  </p>
                )}
                {request.approvals.length === 0 && request.pendingStep === null && (
                  <p className="text-sm text-slate-500">—</p>
                )}
                <ol className="space-y-3">
                  {request.approvals.map((a, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <span
                        className={a.decision === 'approved' ? 'text-emerald-600' : 'text-red-600'}
                      >
                        {a.decision === 'approved' ? '✓' : '✕'}
                      </span>
                      <div>
                        <div>
                          {t(`leave.step.${a.step}`)} — {t(`leave.decision.${a.decision}`)}
                        </div>
                        {a.comment !== null && (
                          <div className="text-xs text-slate-500">{a.comment}</div>
                        )}
                        <div className="text-xs text-slate-400">{formatDate(a.at, locale)}</div>
                      </div>
                    </li>
                  ))}
                  {request.pendingStep !== null && (
                    <li className="flex items-start gap-2 text-sm text-amber-600">
                      <span>…</span>
                      <span>
                        {t(`leave.step.${request.pendingStep}`)} — {t('leave.detail.awaiting')}
                      </span>
                    </li>
                  )}
                </ol>
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {activeError !== null && <p className="mt-3 text-sm text-red-600">{leaveRefusalText(activeError, locale)}</p>}

      <Dialog
        open={act !== null}
        // Held while the action runs: its refusal is said here.
        onClose={busy ? () => undefined : close}
        // Room for the open list of colleagues, which the dialog's edge would cut.
        tall={act === 'assignSubstitute' && (candidates.data?.length ?? 0) > 0}
        title={
          act === null
            ? ''
            : t(
                act === 'assignSubstitute' && named
                  ? 'leave.actions.changeSubstitute'
                  : `leave.confirm.${act}`,
              )
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close} disabled={busy}>{t('common.cancel')}</Button>
            <Button
              onClick={run}
              loading={busy}
              variant={
                act === 'reject' || act === 'cancel' || act === 'declineSubstitute'
                  ? 'danger'
                  : 'primary'
              }
              disabled={
                (act === 'return' && returnDate === '') ||
                (act === 'assignSubstitute' && !chosen)
              }
            >
              {t('common.confirm')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {act === 'return' ? (
            <Field label={t('leave.detail.actualReturn')}>
              <Input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
            </Field>
          ) : act === 'assignSubstitute' ? (
            <SubstitutePicker
              candidates={candidates}
              value={substituteId}
              onChange={(employeeId) => {
                setSubstituteId(employeeId);
                // A refusal answers the colleague that was sent; this is another one.
                if (assign.isError) assign.reset();
              }}
            />
          ) : (
            <Field label={t('leave.detail.comment')}>
              <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
          )}
          {substituteRefusal !== null && (
            <p role="alert" className="text-sm text-red-600">
              {leaveRefusalText(substituteRefusal, locale)}
            </p>
          )}
        </div>
      </Dialog>
    </PageContainer>
  );
};
