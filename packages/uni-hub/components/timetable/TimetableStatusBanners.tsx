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

type StatusBanner = { key: string; message: string; onRetry?: () => void };

/** Error and retry banners for references, workload loading and draft actions. */
export const TimetableStatusBanners: React.FC<TimetableStatusBannersProps> = ({
  isReferencesError,
  isWorkloadLoadError,
  error,
  onRetryReferences,
  onRetryWorkload,
}) => {
  const { formatMessage } = useLanguage();
  const banners: StatusBanner[] = [
    isReferencesError && {
      key: 'references',
      message: formatMessage('timetable.referencesLoadError'),
      onRetry: onRetryReferences,
    },
    isWorkloadLoadError && {
      key: 'workload',
      message: formatMessage('timetable.workloadLoadError'),
      onRetry: onRetryWorkload,
    },
    error !== null && { key: 'action', message: error },
  ].filter((banner): banner is StatusBanner => Boolean(banner));

  return (
    <>
      {banners.map(({ key, message, onRetry }) => (
        <div key={key} className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" /> {message}
          {onRetry && (
            <Button type="button" size="small" onClick={onRetry}>
              {formatMessage('timetable.retryLoad')}
            </Button>
          )}
        </div>
      ))}
    </>
  );
};
