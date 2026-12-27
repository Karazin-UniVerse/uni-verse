'use client';

import React, { useId, useMemo } from 'react';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { Button, Select } from '@una';
import { useMediaQuery } from '@uni-hub/hooks/useMediaQuery';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { SlotPreferenceDays } from './SlotPreferenceDays';
import { SlotPreferenceGrid } from './SlotPreferenceGrid';
import { SlotPreferenceLegend } from './SlotPreferenceLegend';
import { useSlotPreferences } from './useSlotPreferences';
import styles from './TeacherSlotPreferences.module.scss';

export function TeacherSlotPreferences(): React.JSX.Element {
  const { formatMessage } = useLanguage();
  const selectId = useId();
  const isMobile = useMediaQuery('less', BREAKPOINTS.md);
  const {
    semesters,
    activeSemesterId,
    displayedSlots,
    weekdays,
    isDirty,
    isBusy,
    isEmptySemesters,
    canEdit,
    hasError,
    hasLoadError,
    isFetching,
    handleChange,
    handleSelectSemester,
    handleDiscard,
    handleSave,
    handleRetry,
  } = useSlotPreferences();

  const semesterOptions = useMemo(
    () =>
      semesters.map((semester) => ({
        value: semester.id,
        label: formatMessage('preferences.semesterOption', {
          year: semester.academicYear,
          semester: semester.semester,
        }),
      })),
    [formatMessage, semesters],
  );

  const viewProps = {
    slots: displayedSlots,
    weekdays,
    disabled: !canEdit,
    onChange: handleChange,
  };

  return (
    <details className={styles.root}>
      <summary className={styles.summary}>{formatMessage('preferences.title')}</summary>
      <p className={styles.description}>{formatMessage('preferences.description')}</p>

      {hasError && (
        <div role="alert" className={styles.alert}>
          <span>{formatMessage('preferences.error')}</span>
          {hasLoadError && (
            <Button type="button" disabled={isFetching} onClick={handleRetry}>
              {formatMessage('common.error.retry')}
            </Button>
          )}
        </div>
      )}

      {isEmptySemesters && (
        <p className={styles.emptyState}>{formatMessage('preferences.emptySemesters')}</p>
      )}
      {semesters.length > 0 && (
        <>
          <div className={styles.controls}>
            <label className={styles.semesterLabel} htmlFor={selectId}>
              {formatMessage('preferences.semester')}
              <Select
                id={selectId}
                className={styles.select}
                value={activeSemesterId}
                options={semesterOptions}
                disabled={isBusy || isDirty}
                onChange={handleSelectSemester}
              />
            </label>
          </div>

          <SlotPreferenceLegend slots={displayedSlots} isMobile={isMobile} />

          {isMobile ? <SlotPreferenceDays {...viewProps} /> : <SlotPreferenceGrid {...viewProps} />}

          <div className={styles.actions}>
            <Button
              type="button"
              variant="primary"
              disabled={!canEdit || !isDirty}
              onClick={handleSave}
            >
              {formatMessage('preferences.save')}
            </Button>
            {isDirty && (
              <Button type="button" variant="secondary" disabled={isBusy} onClick={handleDiscard}>
                {formatMessage('preferences.discard')}
              </Button>
            )}
          </div>
        </>
      )}
    </details>
  );
}
