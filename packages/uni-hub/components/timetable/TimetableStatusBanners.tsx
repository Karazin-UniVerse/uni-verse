import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import styles from './TimetableManagement.module.scss';

type TimetableStatusBannersProps = {
  isReferencesError: boolean;
  isWorkloadLoadError: boolean;
  error: string | null;
  onRetryReferences: () => void;
  onRetryWorkload: () => void;
};

/** Error and retry banners for references, workload loading and draft actions. */
export const TimetableStatusBanners: React.FC<TimetableStatusBannersProps> = ({
  isReferencesError,
  isWorkloadLoadError,
  error,
  onRetryReferences,
  onRetryWorkload,
}) => {
  const { formatMessage } = useLanguage();

  return (
    <>
      {isReferencesError && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" />{' '}
          {formatMessage('timetable.referencesLoadError')}
          <Button type="button" size="small" onClick={onRetryReferences}>
            {formatMessage('timetable.retryLoad')}
          </Button>
        </div>
      )}
      {isWorkloadLoadError && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" />{' '}
          {formatMessage('timetable.workloadLoadError')}
          <Button type="button" size="small" onClick={onRetryWorkload}>
            {formatMessage('timetable.retryLoad')}
          </Button>
        </div>
      )}
      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" /> {error}
        </div>
      )}
    </>
  );
};
