import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { AdjustSlotDialog } from './AdjustSlotDialog';
import type { PreviewEvent } from './SchedulePreview.types';

const eventFixture: PreviewEvent = {
  id: 'event-1',
  teachingAssignmentId: 'assignment-1',
  disciplineTitle: 'Algorithms',
  teachingType: 'LECTURE',
  groupIds: ['group-1'],
  date: '2026-11-09',
  pair: 1,
};

const weekdayOptions = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
];

describe('AdjustSlotDialog', () => {
  beforeEach(() => {
    localStorage.setItem('universe-lang', 'en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('does not render when event is null', () => {
    render(
      withLanguage(
        <AdjustSlotDialog
          event={null}
          weekdayOptions={weekdayOptions}
          targetWeekday="1"
          targetPair="1"
          hasConflict={false}
          isSaving={false}
          error={null}
          onWeekdayChange={vi.fn()}
          onPairChange={vi.fn()}
          onClose={vi.fn()}
          onSubmit={vi.fn()}
        />,
      ),
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('allows changing weekday and pair and submits the form', async () => {
    const onWeekdayChange = vi.fn();
    const onPairChange = vi.fn();
    const onSubmit = vi.fn();
    const user = userEvent.setup();

    render(
      withLanguage(
        <AdjustSlotDialog
          event={eventFixture}
          weekdayOptions={weekdayOptions}
          targetWeekday="1"
          targetPair="1"
          hasConflict={false}
          isSaving={false}
          error={null}
          onWeekdayChange={onWeekdayChange}
          onPairChange={onPairChange}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />,
      ),
    );

    const dialog = screen.getByRole('dialog');

    expect(within(dialog).getByText('Algorithms')).toBeInTheDocument();
    expect(within(dialog).getByText(/Monday, pair 1/)).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Weekday'), '2');
    await user.selectOptions(within(dialog).getByLabelText('Pair'), '3');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(onWeekdayChange).toHaveBeenCalledWith('2');
    expect(onPairChange).toHaveBeenCalledWith('3');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables saving when a conflict exists and renders error feedback', () => {
    render(
      withLanguage(
        <AdjustSlotDialog
          event={eventFixture}
          weekdayOptions={weekdayOptions}
          targetWeekday="2"
          targetPair="2"
          hasConflict
          isSaving={false}
          error="Slot unavailable"
          onWeekdayChange={vi.fn()}
          onPairChange={vi.fn()}
          onClose={vi.fn()}
          onSubmit={vi.fn()}
        />,
      ),
    );

    const dialog = screen.getByRole('dialog');
    const alerts = within(dialog).getAllByRole('alert');

    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent(/conflicts/i);
    expect(alerts[1]).toHaveTextContent('Slot unavailable');
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('disables controls while saving', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(
      withLanguage(
        <AdjustSlotDialog
          event={eventFixture}
          weekdayOptions={weekdayOptions}
          targetWeekday="1"
          targetPair="1"
          hasConflict={false}
          isSaving
          error={null}
          onWeekdayChange={vi.fn()}
          onPairChange={vi.fn()}
          onClose={onClose}
          onSubmit={vi.fn()}
        />,
      ),
    );

    const dialog = screen.getByRole('dialog');

    expect(within(dialog).getByLabelText('Weekday')).toBeDisabled();
    expect(within(dialog).getByLabelText('Pair')).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });
});
