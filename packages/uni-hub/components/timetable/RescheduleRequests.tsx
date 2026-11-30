'use client';

import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@una';
import { DEFAULT_RESCHEDULE_PAGE_SIZE, RESCHEDULE_REQUEST_STATUS } from '@core/constants/timetable';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import {
  invalidateMySchedule,
  invalidateRescheduleRequests,
} from '@uni-hub/queries/timetable/cache';
import { timetableKeys } from '@uni-hub/queries/timetable/queryKeys';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { RescheduleRequestCard } from './RescheduleRequestCard';
import styles from './RescheduleRequests.module.scss';

type DecisionVariables = {
  id: string;
  approve: boolean;
  explanation?: string;
};

export function RescheduleRequests({ isAdmin }: { isAdmin: boolean }): React.JSX.Element {
  const { formatMessage } = useLanguage();
  const { userId } = useCurrentUser();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const status = isAdmin ? RESCHEDULE_REQUEST_STATUS.PENDING : undefined;

  const requests = useQuery({
    queryKey: timetableKeys.rescheduleRequests({
      userId,
      isAdmin,
      status: status ?? 'ALL',
      page,
    }),
    queryFn: async () =>
      (
        await timetableApi.listRescheduleRequests(
          { page, pageSize: DEFAULT_RESCHEDULE_PAGE_SIZE, ...(status && { status }) },
          !isAdmin,
        )
      ).data,
    enabled: Boolean(userId),
  });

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

  const handleExplanationChange = useCallback((id: string, value: string): void => {
    setExplanations((previous) => ({ ...previous, [id]: value }));
  }, []);

  const handleApprove = useCallback(
    (id: string): void => {
      if (decision.isPending) {
        return;
      }

      decision.mutate({ id, approve: true });
    },
    [decision],
  );

  const handleReject = useCallback(
    (id: string, explanation: string): void => {
      if (decision.isPending) {
        return;
      }

      decision.mutate({ id, approve: false, explanation });
    },
    [decision],
  );

  const total = requests.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / DEFAULT_RESCHEDULE_PAGE_SIZE));
  const showPagination = page > 1 || total > DEFAULT_RESCHEDULE_PAGE_SIZE;

  return (
    <section className={styles.root}>
      <h3>{formatMessage('schedule.requestsTitle')}</h3>
      {requests.isLoading && <p role="status">{formatMessage('schedule.requestsLoading')}</p>}
      {(requests.isError || decision.isError) && (
        <p role="alert">{formatMessage('schedule.requestsError')}</p>
      )}
      {requests.isError && (
        <Button type="button" onClick={() => void requests.refetch()}>
          {formatMessage('schedule.retryRequests')}
        </Button>
      )}
      {requests.data?.items.length === 0 && <p>{formatMessage('schedule.requestsEmpty')}</p>}
      {requests.data?.items.map((request) => (
        <RescheduleRequestCard
          key={request.id}
          request={request}
          isAdmin={isAdmin}
          explanation={explanations[request.id] ?? ''}
          isDecisionPending={decision.isPending}
          onExplanationChange={handleExplanationChange}
          onApprove={handleApprove}
          onReject={handleReject}
        />
      ))}
      {showPagination && (
        <div className={styles.actions}>
          <Button
            type="button"
            disabled={page <= 1 || requests.isFetching}
            onClick={() => setPage((previous) => Math.max(1, Math.min(previous - 1, totalPages)))}
          >
            {formatMessage('schedule.previousRequests')}
          </Button>
          <Button
            type="button"
            disabled={
              !requests.data || page * DEFAULT_RESCHEDULE_PAGE_SIZE >= total || requests.isFetching
            }
            onClick={() => setPage((previous) => previous + 1)}
          >
            {formatMessage('schedule.nextRequests')}
          </Button>
        </div>
      )}
    </section>
  );
}
