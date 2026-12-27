import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { SchedulePreview } from './SchedulePreview';
import type { PreviewEvent } from './SchedulePreview.types';

const events: PreviewEvent[] = [
  {
    id: 'event-1',
    teachingAssignmentId: 'assignment-1',
    disciplineTitle: 'Алгоритми',
    teachingType: 'LECTURE',
    teacherId: 'teacher-1',
    groupIds: ['group-1'],
    date: '2026-11-09',
    pair: 1,
  },
  {
    id: 'event-2',
    teachingAssignmentId: 'assignment-2',
    disciplineTitle: 'Бази даних',
    teachingType: 'LABORATORY',
    teacherId: 'teacher-2',
    groupIds: ['group-1'],
    date: '2026-11-10',
    pair: 2,
  },
];

const renderPreview = (onAdjust?: (event: PreviewEvent, weekday: number) => void) =>
  render(withLanguage(<SchedulePreview events={events} academicGroups={[]} onAdjust={onAdjust} />));

describe('SchedulePreview', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows the whole week in the grid view', () => {
    renderPreview();

    expect(screen.getByText('Алгоритми')).toBeInTheDocument();
    expect(screen.getByText('Бази даних')).toBeInTheDocument();
  });

  it('keeps the week grid reachable for keyboard scrolling', () => {
    renderPreview();

    expect(screen.getByRole('tabpanel', { name: 'Тиждень' })).toHaveAttribute('tabindex', '0');
  });

  it('switches to the day view and shows one day at a time', async () => {
    const user = userEvent.setup();

    renderPreview();
    await user.click(screen.getByRole('tab', { name: 'За днями' }));

    expect(screen.getByText('Алгоритми')).toBeInTheDocument();
    expect(screen.queryByText('Бази даних')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^Вт \(вівторок\), занять: 1$/i }));

    expect(screen.getByText('Бази даних')).toBeInTheDocument();
    expect(screen.queryByText('Алгоритми')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^Ср \(середа\), занять: 0$/i }));

    expect(screen.getByText('На цей день занять немає')).toBeInTheDocument();
  });

  it('names teachers from the directory instead of showing their ids', () => {
    render(
      withLanguage(
        <SchedulePreview
          events={events}
          academicGroups={[]}
          teachers={[{ id: 'teacher-1', name: 'Маций О.Б.' }]}
        />,
      ),
    );

    expect(screen.getAllByText('Маций О.Б.')).toHaveLength(2);
    expect(screen.queryByText('teacher-1')).not.toBeInTheDocument();
    expect(screen.queryByText('teacher-2')).not.toBeInTheDocument();
  });

  it('reports the weekday of the card chosen for adjustment', async () => {
    const onAdjust = vi.fn();
    const user = userEvent.setup();

    renderPreview(onAdjust);
    await user.click(screen.getAllByRole('button', { name: /^Змінити слот/ })[1]);

    expect(onAdjust).toHaveBeenCalledWith(events[1], 2);
  });

  it('blocks unsafe meetingUrl schemes while rendering https links', () => {
    render(
      withLanguage(
        <SchedulePreview
          events={[
            { ...events[0], meetingUrl: 'javascript:alert(1)' },
            { ...events[1], meetingUrl: 'https://meet.google.com/abc-defg-hij' },
          ]}
          academicGroups={[]}
        />,
      ),
    );

    const links = screen.getAllByRole('link', { name: 'Онлайн : Бази даних' });

    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  });
});
