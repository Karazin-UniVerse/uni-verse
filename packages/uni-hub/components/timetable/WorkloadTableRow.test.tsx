import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { WorkloadTableRow } from './WorkloadTableRow';
import type { WorkloadRow } from './workload';

describe('WorkloadTableRow', () => {
  beforeEach(() => {
    localStorage.setItem('universe-lang', 'en');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('preserves fractional academic hours instead of truncating with parseInt', () => {
    const onUpdate = vi.fn();
    const row: WorkloadRow = {
      id: 'row-1',
      groupKey: 'group-key-1',
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE',
      academicHours: 32,
      groupId: 'group-1',
      isSaturdayOnly: false,
      hasLateSlotAuthorization: false,
    };

    render(
      withLanguage(
        <table>
          <tbody>
            <WorkloadTableRow
              row={row}
              options={{
                teachingType: [{ value: 'LECTURE', label: 'Lecture' }],
                groupOrStream: [{ value: 'group-1', label: 'CS-11' }],
                teacher: [{ value: '', label: 'Unassigned' }],
              }}
              academicGroups={[{ id: 'group-1', code: 'CS-11', subgroups: [] }]}
              onUpdate={onUpdate}
              onGroupOrStreamChange={vi.fn()}
              onRemove={vi.fn()}
            />
          </tbody>
        </table>,
      ),
    );

    const hoursInput = screen.getByLabelText(/^Hours: /);

    fireEvent.change(hoursInput, { target: { value: '32.5' } });

    expect(onUpdate).toHaveBeenCalledWith('row-1', 'academicHours', 32.5);
  });
});
