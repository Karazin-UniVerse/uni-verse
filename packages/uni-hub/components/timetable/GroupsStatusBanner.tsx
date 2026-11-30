import React from 'react';
import { Button } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import type { WorkloadEditor } from './useWorkloadEditor';
import styles from './TimetableManagement.module.scss';

type GroupsStatusBannerProps = {
  editor: WorkloadEditor;
};

/** Loading, error/retry and empty feedback for the academic groups directory. */
export const GroupsStatusBanner: React.FC<GroupsStatusBannerProps> = ({ editor }) => {
  const { formatMessage } = useLanguage();

  if (editor.groupsQuery.isPending) {
    return <p role="status">{formatMessage('timetable.groupsLoading')}</p>;
  }

  if (editor.groupsQuery.isError) {
    return (
      <div className={styles.errorBanner} role="alert">
        {formatMessage('timetable.groupsLoadError')}
        <Button type="button" size="small" onClick={() => void editor.groupsQuery.refetch()}>
          {formatMessage('common.error.retry')}
        </Button>
      </div>
    );
  }

  if (editor.groupsQuery.isSuccess && editor.academicGroups.length === 0) {
    return <p role="status">{formatMessage('timetable.noGroups')}</p>;
  }

  return null;
};
