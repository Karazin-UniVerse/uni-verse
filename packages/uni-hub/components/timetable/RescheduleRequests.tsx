'use client';

import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@una';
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

  const requests = useQuery(
    rescheduleRequestsQueryOptions({
      userId,
      isAdmin,
      status,
      page,
    }),
  );

  const decision = useMutation({
    mutationFn: async ({ id, approve, explanation }: DecisionVariables) =>
      approve
        ? timetableApi.approveRescheduleRequest(id)
        : timetableApi.rejectRescheduleRequest(id, (explanation ?? '').trim()),
    onSuccess: async () => {
      if (requests.data && requests.data.items.length <= 1 && page > 1) {
        setPage((previous) => Math.max(1, previous - 1));
      }

      await Promise.all([
        invalidateRescheduleRequests(queryClient),
        invalidateMySchedule(queryClient),
      ]);
    },
  });
  const {
    mutate: decide,
    reset: resetDecision,
    isPending: isDecisionPending,
    isError: isDecisionError,
  } = decision;

  const handleExplanationChange = useCallback(
    (id: string, value: string): void => {
      resetDecision();
      setExplanations((previous) => ({ ...previous, [id]: value }));
    },
    [resetDecision],
  );

  const handleApprove = useCallback(
    (id: string): void => {
      if (isDecisionPending) {
        return;
      }

      decide({ id, approve: true });
    },
    [decide, isDecisionPending],
  );

  const handleReject = useCallback(
    (id: string, explanation: string): void => {
      if (isDecisionPending) {
        return;
      }

      decide({ id, approve: false, explanation });
    },
    [decide, isDecisionPending],
  );

  const total = requests.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / DEFAULT_RESCHEDULE_PAGE_SIZE));
  const showPagination = page > 1 || total > DEFAULT_RESCHEDULE_PAGE_SIZE;
  const hasError = hasLoadFailed(requests) || isDecisionError;

  return (
    <section className={styles.root}>
      <h3>{formatMessage('schedule.requestsTitle')}</h3>
      {requests.isLoading && <output>{formatMessage('schedule.requestsLoading')}</output>}
      {hasError && (
        <>
          <p role="alert">{formatMessage('schedule.requestsError')}</p>
          <Button
            type="button"
            disabled={requests.isFetching}
            onClick={() => {
              resetDecision();
              void requests.refetch();
            }}
          >
            {formatMessage('schedule.retryRequests')}
          </Button>
        </>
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
          onApprove={handleApprove}
          onReject={handleReject}
        />
      ))}
      {showPagination && (
        <div className={styles.actions}>
          <Button
            type="button"
            disabled={page <= 1 || requests.isFetching || isDecisionPending}
            onClick={() => {
              resetDecision();
              setPage((previous) => Math.max(1, Math.min(previous - 1, totalPages)));
            }}
          >
            {formatMessage('schedule.previousRequests')}
          </Button>
          <Button
            type="button"
            disabled={
              !requests.data ||
              page * DEFAULT_RESCHEDULE_PAGE_SIZE >= total ||
              requests.isFetching ||
              isDecisionPending
            }
            onClick={() => {
              resetDecision();
              setPage((previous) => previous + 1);
            }}
          >
            {formatMessage('schedule.nextRequests')}
          </Button>
        </div>
      )}
    </section>
  );
}
