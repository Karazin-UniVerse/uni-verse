import React, { useId } from 'react';
import { Button, Modal, Select, TextInput } from '@una';
import {
  MAX_RESCHEDULE_REASON_LENGTH,
  RESCHEDULE_SCOPE,
  TIMETABLE_TIME_ZONE,
  type RescheduleScope,
} from '@core/constants/timetable';
import type { ReschedulePreviewResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { toLocalDateKey } from '@uni-hub/utils/gamification';
import { buildPairOptions, formatDateLabel } from '@uni-hub/utils/timetable';
import { formatScheduleDate, formatScheduleTime, handleRadioGroupKeyDown } from './helpers';
import { useScheduleToday } from './useScheduleToday';
import dialog from '../timetable/dialog.module.scss';

import type { RescheduleFormValues, ScheduleEvent } from './ScheduleView.types';

const SCOPE_VALUES: readonly RescheduleScope[] = [RESCHEDULE_SCOPE.ONCE, RESCHEDULE_SCOPE.SERIES];

type ScheduleRescheduleDialogProps = {
  event: ScheduleEvent | null;
  values: RescheduleFormValues;
  preview: ReschedulePreviewResponse | null;
  isPreviewCurrent: boolean;
  isSaving: boolean;
  error: string | null;
  locale: string;
  onChange: (patch: Partial<RescheduleFormValues>) => void;
  onSubmit: () => void;
  onClose: () => void;
};

/** Two steps: preview what moves (one class or the rest of the series), then confirm. */
export const ScheduleRescheduleDialog: React.FC<ScheduleRescheduleDialogProps> = ({
  event,
  values,
  preview,
  isPreviewCurrent,
  isSaving,
  error,
  locale,
  onChange,
  onSubmit,
  onClose,
}) => {
  const today = useScheduleToday();
  const { formatMessage } = useLanguage();
  const formId = useId();
  const pairOptions = buildPairOptions(formatMessage);
  const scopes = [
    { value: RESCHEDULE_SCOPE.ONCE, label: formatMessage('schedule.scopeOnce') },
    { value: RESCHEDULE_SCOPE.SERIES, label: formatMessage('schedule.scopeSeries') },
  ];
  const isSubmitDisabled = isSaving || !values.newDate || !values.reason.trim();

  return (
    <Modal
      open={Boolean(event)}
      onClose={() => {
        if (!isSaving) onClose();
      }}
      title={formatMessage('schedule.rescheduleEvent')}
      closeLabel={formatMessage('common.close')}
      width={600}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
            {formatMessage('schedule.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={isSubmitDisabled}>
            {formatMessage(
              isPreviewCurrent ? 'schedule.confirmReschedule' : 'schedule.previewChanges',
            )}
          </Button>
        </>
      }
    >
      {event && (
        <form
          id={formId}
          className={dialog.form}
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();

            if (!values.newDate || !values.reason.trim()) {
              return;
            }

            onSubmit();
          }}
        >
          <div className={dialog.summary}>
            <span className={dialog.summaryTitle}>{event.title}</span>
            <span className={dialog.summaryMeta}>
              {formatMessage('schedule.eventSlot', {
                date: formatScheduleDate(
                  event.start,
                  {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    timeZone: TIMETABLE_TIME_ZONE,
                  },
                  locale,
                ),
                start: formatScheduleTime(event.start, locale),
                end: formatScheduleTime(event.end, locale),
              })}
            </span>
          </div>

          <div className={dialog.fields}>
            <label className={dialog.field} htmlFor={`${formId}-date`}>
              {formatMessage('schedule.newDate')}
              <TextInput
                id={`${formId}-date`}
                type="date"
                required
                min={today ? toLocalDateKey(today) : undefined}
                value={values.newDate}
                disabled={isSaving}
                onChange={(changeEvent) => onChange({ newDate: changeEvent.target.value })}
              />
            </label>
            <label className={dialog.field} htmlFor={`${formId}-pair`}>
              {formatMessage('timetable.targetPair')}
              <Select
                id={`${formId}-pair`}
                value={values.newPair}
                disabled={isSaving}
                onChange={(newPair) => onChange({ newPair })}
                options={pairOptions}
              />
            </label>
            <div className={`${dialog.field} ${dialog.wide}`}>
              <span id={`${formId}-scope`}>{formatMessage('schedule.rescheduleScope')}</span>
              <div
                className={dialog.segmented}
                role="radiogroup"
                aria-labelledby={`${formId}-scope`}
              >
                {scopes.map((option, index) => {
                  const isSelected = values.scope === option.value;

                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={isSelected ? 0 : -1}
                      className={dialog.segment}
                      disabled={isSaving}
                      onClick={() => onChange({ scope: option.value })}
                      onKeyDown={(keyEvent) =>
                        handleRadioGroupKeyDown({
                          event: keyEvent,
                          options: SCOPE_VALUES,
                          currentIndex: index,
                          onSelect: (nextScope) => onChange({ scope: nextScope }),
                        })
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className={`${dialog.field} ${dialog.wide}`}>
              <label htmlFor={`${formId}-reason`}>
                {formatMessage('schedule.rescheduleReason')}
              </label>
              <textarea
                id={`${formId}-reason`}
                aria-describedby={`${formId}-reason-hint`}
                required
                maxLength={MAX_RESCHEDULE_REASON_LENGTH}
                value={values.reason}
                disabled={isSaving}
                onChange={(changeEvent) => onChange({ reason: changeEvent.target.value })}
              />
              <span id={`${formId}-reason-hint`} className={dialog.hint}>
                {formatMessage('schedule.reasonHint')}
              </span>
            </div>
          </div>

          {error && (
            <p className={dialog.alert} role="alert">
              {error}
            </p>
          )}

          {isPreviewCurrent && preview && (
            <section aria-label={formatMessage('schedule.changesTitle')}>
              <span className={dialog.summaryLabel}>{formatMessage('schedule.changesTitle')}</span>
              <ul className={dialog.changes}>
                {preview.changes.map((change) => (
                  <li key={change.eventId}>
                    {formatMessage('schedule.occurrenceChange', {
                      oldDate: formatDateLabel(change.oldDate, locale),
                      oldPair: change.oldPair,
                      newDate: formatDateLabel(change.newDate, locale),
                      newPair: change.newPair,
                    })}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </form>
      )}
    </Modal>
  );
};
