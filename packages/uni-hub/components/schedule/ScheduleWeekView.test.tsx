import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { ScheduleWeekView } from './ScheduleWeekView';
import { useScheduleToday } from './useScheduleToday';
import type { ScheduleEvent, ScheduleWeekViewProps } from './ScheduleView.types';
import { STORAGE_KEYS } from '@core/constants/storage';

vi.mock('./useScheduleToday', () => ({
  useScheduleToday: vi.fn(),
}));

describe('ScheduleWeekView', () => {
  beforeEach(() => {
    localStorage.setItem(STORAGE_KEYS.LANG, 'en');
    vi.mocked(useToday).mockReturnValue(new Date(2026, 4, 13));
    localStorage.setItem('universe-lang', 'en');
    vi.mocked(useScheduleToday).mockReturnValue(new Date(2026, 4, 13));
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const getTypeNameMock = (type: string): string => {
    switch (type) {
      case 'lecture':
        return 'Lecture';
      case 'lab':
        return 'Laboratory';
      case 'practice':
        return 'Practical class';
      case 'exam':
        return 'Exam';
      default:
        return 'Other';
    }
  };

  const createDefaultProps = (
    overrides?: Partial<ScheduleWeekViewProps>,
  ): ScheduleWeekViewProps => {
    const selectedDate = new Date(2026, 4, 15);

    return {
      selectedDate,
      onSelectDate: vi.fn(),
      getEventsForDate: () => [],
      locale: 'en-US',
      getTypeName: getTypeNameMock,
      ...overrides,
    };
  };

  const renderComponent = (props: ScheduleWeekViewProps) => {
    return render(withLanguage(<ScheduleWeekView {...props} />));
  };

  it('should render week date range heading and previous/next week navigation buttons', () => {
    const props = createDefaultProps();

    renderComponent(props);

    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('May 11 – May 16, 2026');
    expect(screen.getByRole('button', { name: /previous week/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next week/i })).toBeInTheDocument();
  });

  it('should call onSelectDate with -7 days when previous week button is clicked', async () => {
    const user = userEvent.setup();
    const onSelectDate = vi.fn();
    const props = createDefaultProps({ onSelectDate });

    renderComponent(props);

    const prevButton = screen.getByRole('button', { name: /previous week/i });

    await user.click(prevButton);

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith(new Date(2026, 4, 8));
  });

  it('should call onSelectDate with +7 days when next week button is clicked', async () => {
    const user = userEvent.setup();
    const onSelectDate = vi.fn();
    const props = createDefaultProps({ onSelectDate });

    renderComponent(props);

    const nextButton = screen.getByRole('button', { name: /next week/i });

    await user.click(nextButton);

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith(new Date(2026, 4, 22));
  });

  it('should render 6 week day cards for Monday through Saturday', () => {
    const getEventsForDate = vi.fn(() => []);
    const props = createDefaultProps({ getEventsForDate, isCompact: true });

    const { container } = renderComponent(props);

    const weekGrid = container.querySelector('[class*="weekList"]');
    const dayCards = weekGrid ? Array.from(weekGrid.children) : [];

    expect(weekGrid).toBeInTheDocument();
    expect(dayCards).toHaveLength(6);
    expect(getEventsForDate).toHaveBeenCalledTimes(6);

    const expectedWeekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    expectedWeekdays.forEach((weekday) => {
      expect(screen.getByText(weekday)).toBeInTheDocument();
    });
  });

  it('should pass events and today indicator correctly to cards', () => {
    vi.mocked(useScheduleToday).mockReturnValue(new Date(2026, 4, 13));

    const lectureEvent: ScheduleEvent = {
      id: 'evt-1',
      title: 'Operating Systems',
      start: new Date('2026-05-11T08:30:00+03:00'),
      end: new Date('2026-05-11T09:50:00+03:00'),
      type: 'lecture',
      location: 'Aud. 204',
    };
    const getEventsForDate = vi.fn((date: Date) => {
      if (date.getDate() === 11 && date.getMonth() === 4) {
        return [lectureEvent];
      }

      return [];
    });
    const props = createDefaultProps({ getEventsForDate, isCompact: true });

    const { container } = renderComponent(props);

    expect(screen.getByText(/Operating Systems/i)).toBeInTheDocument();
    expect(screen.getByText(/Lecture/i)).toBeInTheDocument();
    expect(screen.getByText(/Aud\. 204/i)).toBeInTheDocument();
    expect(screen.getByText(/08:30|8:30/)).toBeInTheDocument();

    const freeDayPlaceholders = screen.getAllByText('Free day');

    expect(freeDayPlaceholders).toHaveLength(5);

    const weekGrid = container.querySelector('[class*="weekList"]');
    const dayCards = weekGrid ? Array.from(weekGrid.children) : [];

    expect(dayCards).toHaveLength(6);
    expect(dayCards[2]?.className).toContain('today');
    expect(dayCards[0]?.className).not.toContain('today');
    expect(dayCards[1]?.className).not.toContain('today');
    expect(dayCards[3]?.className).not.toContain('today');
    expect(dayCards[4]?.className).not.toContain('today');
    expect(dayCards[5]?.className).not.toContain('today');
  });

  it('places classes by pair and day in the desktop grid', () => {
    const lab: ScheduleEvent = {
      id: 'evt-2',
      title: 'Databases',
      start: new Date('2026-05-13T12:00:00+03:00'),
      end: new Date('2026-05-13T13:20:00+03:00'),
      type: 'lab',
      location: '',
      meetingUrl: 'https://meet.example.com/db',
    };
    const props = createDefaultProps({
      getEventsForDate: (date: Date) => (date.getDate() === 13 ? [lab] : []),
    });

    renderComponent(props);

    const rows = screen.getAllByRole('row');
    const thirdPair = rows.find((row) => row.textContent?.startsWith('312:00'));

    expect(rows).toHaveLength(5);
    expect(thirdPair?.querySelectorAll('td')[2]).toHaveTextContent('Databases');
    expect(thirdPair?.querySelectorAll('td')[2]?.className).toContain('todayColumn');
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Databases/ })).toHaveAttribute(
      'href',
      'https://meet.example.com/db',
    );
  });

  it('shows a continuing indicator in the spanned pair row for pairSpan: 2 events', () => {
    const exam: ScheduleEvent = {
      id: 'exam-week',
      title: 'Algorithms Exam',
      start: new Date('2026-05-13T08:30:00+03:00'),
      end: new Date('2026-05-13T11:30:00+03:00'),
      type: 'exam',
      location: 'Aud. 500',
      pairSpan: 2,
    };
    const props = createDefaultProps({
      getEventsForDate: (date: Date) => (date.getDate() === 13 ? [exam] : []),
    });

    renderComponent(props);

    const rows = screen.getAllByRole('row');
    const firstPair = rows.find((row) => row.textContent?.startsWith('108:30'));
    const secondPair = rows.find((row) => row.textContent?.startsWith('210:10'));

    expect(firstPair?.querySelectorAll('td')[2]).toHaveTextContent('Algorithms Exam');
    expect(secondPair?.querySelectorAll('td')[2]).toHaveTextContent('Algorithms Exam');
  });
});
