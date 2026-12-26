import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, within, waitFor } from '@testing-library/react';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { useMediaQuery } from '@uni-hub/hooks/useMediaQuery';
import { useMySchedule } from '@uni-hub/hooks/useMySchedule';
import userEvent from '@testing-library/user-event';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { ROLE } from '@core/constants/roles';
import {
  createQueryClientWrapper,
  withLanguage,
  withQueryClient,
  withToast,
} from '@uni-hub/utils/test-utils';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { exportToICS } from './helpers';
import { ScheduleMeetingDialog } from './ScheduleMeetingDialog';
import { ScheduleRescheduleDialog } from './ScheduleRescheduleDialog';
import { ScheduleView } from './ScheduleView';
import { useEventReschedule } from './useEventReschedule';
import { useMeetingUrlEditor } from './useMeetingUrlEditor';
import type { ScheduleEvent } from './ScheduleView.types';

vi.mock('@uni-hub/hooks/useMediaQuery', () => ({
  useMediaQuery: vi.fn(),
}));

vi.mock('@uni-hub/hooks/useCurrentUser', () => ({
  useCurrentUser: vi.fn(() => ({ userId: null, roles: [] })),
}));

vi.mock('@uni-hub/hooks/useMySchedule', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@uni-hub/hooks/useMySchedule')>();

  return { useMySchedule: vi.fn(actual.useMySchedule) };
});

vi.mock('./helpers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./helpers')>();

  return {
    ...actual,
    exportToICS: vi.fn(),
  };
});

// The view shows the local day, so "today" must be the local date, not the UTC one.
const toLocalIsoDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

