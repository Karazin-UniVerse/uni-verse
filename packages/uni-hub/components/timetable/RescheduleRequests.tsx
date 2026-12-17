'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@una';
import { RESPONSE_CODES } from '@core/constants/response-codes';
import { DEFAULT_RESCHEDULE_PAGE_SIZE, RESCHEDULE_REQUEST_STATUS } from '@core/constants/timetable';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { hasLoadFailed } from '@uni-hub/queries/load-state';
import {
  invalidateMySchedule,
  invalidateRescheduleRequests,
} from '@uni-hub/queries/timetable/cache';
import { rescheduleRequestsQueryOptions } from '@uni-hub/queries/timetable/queries';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { hasHttpStatus } from '@uni-hub/utils/httpErrors';
import { RescheduleRequestCard } from './RescheduleRequestCard';
import styles from './RescheduleRequests.module.scss';

type DecisionVariables = {
  id: string;
  approve: boolean;
  explanation?: string;
};

type RescheduleRequestsProps = {
  isAdmin: boolean;
};

export function RescheduleRequests({
  isAdmin,
}: Readonly<RescheduleRequestsProps>): React.JSX.Element {
  const { formatMessage } = useLanguage();
  const { userId } = useCurrentUser();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const status = isAdmin ? RESCHEDULE_REQUEST_STATUS.PENDING : undefined;

  const requests = useQuery(rescheduleRequestsQueryOptions({ userId, isAdmin, status, page }));

  const refreshAfterDecision = async (): Promise<void> => {
    await Promise.all([
      invalidateRescheduleRequests(queryClient),
      invalidateMySchedule(queryClient),
    ]);
  };

  const decision = useMutation({
    mutationFn: async ({ id, approve, explanation }: DecisionVariables) =>
      approve
        ? timetableApi.approveRescheduleRequest(id)
        : timetableApi.rejectRescheduleRequest(id, (explanation ?? '').trim()),
    onSuccess: async () => {
      if (requests.data && requests.data.items.length <= 1 && page > 1) {
        setPage((previous) => previous - 1);
      }

      await refreshAfterDecision();
    },
    onError: (error) => {
      if (hasHttpStatus(error, RESPONSE_CODES.CONFLICT)) {
        void refreshAfterDecision();
      }
    },
  });
  const { mutate: decide, reset: resetDecision, isPending: isDecisionPending } = decision;

  const handleExplanationChange = (id: string, value: string): void => {
    resetDecision();
    setExplanations((previous) => ({ ...previous, [id]: value }));
  };

  const changePage = (nextPage: number): void => {
    resetDecision();
    setPage(nextPage);
  };

  const total = requests.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / DEFAULT_RESCHEDULE_PAGE_SIZE));
  const showPagination = page > 1 || total > DEFAULT_RESCHEDULE_PAGE_SIZE;
  const isDecisionConflict =
    decision.isError && hasHttpStatus(decision.error, RESPONSE_CODES.CONFLICT);

  return (
    <section className={styles.root}>
      <h3>{formatMessage('schedule.requestsTitle')}</h3>
      {requests.isPending && <output>{formatMessage('schedule.requestsLoading')}</output>}
      {hasLoadFailed(requests) && (
        <>
          <p role="alert">{formatMessage('schedule.requestsError')}</p>
          <Button
            type="button"
            disabled={requests.isFetching}
            onClick={() => void requests.refetch()}
          >
            {formatMessage('schedule.retryRequests')}
          </Button>
        </>
      )}
      {decision.isError && (
        <p role="alert">
          {formatMessage(
            isDecisionConflict ? 'schedule.requestAlreadyDecided' : 'schedule.decisionError',
          )}
        </p>
      )}
      {requests.data?.items.length === 0 && <p>{formatMessage('schedule.requestsEmpty')}</p>}
      {requests.data?.items.map((request) => (
        <RescheduleRequestCard
          key={request.id}
          request={request}
          isAdmin={isAdmin}
          explanation={explanations[request.id] ?? ''}
          isDecisionPending={isDecisionPending}
          onExplanationChange={handleExplanationChange}
          onApprove={(id) => decide({ id, approve: true })}
          onReject={(id, explanation) => decide({ id, approve: false, explanation })}
        />
      ))}
      {showPagination && (
        <nav
          className={styles.pagination}
          aria-label={formatMessage('schedule.requestsPagination')}
        >
          <Button
            type="button"
            disabled={page <= 1 || requests.isFetching || isDecisionPending}
            onClick={() => changePage(Math.min(page - 1, totalPages))}
          >
            {formatMessage('schedule.previousRequests')}
          </Button>
          <span>{formatMessage('schedule.requestsPage', { page, totalPages })}</span>
          <Button
            type="button"
            disabled={page >= totalPages || requests.isFetching || isDecisionPending}
            onClick={() => changePage(page + 1)}
          >
            {formatMessage('schedule.nextRequests')}
          </Button>
        </nav>
      )}
    </section>
  );
}
