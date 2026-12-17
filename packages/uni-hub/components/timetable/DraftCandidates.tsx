import React, { useId } from 'react';
import { Check } from 'lucide-react';
import { Tag } from '@una';
import type { GenerateTimetableDraftResult, SafeTeacherResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { formatDateLabel } from '@uni-hub/utils/timetable';
import styles from './TimetableManagement.module.scss';

type DraftCandidatesProps = {
  candidates: GenerateTimetableDraftResult['candidates'];
  selectedIndex: number;
  teachers: SafeTeacherResponse[];
  onSelect: (index: number) => void;
  disabled?: boolean;
};

const getCandidateScoreTone = (
  penaltyScore: number,
  violationCount: number,
): 'success' | 'warning' | 'danger' => {
  if (violationCount > 0) {
    return 'danger';
  }

  return penaltyScore > 0 ? 'warning' : 'success';
};

/** The generated variants as a radio list: penalty, then the teacher preferences each one breaks. */
export const DraftCandidates: React.FC<DraftCandidatesProps> = ({
  candidates,
  selectedIndex,
  teachers,
  onSelect,
  disabled = false,
}) => {
  const { formatMessage, localeTag } = useLanguage();
  const name = useId();

  return (
    <div
      className={styles.candidatesList}
      role="radiogroup"
      aria-label={formatMessage('timetable.candidatesFound')}
    >
      {candidates.map((candidate, index) => {
        const violations = candidate.preferenceViolations ?? [];
        const scoreTone = getCandidateScoreTone(candidate.penaltyScore, violations.length);
        const isSelected = selectedIndex === index;
        const inputId = `${name}-${index}`;
        const detailsId = `${inputId}-details`;

        return (
          <div
            key={candidate.versionId ?? `candidate-${candidate.candidateIndex ?? index}`}
            className={`${styles.candidateCard} ${isSelected ? styles.selectedCandidate : ''}`}
          >
            <input
              id={inputId}
              type="radio"
              name={name}
              className={styles.candidateRadio}
              checked={isSelected}
              disabled={disabled}
              aria-describedby={detailsId}
              onChange={() => onSelect(index)}
            />
            <label htmlFor={inputId} className={styles.candidateHeader}>
              <span>
                {isSelected && <Check size={14} aria-hidden="true" />}{' '}
                {formatMessage('timetable.candidateNumbered', { number: index + 1 })}
              </span>
              <Tag tone={scoreTone}>
                {formatMessage('timetable.penaltyScoreVal', { score: candidate.penaltyScore })}
              </Tag>
            </label>
            <div id={detailsId} className={styles.penaltyDetails}>
              {candidate.penaltyScore === 0 && violations.length === 0 && (
                <span>{formatMessage('timetable.noPenalties')}</span>
              )}
              {violations.length > 0 && (
                <>
                  <Tag tone="danger">
                    {formatMessage('timetable.preferenceViolations', { count: violations.length })}
                  </Tag>
                  <ul className={styles.violationList}>
                    {violations.map((violation) => (
                      <li key={`${violation.eventId}-${violation.date}-${violation.pair}`}>
                        {formatMessage('timetable.preferenceViolationItem', {
                          teacher:
                            teachers.find((teacher) => teacher.id === violation.teacherId)?.name ??
                            violation.teacherId,
                          date: formatDateLabel(violation.date, localeTag),
                          pair: violation.pair,
                        })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