describe('ScheduleView component', () => {
  const originalTimeZone = process.env.TZ;

  beforeEach(async () => {
    vi.clearAllMocks();
    // An early Wednesday: a teaching day on which no class has started yet, whenever the suite runs.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 11, 5));
    const actualSchedule = await vi.importActual<typeof import('@uni-hub/hooks/useMySchedule')>(
      '@uni-hub/hooks/useMySchedule',
    );

    vi.mocked(useMySchedule).mockImplementation(actualSchedule.useMySchedule);
    vi.mocked(useMediaQuery).mockReturnValue(false);
    vi.mocked(useCurrentUser).mockReturnValue({ userId: null, roles: [] });
    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listRescheduleRequests').mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    });
    vi.spyOn(timetableApi, 'listMyRescheduleRequests').mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    });
    vi.spyOn(timetableApi, 'listPreferenceSemesters').mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    vi.restoreAllMocks();

    if (originalTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimeZone;
    }
  });

  const renderScheduleView = (events?: ScheduleEvent[]) => {
    if (events) {
      vi.mocked(useMySchedule).mockReturnValue({
        events,
        isError: false,
        isLoadFailed: false,
        isLoading: false,
        refetch: vi.fn(),
      });
    }

    return render(withQueryClient(withToast(withLanguage(<ScheduleView />))));
  };

  const signInAsInstructor = (): void => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'instructor', roles: [ROLE.INSTRUCTOR] });
  };

  it('should refresh every occurrence after changing the assignment meeting link', async () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'instructor', roles: ['INSTRUCTOR'] });
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const event = {
      id: 'one',
      teachingAssignmentId: 'assignment',
      canEditMeetingUrl: true,
      canReschedule: true,
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE' as const,
      date: '2026-11-11',
      pair: 1,
      meetingUrl: 'https://old.example/',
    };
    const getEvents = vi
      .spyOn(timetableApi, 'getMyScheduleEvents')
      .mockResolvedValueOnce({ data: [event, { ...event, id: 'two', pair: 2 }] })
      .mockResolvedValue({
        data: [
          { ...event, meetingUrl: 'https://new.example/' },
          { ...event, id: 'two', pair: 2, meetingUrl: 'https://new.example/' },
        ],
      });

    vi.spyOn(timetableApi, 'updateMeetingUrl').mockResolvedValue({
      data: {
        id: 'assignment',
        curriculumPlanId: 'plan',
        disciplineTitle: 'Algorithms',
        teachingType: 'LECTURE',
        academicHours: 32,
      },
    });
    const user = userEvent.setup();

    renderScheduleView();
    await user.click(
      (await screen.findAllByRole('button', { name: /Редагувати посилання на пару/i }))[0],
    );
    await user.clear(screen.getByLabelText(/URL/i));
    await user.type(screen.getByLabelText(/URL/i), 'https://new.example/');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));
    expect(
      screen
        .getAllByRole('link', { name: /Приєднатися/i })
        .map((link) => link.getAttribute('href')),
    ).toEqual(['https://new.example/', 'https://new.example/']);
  });

  it('hides teacher slot preferences for non-instructor roles', () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'admin', roles: ['ADMIN'] });

    renderScheduleView();

    expect(screen.queryByText(/Побажання щодо розкладу/i)).not.toBeInTheDocument();
  });

  it.each([
    { fails: false, week: false },
    { fails: true, week: false },
    { fails: false, week: true },
  ])('reschedules an admin event and reports conflicts (%o)', async ({ fails, week }) => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'admin', roles: ['ADMIN'] });
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const todayIso = toLocalIsoDate(new Date());
    const initialEvent = {
      id: 'event-1',
      teachingAssignmentId: 'assignment-1',
      canEditMeetingUrl: true,
      canReschedule: true,
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE' as const,
      date: todayIso,
      pair: 1,
      pairSpan: 1,
      groupCodes: ['Online'],
    };

    vi.spyOn(timetableApi, 'listRescheduleRequests').mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    });
    vi.spyOn(timetableApi, 'listMyRescheduleRequests').mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    });
    const getMyEvents = vi
      .spyOn(timetableApi, 'getMyScheduleEvents')
      .mockResolvedValueOnce({ data: [initialEvent] })
      .mockResolvedValue({
        data: [{ ...initialEvent, date: '2026-11-13', pair: 3 }],
      });
    const reschedule = vi.spyOn(timetableApi, 'rescheduleEvent');

    vi.spyOn(timetableApi, 'previewReschedule').mockResolvedValue({
      data: {
        changes: [
          {
            eventId: 'event-1',
            oldDate: todayIso,
            oldPair: 1,
            newDate: '2026-11-13',
            newPair: 3,
          },
        ],
      },
    });

    if (fails) {
      reschedule.mockRejectedValue(new Error('Teacher conflict (HTTP 409)'));
    } else {
      reschedule.mockResolvedValue({
        data: {
          changes: [
            {
              eventId: 'event-1',
              oldDate: todayIso,
              oldPair: 1,
              newDate: '2026-11-13',
              newPair: 3,
            },
          ],
        },
      });
    }

    const user = userEvent.setup();

    renderScheduleView();

    if (week) {
      await user.click(screen.getByRole('radio', { name: 'Тиждень' }));
    }

    await user.click(await screen.findByRole('button', { name: /^Перенести заняття:/ }));

    const dialog = screen.getByRole('dialog');

    await user.clear(within(dialog).getByLabelText('Нова дата'));
    await user.type(within(dialog).getByLabelText('Нова дата'), '2026-11-13');
    await user.selectOptions(within(dialog).getByLabelText('Пара'), '3');
    await user.type(within(dialog).getByLabelText('Причина'), 'Makeup');
    await user.click(within(dialog).getByRole('button', { name: 'Переглянути зміни' }));
    await user.click(
      await within(dialog).findByRole('button', { name: 'Підтвердити перенесення' }),
    );

    expect(reschedule).toHaveBeenCalledWith('event-1', {
      scope: 'ONCE',
      newDate: '2026-11-13',
      newPair: 3,
      reason: 'Makeup',
    });

    if (fails) {
      const alert = await within(dialog).findByRole('alert');

      expect(alert).toHaveTextContent('Перенесення створює конфлікт у розкладі');
      expect(alert).not.toHaveTextContent('Teacher conflict');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    } else {
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(getMyEvents).toHaveBeenCalledTimes(2));
      expect(await screen.findAllByText(/12:00/)).not.toHaveLength(0);
    }
  });

  it('allows an instructor to preview and submit a series reschedule request while keeping input on conflict', async () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'teacher-1', roles: ['INSTRUCTOR'] });
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const todayIso = toLocalIsoDate(new Date());

    vi.spyOn(timetableApi, 'listPreferenceSemesters').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listRescheduleRequests').mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    });
    vi.spyOn(timetableApi, 'listMyRescheduleRequests').mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 20 },
    });
    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValue({
      data: [
        {
          id: 'event-1',
          teachingAssignmentId: 'assignment-1',
          canEditMeetingUrl: true,
          canReschedule: true,
          disciplineTitle: 'Calculus',
          teachingType: 'LECTURE' as const,
          date: todayIso,
          pair: 1,
          pairSpan: 1,
          groupCodes: ['KS11'],
        },
      ],
    });
    const preview = vi.spyOn(timetableApi, 'previewReschedule').mockResolvedValue({
      data: {
        changes: [
          {
            eventId: 'event-1',
            oldDate: todayIso,
            oldPair: 1,
            newDate: '2026-11-13',
            newPair: 3,
          },
          {
            eventId: 'event-2',
            oldDate: '2026-11-19',
            oldPair: 1,
            newDate: '2026-11-20',
            newPair: 3,
          },
        ],
      },
    });
    const createRequest = vi
      .spyOn(timetableApi, 'createRescheduleRequest')
      .mockRejectedValueOnce(new Error('Target occupied (HTTP 409)'))
      .mockResolvedValueOnce({
        data: {
          id: 'req-1',
          eventId: 'event-1',
          newDate: '2026-11-13',
          newPair: 3,
          scope: 'SERIES',
          reason: 'Conference travel',
          requesterName: 'Teacher',
          disciplineTitle: 'Calculus',
          status: 'PENDING',
          changes: [],
          createdAt: '2026-11-12T10:00:00Z',
          decidedAt: null,
          decisionExplanation: null,
        },
      });

    const user = userEvent.setup();

    renderScheduleView();

    await user.click(await screen.findByRole('button', { name: /^Перенести заняття:/ }));

    const dialog = screen.getByRole('dialog');

    await user.clear(within(dialog).getByLabelText('Нова дата'));
    await user.type(within(dialog).getByLabelText('Нова дата'), '2026-11-13');
    await user.selectOptions(within(dialog).getByLabelText('Пара'), '3');
    await user.click(within(dialog).getByRole('radio', { name: 'Це та наступні заняття' }));
    await user.type(within(dialog).getByLabelText('Причина'), 'Conference travel');
    await user.click(within(dialog).getByRole('button', { name: 'Переглянути зміни' }));

    expect(preview).toHaveBeenCalledTimes(1);
    expect(await within(dialog).findByText(/20 лист\. 2026 р\., пара 3/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Підтвердити перенесення' }));
    const alert = await within(dialog).findByRole('alert');

    expect(alert).toHaveTextContent('Перенесення створює конфлікт у розкладі');
    expect(alert).not.toHaveTextContent('Target occupied');
    expect(within(dialog).getByLabelText('Причина')).toHaveValue('Conference travel');

    await user.click(within(dialog).getByRole('button', { name: 'Підтвердити перенесення' }));
    expect(createRequest).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }, 15_000);

  it.each([
    {
      failure: 'Invalid rescheduling proposal (HTTP 400)',
      text: 'Неможливо перенести заняття на цю дату чи пару',
    },
    { failure: 'STARTED_EVENT', text: 'Неможливо перенести заняття на цю дату чи пару' },
    { failure: 'Internal server error (HTTP 500)', text: 'Не вдалося перенести заняття' },
  ])('shows localized text for server failure "$failure"', async ({ failure, text }) => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'admin', roles: ['ADMIN'] });
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const todayIso = toLocalIsoDate(new Date());

    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValue({
      data: [
        {
          id: 'event-1',
          teachingAssignmentId: 'assignment-1',
          canEditMeetingUrl: true,
          canReschedule: true,
          disciplineTitle: 'Algorithms',
          teachingType: 'LECTURE' as const,
          date: todayIso,
          pair: 1,
          pairSpan: 1,
          groupCodes: ['Online'],
        },
      ],
    });
    vi.spyOn(timetableApi, 'previewReschedule').mockRejectedValue(new Error(failure));

    const user = userEvent.setup();

    renderScheduleView();

    await user.click(await screen.findByRole('button', { name: /^Перенести заняття:/ }));

    const dialog = screen.getByRole('dialog');

    await user.type(within(dialog).getByLabelText('Причина'), 'Makeup');
    await user.click(within(dialog).getByRole('button', { name: 'Переглянути зміни' }));

    const alert = await within(dialog).findByRole('alert');

    expect(alert).toHaveTextContent(text);
    expect(alert).not.toHaveTextContent(failure);
    expect(within(dialog).getByLabelText('Причина')).toHaveValue('Makeup');
  });

  it('offers rescheduling on the event card, not inside the meeting link dialog', async () => {
    signInAsInstructor();
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const start = new Date(2026, 10, 11, 10, 10);
    const user = userEvent.setup();

    renderScheduleView([
      {
        id: 'event-1',
        teachingAssignmentId: 'assignment-1',
        canEditMeetingUrl: true,
        canReschedule: true,
        title: 'Algorithms',
        start,
        end: start,
        type: 'lecture',
        location: 'Online',
      },
    ]);

    expect(
      screen.getByRole('button', { name: 'Перенести заняття: Algorithms' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Редагувати посилання на пару/i }));

    expect(
      within(screen.getByRole('dialog')).queryByRole('button', { name: /Перенести/ }),
    ).not.toBeInTheDocument();
  });

  it('does not offer rescheduling once the class has started', () => {
    signInAsInstructor();
    vi.mocked(useMediaQuery).mockReturnValue(true);
    vi.setSystemTime(new Date(2026, 10, 11, 12));
    const start = new Date(2026, 10, 11, 10, 10);

    renderScheduleView([
      {
        id: 'event-1',
        teachingAssignmentId: 'assignment-1',
        canEditMeetingUrl: true,
        canReschedule: true,
        title: 'Algorithms',
        start,
        end: start,
        type: 'lecture',
        location: 'Online',
      },
    ]);

    expect(screen.queryByRole('button', { name: /^Перенести заняття/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Редагувати посилання на пару/i }),
    ).toBeInTheDocument();
  });

  it('explains that a reschedule request for the class is already pending', async () => {
    signInAsInstructor();
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const start = new Date(2026, 10, 11, 10, 10);

    vi.spyOn(timetableApi, 'previewReschedule').mockResolvedValue({ data: { changes: [] } });
    vi.spyOn(timetableApi, 'createRescheduleRequest').mockRejectedValue(
      new Error('A pending rescheduling request already exists for this event (HTTP 409)'),
    );
    const user = userEvent.setup();

    renderScheduleView([
      {
        id: 'event-1',
        teachingAssignmentId: 'assignment-1',
        canReschedule: true,
        title: 'Algorithms',
        start,
        end: start,
        type: 'lecture',
        location: 'Online',
      },
    ]);
    await user.click(screen.getByRole('button', { name: /^Перенести заняття:/ }));

    const dialog = screen.getByRole('dialog');

    await user.type(within(dialog).getByLabelText('Причина'), 'Makeup');
    await user.click(within(dialog).getByRole('button', { name: 'Переглянути зміни' }));
    await user.click(
      await within(dialog).findByRole('button', { name: 'Підтвердити перенесення' }),
    );

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('вже очікує погодження');
  });

  it('opens on Monday when today is a Sunday', () => {
    vi.mocked(useMediaQuery).mockReturnValue(true);
    vi.setSystemTime(new Date(2026, 10, 15, 12));

    renderScheduleView();

    expect(screen.getByRole('button', { pressed: true })).toHaveAccessibleName(/16/);
  });

  it('keeps an empty schedule on screen when a background refetch fails', () => {
    vi.mocked(useMySchedule).mockReturnValue({
      events: [],
      isError: true,
      isLoadFailed: false,
      isLoading: false,
      refetch: vi.fn(),
    });
    renderScheduleView();

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /наступний місяць/i })).toBeInTheDocument();
  });

  it('does not offer rescheduling or link editing to students', () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'student', roles: [ROLE.MOODLE_STUDENT] });
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const start = new Date();

    renderScheduleView([
      {
        id: 'event-1',
        teachingAssignmentId: 'assignment-1',
        title: 'Algorithms',
        start,
        end: start,
        type: 'lecture',
        location: 'Online',
      },
    ]);

    expect(screen.queryByRole('button', { name: /^Перенести заняття/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Редагувати посилання на пару/i }),
    ).not.toBeInTheDocument();
  });

  it('should render schedule view in default month mode on desktop', () => {
    vi.mocked(useMediaQuery).mockReturnValue(false);

    renderScheduleView();

    const monthRadio = screen.getByRole('radio', { name: /^(місяць|month)$/i });
    const weekRadio = screen.getByRole('radio', { name: /^(тиждень|week)$/i });
    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    expect(useMediaQuery).toHaveBeenCalledWith('less', BREAKPOINTS.md);
    expect(monthRadio).toBeChecked();
    expect(weekRadio).not.toBeChecked();
    expect(dayRadio).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: /попередній місяць|previous month/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /наступний місяць|next month/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /попередній день|previous day/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /попередній тиждень|previous week/i }),
    ).not.toBeInTheDocument();
  });

  it('should switch to week view when week mode is selected in toolbar', async () => {
    const user = userEvent.setup();

    renderScheduleView();

    const weekRadio = screen.getByRole('radio', { name: /^(тиждень|week)$/i });

    await user.click(weekRadio);

    expect(weekRadio).toBeChecked();
    expect(screen.getByRole('radio', { name: /^(місяць|month)$/i })).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: /попередній тиждень|previous week/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /наступний тиждень|next week/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /попередній місяць|previous month/i }),
    ).not.toBeInTheDocument();
  });

  it('should switch to day view when day mode is selected in toolbar', async () => {
    const user = userEvent.setup();

    renderScheduleView();

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    await user.click(dayRadio);

    expect(dayRadio).toBeChecked();
    expect(screen.getByRole('radio', { name: /^(місяць|month)$/i })).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: /попередній день|previous day/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /наступний день|next day/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /попередній місяць|previous month/i }),
    ).not.toBeInTheDocument();
  });

  it('should default to day view when viewport is mobile (breakpoint md)', () => {
    vi.mocked(useMediaQuery).mockReturnValue(true);

    renderScheduleView();

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });
    const monthRadio = screen.getByRole('radio', { name: /^(місяць|month)$/i });

    expect(useMediaQuery).toHaveBeenCalledWith('less', BREAKPOINTS.md);
    expect(dayRadio).toBeChecked();
    expect(monthRadio).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: /попередній день|previous day/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /наступний день|next day/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /попередній місяць|previous month/i }),
    ).not.toBeInTheDocument();
  });

  it('should trigger exportToICS when export button is clicked', async () => {
    const user = userEvent.setup();

    renderScheduleView();

    const exportButton = screen.getByRole('button', { name: /експорт|export/i });

    await user.click(exportButton);

    expect(exportToICS).toHaveBeenCalledTimes(1);
    expect(exportToICS).toHaveBeenCalledWith([]);
  });

  it('should switch to day view when a day cell is clicked in month view', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 10));

    const user = userEvent.setup();

    renderScheduleView();

    const dayCells = screen.getAllByRole('button', { name: /15/ });

    await user.click(dayCells[0]);

    expect(screen.getByRole('radio', { name: /^(день|day)$/i })).toBeChecked();
    expect(
      screen.getByRole('button', { name: /попередній день|previous day/i }),
    ).toBeInTheDocument();
  });

  it('should open subscription modal when subscribe button is clicked', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValue({
      data: { id: 'tok-1', userId: 'user-1', token: 'mock-token-abc' },
    });
    const user = userEvent.setup();

    renderScheduleView();

    const subscribeButton = screen.getByRole('button', { name: /підписка на календар/i });

    await user.click(subscribeButton);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /копіювати/i })).toBeInTheDocument();
  });

  it('shows existing subscription notice when token is null and allows rotating to a new link', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValue({
      data: { id: 'tok-existing', userId: 'user-1', token: null },
    });
    const rotateSpy = vi
      .spyOn(timetableApi, 'rotateSubscriptionToken')
      .mockRejectedValueOnce(new Error('Rotate failed'))
      .mockResolvedValueOnce({
        data: { id: 'tok-rotated', userId: 'user-1', token: 'rotated-token-xyz' },
      });
    const user = userEvent.setup();

    renderScheduleView();

    await user.click(screen.getByRole('button', { name: /підписка на календар/i }));

    const dialog = screen.getByRole('dialog');

    expect(
      await within(dialog).findByText(/активне посилання підписки на календар вже існує/i),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /згенерувати нове посилання/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /не вдалося згенерувати нове посилання/i,
    );

    await user.click(within(dialog).getByRole('button', { name: /спробувати знову/i }));

    await waitFor(() => expect(rotateSpy).toHaveBeenCalledTimes(2));
    expect(await within(dialog).findByDisplayValue(/rotated-token-xyz/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /копіювати/i })).toBeEnabled();
  });

  it('should render meeting URL link for online events', async () => {
    const testDate = new Date(new Date().setHours(10, 10, 0, 0));
    const customEvents: ScheduleEvent[] = [
      {
        id: 'evt-online-1',
        title: 'Теорія алгоритмів',
        start: testDate,
        end: new Date(testDate.getTime() + 80 * 60 * 1000),
        type: 'lecture',
        location: 'Дистанційно',
        meetingUrl: 'https://meet.google.com/test-meet',
        teachingAssignmentId: 'assign-1',
      },
    ];
    const user = userEvent.setup();

    renderScheduleView(customEvents);

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    await user.click(dayRadio);

    const meetingLink = screen.getByRole('link', { name: /приєднатися до заняття/i });

    expect(meetingLink).toHaveAttribute('href', 'https://meet.google.com/test-meet');
  });

  it('should allow teacher to edit meeting URL via modal', async () => {
    const updateSpy = vi.spyOn(timetableApi, 'updateMeetingUrl').mockResolvedValue({
      data: {
        id: 'assign-1',
        curriculumPlanId: 'plan-1',
        disciplineTitle: 'Теорія алгоритмів',
        teachingType: 'LECTURE',
        academicHours: 32,
        teacherId: 'teacher-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
        meetingUrl: 'https://zoom.us/j/999999',
      },
    });

    const testDate = new Date(new Date().setHours(10, 10, 0, 0));
    const customEvents: ScheduleEvent[] = [
      {
        id: 'evt-editable-1',
        title: 'Теорія алгоритмів',
        start: testDate,
        end: new Date(testDate.getTime() + 80 * 60 * 1000),
        type: 'lecture',
        location: 'Дистанційно',
        teachingAssignmentId: 'assign-1',
        canEditMeetingUrl: true,
        canReschedule: true,
      },
    ];
    const user = userEvent.setup();

    signInAsInstructor();
    renderScheduleView(customEvents);

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    await user.click(dayRadio);

    const editBtn = screen.getByRole('button', { name: /Редагувати посилання на пару/i });

    await user.click(editBtn);

    const input = screen.getByPlaceholderText(/https:\/\/meet\.google\.com/i);

    await user.clear(input);
    await user.type(input, 'https://zoom.us/j/999999');

    const saveBtn = screen.getByRole('button', { name: /зберегти/i });

    await user.click(saveBtn);

    expect(updateSpy).toHaveBeenCalledWith('assign-1', 'https://zoom.us/j/999999');
  });

  it('should pass null to updateMeetingUrl when clearing meeting URL', async () => {
    const updateSpy = vi.spyOn(timetableApi, 'updateMeetingUrl').mockResolvedValue({
      data: {
        id: 'assign-1',
        curriculumPlanId: 'plan-1',
        disciplineTitle: 'Теорія алгоритмів',
        teachingType: 'LECTURE',
        academicHours: 32,
        teacherId: 'teacher-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
        meetingUrl: null,
      },
    });

    const testDate = new Date(new Date().setHours(10, 10, 0, 0));
    const customEvents: ScheduleEvent[] = [
      {
        id: 'evt-editable-clear',
        title: 'Теорія алгоритмів',
        start: testDate,
        end: new Date(testDate.getTime() + 80 * 60 * 1000),
        type: 'lecture',
        location: 'Дистанційно',
        meetingUrl: 'https://zoom.us/j/999999',
        teachingAssignmentId: 'assign-1',
        canEditMeetingUrl: true,
        canReschedule: true,
      },
    ];
    const user = userEvent.setup();

    signInAsInstructor();
    renderScheduleView(customEvents);

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    await user.click(dayRadio);

    const editBtn = screen.getByRole('button', { name: /Редагувати посилання на пару/i });

    await user.click(editBtn);

    const input = screen.getByPlaceholderText(/https:\/\/meet\.google\.com/i);

    await user.clear(input);

    const saveBtn = screen.getByRole('button', { name: /зберегти/i });

    await user.click(saveBtn);

    expect(updateSpy).toHaveBeenCalledWith('assign-1', null);
  });

  it('should validate meeting URL on client side and prevent API call for invalid URL', async () => {
    const updateSpy = vi.spyOn(timetableApi, 'updateMeetingUrl');

    const testDate = new Date(new Date().setHours(10, 10, 0, 0));
    const customEvents: ScheduleEvent[] = [
      {
        id: 'evt-editable-2',
        title: 'Теорія алгоритмів',
        start: testDate,
        end: new Date(testDate.getTime() + 80 * 60 * 1000),
        type: 'lecture',
        location: 'Дистанційно',
        teachingAssignmentId: 'assign-2',
        canEditMeetingUrl: true,
        canReschedule: true,
      },
    ];
    const user = userEvent.setup();

    signInAsInstructor();
    renderScheduleView(customEvents);

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    await user.click(dayRadio);

    const editBtn = screen.getByRole('button', { name: /Редагувати посилання на пару/i });

    await user.click(editBtn);

    const input = screen.getByPlaceholderText(/https:\/\/meet\.google\.com/i);

    await user.clear(input);
    await user.type(input, 'http://example.com/room');

    const saveBtn = screen.getByRole('button', { name: /зберегти/i });

    await user.click(saveBtn);

    expect(updateSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/посилання має починатися з https:\/\//i);
  });

  it('should show error message and allow retry when createSubscriptionToken fails', async () => {
    const createTokenSpy = vi
      .spyOn(timetableApi, 'createSubscriptionToken')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({
        data: { id: 'tok-1', userId: 'user-1', token: 'retry-token' },
      });
    const user = userEvent.setup();

    renderScheduleView();

    const subscribeButton = screen.getByRole('button', { name: /підписка на календар/i });

    await user.click(subscribeButton);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getAllByText(/не вдалося створити посилання для підписки/i).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByDisplayValue(/feed\/personal/i)).not.toBeInTheDocument();

    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /спробувати знову/i }),
    );

    await waitFor(() => expect(createTokenSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByDisplayValue(/retry-token/)).toBeInTheDocument();
  });

  it('should not update event and show error when updateMeetingUrl fails', async () => {
    vi.spyOn(timetableApi, 'updateMeetingUrl').mockRejectedValue(new Error('Update failed'));

    const testDate = new Date(new Date().setHours(10, 10, 0, 0));
    const customEvents: ScheduleEvent[] = [
      {
        id: 'evt-fail-1',
        title: 'Теорія алгоритмів',
        start: testDate,
        end: new Date(testDate.getTime() + 80 * 60 * 1000),
        type: 'lecture',
        location: 'Дистанційно',
        teachingAssignmentId: 'assign-fail',
        canEditMeetingUrl: true,
        canReschedule: true,
      },
    ];
    const user = userEvent.setup();

    signInAsInstructor();
    renderScheduleView(customEvents);

    const dayRadio = screen.getByRole('radio', { name: /^(день|day)$/i });

    await user.click(dayRadio);

    const editBtn = screen.getByRole('button', { name: /Редагувати посилання на пару/i });

    await user.click(editBtn);

    const input = screen.getByPlaceholderText(/https:\/\/meet\.google\.com/i);

    await user.clear(input);
    await user.type(input, 'https://zoom.us/j/123456');

    const saveBtn = screen.getByRole('button', { name: /зберегти/i });

    await user.click(saveBtn);

    expect(screen.getAllByText(/не вдалося оновити посилання на заняття/i).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('should have closeLabel on subscription modal', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValue({
      data: { id: 'tok-1', userId: 'user-1', token: 'mock-token' },
    });
    const user = userEvent.setup();

    renderScheduleView();

    const subscribeButton = screen.getByRole('button', { name: /підписка на календар/i });

    await user.click(subscribeButton);

    const closeButtons = screen.getAllByRole('button', { name: /закрити/i });

    expect(closeButtons.length).toBeGreaterThan(0);
  });

  it('shows error state with Retry button on load failure instead of empty calendar grid', async () => {
    vi.mocked(useCurrentUser).mockReturnValue({
      userId: 'student-1',
      roles: [ROLE.MOODLE_STUDENT],
    });
    const getEvents = vi
      .spyOn(timetableApi, 'getMyScheduleEvents')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ data: [] });
    const user = userEvent.setup();

    renderScheduleView();

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent('Не вдалося завантажити опублікований розклад');
    expect(screen.queryByRole('button', { name: /попередній місяць/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /спробувати знову/i }));

    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: /попередній місяць/i })).toBeInTheDocument();
  });

  it('guards meeting URL editing and save when teachingAssignmentId is missing', async () => {
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const updateSpy = vi.spyOn(timetableApi, 'updateMeetingUrl');
    const start = new Date();

    signInAsInstructor();
    renderScheduleView([
      {
        id: 'evt-no-assignment',
        title: 'Consultation',
        start,
        end: start,
        type: 'consultation',
        location: 'Online',
      },
    ]);

    expect(
      screen.queryByRole('button', { name: /Редагувати посилання на пару/i }),
    ).not.toBeInTheDocument();

    const wrapper = ({ children }: { children: React.ReactNode }) =>
      withToast(withLanguage(children as React.ReactElement));
    const queryWrapper = createQueryClientWrapper();
    const { result } = renderHook(() => useMeetingUrlEditor(), {
      wrapper: ({ children }) => queryWrapper({ children: wrapper({ children }) }),
    });

    act(() => {
      result.current.openEditor({
        id: 'evt-no-assignment',
        title: 'Consultation',
        start,
        end: start,
        type: 'consultation',
        location: 'Online',
      });
      result.current.setMeetingUrlInput('https://meet.google.com/valid');
    });

    await act(async () => {
      await result.current.saveMeetingUrl();
    });

    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('hides stale reschedule preview whenever a form field changes', async () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'admin', roles: [ROLE.ADMIN] });
    vi.mocked(useMediaQuery).mockReturnValue(true);
    const todayIso = toLocalIsoDate(new Date());

    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValue({
      data: [
        {
          id: 'event-1',
          teachingAssignmentId: 'assignment-1',
          canEditMeetingUrl: true,
          canReschedule: true,
          disciplineTitle: 'Algorithms',
          teachingType: 'LECTURE' as const,
          date: todayIso,
          pair: 1,
          pairSpan: 1,
          groupCodes: ['Online'],
        },
      ],
    });
    vi.spyOn(timetableApi, 'previewReschedule').mockResolvedValue({
      data: {
        changes: [
          {
            eventId: 'event-1',
            oldDate: todayIso,
            oldPair: 1,
            newDate: '2026-11-13',
            newPair: 3,
          },
        ],
      },
    });
    const user = userEvent.setup();

    renderScheduleView();

    await user.click(await screen.findByRole('button', { name: /^Перенести заняття:/ }));

    const dialog = screen.getByRole('dialog');

    await user.type(within(dialog).getByLabelText('Причина'), 'Makeup');
    await user.click(within(dialog).getByRole('button', { name: 'Переглянути зміни' }));

    expect(await within(dialog).findByText(/13 лист\. 2026 р\., пара 3/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Підтвердити перенесення' }),
    ).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Пара'), '4');

    expect(within(dialog).queryByText(/13 лист\. 2026 р\., пара 3/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Переглянути зміни' })).toBeInTheDocument();
  });

  it('shows localized error toast when copying subscription link fails', async () => {
    vi.spyOn(timetableApi, 'createSubscriptionToken').mockResolvedValue({
      data: { id: 'tok-1', userId: 'user-1', token: 'mock-token-abc' },
    });
    const user = userEvent.setup();

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Clipboard blocked'));

    renderScheduleView();

    await user.click(screen.getByRole('button', { name: /підписка на календар/i }));
    const copyButton = await screen.findByRole('button', { name: /копіювати/i });

    await waitFor(() => expect(copyButton).toBeEnabled());
    await user.click(copyButton);

    expect(await screen.findByText('Не вдалося скопіювати посилання')).toBeInTheDocument();
  });

  it('supports keyboard arrow navigation in ScheduleToolbar inside ScheduleView', async () => {
    const user = userEvent.setup();

    renderScheduleView([]);

    const monthRadio = screen.getByRole('radio', { name: 'Місяць' });
    const weekRadio = screen.getByRole('radio', { name: 'Тиждень' });
    const dayRadio = screen.getByRole('radio', { name: 'День' });

    monthRadio.focus();
    await user.keyboard('{ArrowRight}');
    expect(weekRadio).toBeChecked();

    await user.keyboard('{ArrowRight}');
    expect(dayRadio).toBeChecked();

    await user.keyboard('{Home}');
    expect(monthRadio).toBeChecked();
  });

  it('formats dialog summary dates in Europe/Kyiv regardless of browser timezone', () => {
    process.env.TZ = 'America/Los_Angeles';
    localStorage.setItem('universe-lang', 'en');
    const thursdayMorningKyiv: ScheduleEvent = {
      id: 'evt-tz',
      title: 'Distributed Systems',
      start: new Date('2026-11-12T06:30:00.000Z'),
      end: new Date('2026-11-12T07:50:00.000Z'),
      type: 'lecture',
      location: 'Online',
      teachingAssignmentId: 'assign-1',
    };

    const { unmount } = render(
      withLanguage(
        <ScheduleMeetingDialog
          event={thursdayMorningKyiv}
          url=""
          error={null}
          isSaving={false}
          locale="en-US"
          onUrlChange={vi.fn()}
          onSave={vi.fn()}
          onClose={vi.fn()}
        />,
      ),
    );

    expect(screen.getByText(/Thursday, November 12/)).toBeInTheDocument();
    expect(screen.queryByText(/Wednesday, November 11/)).not.toBeInTheDocument();
    unmount();

    render(
      withLanguage(
        <ScheduleRescheduleDialog
          event={thursdayMorningKyiv}
          values={{ newDate: '2026-11-12', newPair: '1', reason: '', scope: 'ONCE' }}
          preview={null}
          isPreviewCurrent={false}
          isSaving={false}
          error={null}
          locale="en-US"
          onChange={vi.fn()}
          onSubmit={vi.fn()}
          onClose={vi.fn()}
        />,
      ),
    );

    expect(screen.getByText(/Thursday, November 12/)).toBeInTheDocument();
    expect(screen.queryByText(/Wednesday, November 11/)).not.toBeInTheDocument();
  });

  it('prevents duplicate reschedule and meeting-url requests on rapid double-submit', async () => {
    let resolvePreview!: (value: { data: { changes: never[] } }) => void;
    const previewSpy = vi.spyOn(timetableApi, 'previewReschedule').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePreview = resolve;
        }),
    );
    let resolveUrl!: (value: {
      data: {
        id: string;
        curriculumPlanId: string;
        disciplineTitle: string;
        teachingType: 'LECTURE';
        academicHours: number;
      };
    }) => void;
    const updateUrlSpy = vi.spyOn(timetableApi, 'updateMeetingUrl').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUrl = resolve;
        }),
    );
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      withToast(withLanguage(children as React.ReactElement));
    const queryWrapper = createQueryClientWrapper();
    const sharedWrapper = ({ children }: { children: React.ReactNode }) =>
      queryWrapper({ children: wrapper({ children }) });
    const event: ScheduleEvent = {
      id: 'event-double',
      teachingAssignmentId: 'assign-1',
      title: 'Algorithms',
      start: new Date('2026-11-12T06:30:00.000Z'),
      end: new Date('2026-11-12T07:50:00.000Z'),
      type: 'lecture',
      location: 'Online',
    };

    const rescheduleHook = renderHook(
      () =>
        useEventReschedule({
          isAdmin: false,
          onNavigateDate: vi.fn(),
        }),
      { wrapper: sharedWrapper },
    );

    act(() => {
      rescheduleHook.result.current.startReschedule(event);
      rescheduleHook.result.current.updateFields({ reason: 'Conference' });
    });

    await act(async () => {
      void rescheduleHook.result.current.submitReschedule();
      void rescheduleHook.result.current.submitReschedule();
    });

    expect(previewSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePreview({ data: { changes: [] } });
    });

    const urlHook = renderHook(() => useMeetingUrlEditor(), { wrapper: sharedWrapper });

    act(() => {
      urlHook.result.current.openEditor(event);
      urlHook.result.current.setMeetingUrlInput('https://meet.google.com/test-room');
    });

    await act(async () => {
      void urlHook.result.current.saveMeetingUrl();
      void urlHook.result.current.saveMeetingUrl();
    });

    expect(updateUrlSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveUrl({
        data: {
          id: 'assign-1',
          curriculumPlanId: 'plan-1',
          disciplineTitle: 'Algorithms',
          teachingType: 'LECTURE',
          academicHours: 32,
        },
      });
    });
  });
});
