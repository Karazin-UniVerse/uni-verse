import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  withLanguage,
  withQueryClient,
  withToast,
  createTestQueryClient,
} from '@uni-hub/utils/test-utils';
import { timetableApi } from '@uni-hub/services/api.timetable';
import type { TeachingAssignmentResponse } from '@core/types/timetable';
import { TimetableManagement } from './TimetableManagement';

const createWorkloadFixture = (): TeachingAssignmentResponse[] => [
  {
    id: 'row-1',
    curriculumPlanId: 'plan-cs-2026',
    disciplineTitle: 'Паралельні та розподілені обчислення',
    teachingType: 'LECTURE',
    academicHours: 32,
    teacherId: 'teacher-1',
    groupId: 'group-1',
    isSaturdayOnly: false,
    hasLateSlotAuthorization: false,
  },
  {
    id: 'row-2',
    curriculumPlanId: 'plan-cs-2026',
    disciplineTitle: 'Алгоритми та структури даних',
    teachingType: 'PRACTICAL',
    academicHours: 32,
    teacherId: 'teacher-2',
    groupId: 'group-1',
    isSaturdayOnly: false,
    hasLateSlotAuthorization: false,
  },
  {
    id: 'row-3',
    curriculumPlanId: 'plan-cs-2026',
    disciplineTitle: 'Організація баз даних',
    teachingType: 'LABORATORY',
    academicHours: 32,
    teacherId: 'teacher-3',
    groupId: 'group-1',
    subgroupId: 'subgroup-1',
    isSaturdayOnly: false,
    hasLateSlotAuthorization: true,
  },
];

describe('TimetableManagement component', () => {
  beforeEach(() => {
    vi.spyOn(timetableApi, 'getSemesterCalendar').mockResolvedValue({
      data: {
        id: 'calendar-1',
        academicYear: '2026/2027',
        semester: 1,
        startDate: '2026-09-07',
        teachingWeeks: 16,
      },
    });
    vi.clearAllMocks();
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [
        {
          id: 'group-1',
          code: 'КС11',
          subgroups: [{ id: 'subgroup-1', name: 'Підгрупа 1', academicGroupId: 'group-1' }],
        },
        { id: 'group-2', code: 'КС12', subgroups: [] },
      ],
    });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listSemesterSlotPreferences').mockResolvedValue({ data: [] });
    vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({
      data: [
        {
          id: 'plan-cs-2026',
          faculty: 'ННІ КН та ШІ',
          title: 'Комп’ютерні науки',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: null,
          isDraft: false,
        },
      ],
    });
    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({
      data: [
        { id: 'teacher-1', name: 'Подоляка О.М.' },
        { id: 'teacher-10', name: 'Буткевич М.В.' },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const confirmPublish = (): Promise<void> =>
    userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Опублікувати' }),
    );

  const renderComponent = (props = {}, teachingWeeks = 16) => {
    const client = createTestQueryClient();

    client.setQueryData(['timetable', 'semesterCalendar', '2026/2027', 1], {
      id: 'calendar-1',
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-07',
      teachingWeeks,
    });

    render(withQueryClient(withToast(withLanguage(<TimetableManagement {...props} />)), client));

    return client;
  };

  const renderWithWorkload = async (assignments = createWorkloadFixture()): Promise<void> => {
    vi.mocked(timetableApi.listTeachingAssignments).mockResolvedValue({ data: assignments });
    renderComponent({ initialPlanId: 'plan-cs-2026' });
    await screen.findByDisplayValue(assignments[0].disciplineTitle);
  };

  it.each(['save', 'generate'])(
    'persists removal before %s and retries failures',
    async (action) => {
      const remove = vi
        .spyOn(timetableApi, 'deleteTeachingAssignment')
        .mockRejectedValueOnce(new Error('Archive failed'))
        .mockResolvedValue({ data: { count: 1 } });
      const generate = vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
        data: {
          generationId: 'generation-1',
          versionId: 'version-1',
          versionIds: ['version-1'],
          candidateSummaries: [],
          candidates: [],
          diagnostics: { statesExplored: 0, timeMs: 0 },
        },
      });
      const user = userEvent.setup();

      await renderWithWorkload([
        {
          id: 'assignment-1',
          curriculumPlanId: 'plan-cs-2026',
          disciplineTitle: 'Чисельні методи',
          teachingType: 'PRACTICAL',
          academicHours: 32,
          groupId: 'group-2',
          isSaturdayOnly: false,
          hasLateSlotAuthorization: false,
        },
      ]);
      await user.click(screen.getByRole('button', { name: /видалити/i }));
      expect(remove).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Навчальний план')).toBeDisabled();

      const buttonName = action === 'save' ? /зберегти навантаження/i : /згенерувати розклад/i;

      await user.click(screen.getByRole('button', { name: buttonName }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Archive failed');
      expect(generate).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Навчальний план')).toBeDisabled();
      vi.mocked(timetableApi.listTeachingAssignments).mockResolvedValue({ data: [] });
      await user.click(screen.getByRole('button', { name: buttonName }));
      expect(remove).toHaveBeenCalledTimes(2);
      expect(remove).toHaveBeenLastCalledWith('assignment-1');
      expect(screen.getByLabelText('Навчальний план')).not.toBeDisabled();
      expect(generate).toHaveBeenCalledTimes(action === 'generate' ? 1 : 0);
    },
  );

  it('does not send a deletion for a row that was never saved', async () => {
    const remove = vi.spyOn(timetableApi, 'deleteTeachingAssignment');
    const user = userEvent.setup();

    renderComponent({ initialPlanId: 'plan-cs-2026' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Додати дисципліну' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Додати дисципліну' }));
    await user.click(screen.getByRole('button', { name: /видалити/i }));

    expect(screen.queryByRole('button', { name: /видалити/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /зберегти навантаження/i })).toBeDisabled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('does not carry saved rows into another empty plan', async () => {
    vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({
      data: [
        {
          id: 'plan-cs-2026',
          faculty: 'CS',
          title: 'First',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: null,
          isDraft: true,
        },
        {
          id: 'plan-other',
          faculty: 'CS',
          title: 'Second',
          academicYear: '2026/2027',
          semester: 2,
          studySemester: null,
          isDraft: true,
        },
      ],
    });
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockImplementation(async (id) => ({
      data:
        id === 'plan-other'
          ? []
          : [
              {
                id: 'assignment-1',
                curriculumPlanId: id,
                disciplineTitle: 'Old plan row',
                teachingType: 'LECTURE',
                academicHours: 32,
                isSaturdayOnly: false,
                hasLateSlotAuthorization: false,
              },
            ],
    }));
    const user = userEvent.setup();

    renderComponent();
    await screen.findByDisplayValue('Old plan row');
    await user.selectOptions(screen.getByLabelText('Навчальний план'), 'plan-other');
    expect(screen.queryByDisplayValue('Old plan row')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /видалити/i })).not.toBeInTheDocument();
  });
  it.each([false, true])(
    'adjusts the selected draft slot and preserves conflicts (failure: %s)',
    async (fails) => {
      const event = {
        id: 'event-1',
        teachingAssignmentId: 'assignment-1',
        disciplineTitle: 'Algorithms',
        teachingType: 'LECTURE' as const,
        groupIds: ['group-1'],
        date: '2026-11-09',
        pair: 1,
      };

      vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
        data: {
          generationId: 'generation-1',
          versionId: 'fallback',
          versionIds: ['fallback'],
          candidateSummaries: [],
          candidates: [{ versionId: 'selected-version', events: [event], penaltyScore: 0 }],
          diagnostics: { statesExplored: 1, timeMs: 1 },
        },
      });
      const adjust = vi.spyOn(timetableApi, 'adjustDraftSlot');

      if (fails) {
        adjust.mockRejectedValue(new Error('Teacher conflict (HTTP 409)'));
      } else {
        adjust.mockResolvedValue({
          data: {
            id: 'selected-version',
            status: 'DRAFT',
            penaltyScore: 0,
            events: [{ ...event, date: '2026-11-10', pair: 3 }],
          },
        });
      }

      const user = userEvent.setup();

      renderComponent();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /Згенерувати розклад/i })).toBeEnabled(),
      );
      await user.click(screen.getByRole('button', { name: /Згенерувати розклад/i }));
      await user.click(screen.getByRole('button', { name: /^Змінити слот/ }));

      const dialog = screen.getByRole('dialog');

      await user.selectOptions(within(dialog).getByLabelText('День тижня'), '2');
      await user.selectOptions(within(dialog).getByLabelText('Пара'), '3');
      await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

      expect(adjust).toHaveBeenCalledWith('selected-version', {
        teachingAssignmentId: 'assignment-1',
        fromWeekday: 1,
        fromPair: 1,
        toWeekday: 2,
        toPair: 3,
      });

      if (fails) {
        expect(await screen.findByRole('alert')).toHaveTextContent('Teacher conflict');
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      } else {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        const rows = screen.getAllByRole('row');
        const row = rows.find((candidate) => within(candidate).queryByText('3 пара'));

        expect(row).toHaveTextContent('Algorithms');
      }
    },
  );
  it('should retain moved and unmoved metadata when persisted IDs replace solver IDs', async () => {
    const events = [
      {
        id: 'solver-practice',
        teachingAssignmentId: 'assignment-1',
        disciplineTitle: 'Algorithms',
        teachingType: 'PRACTICAL' as const,
        teacherId: 'teacher-1',
        groupIds: ['group-1'],
        date: '2026-11-09',
        pair: 1,
      },
      {
        id: 'solver-lab',
        teachingAssignmentId: 'assignment-2',
        disciplineTitle: 'Physics',
        teachingType: 'LABORATORY' as const,
        teacherId: 'teacher-10',
        groupIds: ['group-2'],
        date: '2026-11-09',
        pair: 2,
      },
    ];

    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'fallback',
        versionIds: ['fallback'],
        candidateSummaries: [],
        candidates: [{ versionId: 'selected-version', events, penaltyScore: 0 }],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      },
    });
    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({
      data: [
        { id: 'teacher-1', name: 'Подоляка О.М.' },
        { id: 'teacher-10', name: 'Буткевич М.В.' },
      ],
    });
    const adjust = vi.spyOn(timetableApi, 'adjustDraftSlot').mockResolvedValue({
      data: {
        id: 'selected-version',
        status: 'DRAFT',
        penaltyScore: 0,
        events: [
          { ...events[0], id: 'persisted-practice', date: '2026-11-10', pair: 3 },
          { ...events[1], id: 'persisted-lab' },
        ],
      },
    });
    const user = userEvent.setup();

    renderComponent();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /Згенерувати розклад/i }));
    await user.click(screen.getAllByRole('button', { name: /^Змінити слот/ })[0]);

    const dialog = screen.getByRole('dialog');

    await user.selectOptions(within(dialog).getByLabelText('День тижня'), '2');
    await user.selectOptions(within(dialog).getByLabelText('Пара'), '3');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    const rows = screen.getAllByRole('row');
    const movedRow = rows.find((row) => within(row).queryByText('Algorithms'))!;
    const unmovedRow = rows.find((row) => within(row).queryByText('Physics'))!;

    expect(movedRow).toHaveTextContent('КС11');
    expect(movedRow).toHaveTextContent('Подоляка О.М.');
    expect(movedRow).toHaveTextContent('ПР');
    expect(unmovedRow).toHaveTextContent('КС12');
    expect(unmovedRow).toHaveTextContent('Буткевич М.В.');
    expect(unmovedRow).toHaveTextContent('ЛР');
    await user.click(within(movedRow).getByRole('button', { name: /^Змінити слот/ }));
    await user.selectOptions(within(screen.getByRole('dialog')).getByLabelText('Пара'), '4');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Зберегти' }));
    expect(adjust).toHaveBeenLastCalledWith('selected-version', {
      teachingAssignmentId: 'assignment-1',
      fromWeekday: 2,
      fromPair: 3,
      toWeekday: 2,
      toPair: 4,
    });
  });

  it('blocks an adjustment that overlaps another class for the same group', async () => {
    const event = {
      id: 'event-1',
      teachingAssignmentId: 'assignment-1',
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE' as const,
      groupIds: ['group-1'],
      date: '2026-11-09',
      pair: 1,
    };

    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'version-1',
        versionIds: ['version-1'],
        candidateSummaries: [],
        candidates: [
          {
            events: [
              event,
              {
                ...event,
                id: 'event-2',
                teachingAssignmentId: 'assignment-2',
                disciplineTitle: 'Databases',
                pair: 2,
              },
            ],
            penaltyScore: 0,
          },
        ],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      },
    });
    const adjust = vi.spyOn(timetableApi, 'adjustDraftSlot');
    const user = userEvent.setup();

    renderComponent();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /Згенерувати розклад/i }));
    await user.click(screen.getAllByRole('button', { name: /^Змінити слот/ })[0]);

    const dialog = screen.getByRole('dialog');

    await user.selectOptions(within(dialog).getByLabelText('Пара'), '2');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Слот конфліктує');
    expect(within(dialog).getByRole('button', { name: 'Зберегти' })).toBeDisabled();
    expect(adjust).not.toHaveBeenCalled();
  });

  it('offers existing plans and teachers as choices instead of free text ids', async () => {
    await renderWithWorkload();

    expect(
      screen.getByRole('heading', { level: 3, name: /керування розкладом/i }),
    ).toBeInTheDocument();

    const planSelect = await screen.findByLabelText('Навчальний план');

    expect(planSelect.tagName).toBe('SELECT');
    expect(
      await screen.findByRole('option', { name: /Комп’ютерні науки \(2026\/2027/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Буткевич М.В.' }).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/^Викладач: /)[0].tagName).toBe('SELECT');
  });

  it('disables generate and save until a plan is available', async () => {
    vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({ data: [] });

    renderComponent();

    expect(await screen.findByRole('option', { name: /планів не знайдено/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /зберегти навантаження/i })).toBeDisabled();
  });

  it('renders workload table headers and initial workload rows', async () => {
    await renderWithWorkload();

    expect(screen.getAllByLabelText(/^Назва дисципліни: /)).toHaveLength(3);

    const collapse = screen.getByRole('button', {
      name: 'Згорнути дисципліну Алгоритми та структури даних',
    });

    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(collapse);
    expect(
      screen.getByRole('button', { name: 'Розгорнути дисципліну Алгоритми та структури даних' }),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByText('Тип')).toHaveLength(1);
    expect(screen.getAllByText('Група / Потік')).toHaveLength(1);
    expect(screen.getAllByText('Підгрупа')).toHaveLength(1);
    expect(screen.getAllByText('Години')).toHaveLength(1);
    expect(screen.getAllByText('Викладач')).toHaveLength(1);
    expect(screen.getAllByText('Лише субота')).toHaveLength(1);
    expect(screen.getAllByText('Пізні пари')).toHaveLength(1);
    expect(screen.getByDisplayValue('Паралельні та розподілені обчислення')).toBeInTheDocument();
  });

  it('adds a workload row inside an existing discipline group', async () => {
    const user = userEvent.setup();

    await renderWithWorkload();

    await user.click(
      screen.getByRole('button', {
        name: 'Додати навантаження до дисципліни Алгоритми та структури даних',
      }),
    );

    expect(screen.getAllByPlaceholderText('Дисципліна')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /видалити/i })).toHaveLength(4);
  });

  it('expands a collapsed discipline when a row is added to it', async () => {
    const user = userEvent.setup();

    await renderWithWorkload();
    await user.click(
      screen.getByRole('button', { name: 'Згорнути дисципліну Алгоритми та структури даних' }),
    );
    expect(screen.getAllByRole('button', { name: /видалити/i })).toHaveLength(2);

    await user.click(
      screen.getByRole('button', {
        name: 'Додати навантаження до дисципліни Алгоритми та структури даних',
      }),
    );

    expect(screen.getAllByRole('button', { name: /видалити/i })).toHaveLength(4);
  });

  it('shows placeholders instead of zeros when the summary data cannot be loaded', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockRejectedValue(new Error('offline'));
    vi.spyOn(timetableApi, 'listSemesterSlotPreferences').mockRejectedValue(new Error('offline'));

    renderComponent({ initialPlanId: 'plan-cs-2026' });

    await screen.findByText(/Не вдалося завантажити навантаження/);
    expect(screen.getAllByText('Даних ще немає')).toHaveLength(3);
    expect(screen.queryByText('Усіх призначено')).not.toBeInTheDocument();
  });

  it('allows adding and removing workload rows', async () => {
    const user = userEvent.setup();

    await renderWithWorkload();

    await user.click(screen.getByRole('button', { name: 'Додати дисципліну' }));

    const inputs = screen.getAllByPlaceholderText('Дисципліна');

    expect(inputs.length).toBe(4);

    const deleteBtns = screen.getAllByRole('button', { name: /видалити/i });

    await user.click(deleteBtns[0]);

    const updatedInputs = screen.getAllByPlaceholderText('Дисципліна');

    expect(updatedInputs.length).toBe(3);
  });

  it('tells that Wednesday pair 3 stays free in study semesters 4 to 6', async () => {
    vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({
      data: [
        {
          id: 'plan-cs-2026',
          faculty: 'ННІ КН та ШІ',
          title: 'КН, 3 курс',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: 5,
          isDraft: true,
        },
      ],
    });

    renderComponent({ initialPlanId: 'plan-cs-2026' });

    expect(await screen.findByText(/3-тя пара середи вільна/)).toBeInTheDocument();
  });

  it('does not mention the reserved pair for other study semesters', async () => {
    renderComponent({ initialPlanId: 'plan-cs-2026' });

    await screen.findByLabelText('Навчальний план');
    expect(screen.queryByText(/3-тя пара середи вільна/)).not.toBeInTheDocument();
  });

  it('offers compact Saturdays for a short semester and sends the choice', async () => {
    vi.spyOn(timetableApi, 'getSemesterCalendar').mockResolvedValue({
      data: {
        id: 'calendar-1',
        academicYear: '2026/2027',
        semester: 1,
        startDate: '2026-09-07',
        teachingWeeks: 14,
      },
    });
    const generateSpy = vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-draft-102',
        versionIds: ['ver-draft-102'],
        candidateSummaries: [],
        candidates: [
          { events: [], penaltyScore: 0, automaticMakeupDates: ['2026-09-12', '2026-09-19'] },
        ],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      },
    });
    const user = userEvent.setup();

    renderComponent({}, 14);

    const generateBtn = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateBtn).toBeEnabled());
    await user.click(screen.getByRole('checkbox', { name: /компактні суботи/i }));
    await user.click(generateBtn);

    expect(generateSpy).toHaveBeenCalledWith(
      'plan-cs-2026',
      expect.objectContaining({ compactSaturdays: true }),
    );
    expect(await screen.findByText('19 вер. 2026 р.')).toBeInTheDocument();
    expect(screen.getByText(/Компактний режим/)).toBeInTheDocument();
  });

  it('triggers generateTimetableDraft, displays diagnostics and candidate options', async () => {
    const generateSpy = vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-draft-101',
        versionIds: ['ver-draft-101'],
        candidateSummaries: [],
        candidates: [
          { events: [], penaltyScore: 0 },
          { events: [], penaltyScore: 30 },
        ],
        diagnostics: {
          statesExplored: 88,
          timeMs: 15,
        },
      },
    });
    const user = userEvent.setup();

    renderComponent();

    const generateBtn = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateBtn).toBeEnabled());
    await user.click(generateBtn);

    expect(generateSpy).toHaveBeenCalledWith('plan-cs-2026', {
      maxCandidates: 5,
      timeoutMs: 5000,
      compactSaturdays: false,
    });
    expect(screen.queryByLabelText('Компактні суботи')).not.toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Чернетка розкладу' })).toBeInTheDocument();
    expect(screen.getByText('досліджено станів: 88')).toBeInTheDocument();
    expect(screen.getByText('15 мс')).toBeInTheDocument();
    expect(screen.getByText('Варіант #1')).toBeInTheDocument();
    expect(screen.getByText('Варіант #2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /опублікувати варіант #1/i })).toBeInTheDocument();
    expect(screen.getByText(/розклад без штрафів/i)).toBeInTheDocument();
  });

  it('displays preference violation details for relaxed candidates only', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-draft-pref',
        versionIds: ['ver-draft-pref'],
        candidateSummaries: [],
        candidates: [
          { events: [], penaltyScore: 0, preferenceViolations: [] },
          {
            events: [],
            penaltyScore: 0,
            preferenceViolations: [
              {
                teacherId: 'teacher-1',
                date: '2026-09-07',
                pair: 2,
                eventId: 'evt-viol-1',
              },
            ],
          },
        ],
        diagnostics: { statesExplored: 10, timeMs: 5 },
      },
    });
    const user = userEvent.setup();

    renderComponent();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /згенерувати розклад/i }));

    expect(await screen.findByText('Порушення побажань викладача (1)')).toBeInTheDocument();
    expect(screen.getByText(/7 вер\. 2026 р\., пара #2/)).toBeInTheDocument();
    expect(screen.getAllByText(/розклад без штрафів/i)).toHaveLength(1);
  });

  it('triggers publishTimetableVersion when approving candidate and shows success banner', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-draft-101',
        versionIds: ['ver-draft-101'],
        candidateSummaries: [],
        candidates: [{ events: [], penaltyScore: 0 }],
        diagnostics: { statesExplored: 10, timeMs: 5 },
      },
    });

    const publishSpy = vi.spyOn(timetableApi, 'publishTimetableVersion').mockResolvedValue({
      data: {
        id: 'ver-draft-101',
        curriculumPlanId: 'plan-cs-2026',
        status: 'PUBLISHED',
        versionNumber: 1,
        events: [],
      },
    });
    const user = userEvent.setup();

    renderComponent();

    const generateBtn = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateBtn).toBeEnabled());
    await user.click(generateBtn);

    const publishBtn = screen.getByRole('button', { name: /опублікувати варіант/i });

    await user.click(publishBtn);
    await confirmPublish();

    expect(publishSpy).toHaveBeenCalledWith('ver-draft-101');
    // Once in the banner that took over the button and its focus, once in the toast.
    expect(await screen.findAllByText(/розклад успішно опубліковано/i)).toHaveLength(2);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toHaveTextContent(/розклад успішно опубліковано/i);
  });

  it('blocks publishing a draft generated from an older workload', async () => {
    const generate = vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-1',
        versionIds: ['ver-1'],
        candidateSummaries: [],
        candidates: [{ versionId: 'ver-1', events: [], penaltyScore: 0 }],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      },
    });

    vi.spyOn(timetableApi, 'updateTeachingAssignment').mockResolvedValue({
      data: createWorkloadFixture()[0],
    });
    const user = userEvent.setup();

    await renderWithWorkload();

    const generateButton = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateButton).toBeEnabled());
    await user.click(generateButton);

    const publishButton = await screen.findByRole('button', { name: /опублікувати варіант/i });

    expect(publishButton).toBeEnabled();

    await user.click(screen.getAllByRole('checkbox', { name: /субот/i })[0]);
    expect(publishButton).toBeDisabled();
    expect(screen.getByText(/Навантаження змінилося після створення чернетки/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /зберегти навантаження/i }));
    await waitFor(() => expect(generateButton).toBeEnabled());
    expect(publishButton).toBeDisabled();

    generate.mockRejectedValueOnce(new Error('TIMEOUT'));
    await user.click(generateButton);
    await screen.findByRole('alert');
    expect(publishButton).toBeDisabled();

    await user.click(generateButton);
    await waitFor(() => expect(publishButton).toBeEnabled());
  });

  it('keeps the default plan when a refetch puts another plan first', async () => {
    const [plan] = (await timetableApi.listCurriculumPlans()).data;
    const client = renderComponent();
    const select = screen.getByLabelText('Навчальний план');

    await waitFor(() => expect(select).toHaveValue('plan-cs-2026'));
    vi.mocked(timetableApi.listCurriculumPlans).mockResolvedValue({
      data: [{ ...plan, id: 'plan-first', title: 'А' }, plan],
    });
    await act(() => client.invalidateQueries());

    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(2));
    expect(select).toHaveValue('plan-cs-2026');
  });

  it('publishes selected candidate versionId when another candidate is chosen', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-cand-1',
        versionIds: ['ver-cand-1'],
        candidateSummaries: [],
        candidates: [
          { versionId: 'ver-cand-1', candidateIndex: 0, events: [], penaltyScore: 0 },
          { versionId: 'ver-cand-2', candidateIndex: 1, events: [], penaltyScore: 10 },
        ],
        diagnostics: { statesExplored: 20, timeMs: 8 },
      },
    });

    const publishSpy = vi.spyOn(timetableApi, 'publishTimetableVersion').mockResolvedValue({
      data: {
        id: 'ver-cand-2',
        curriculumPlanId: 'plan-cs-2026',
        status: 'PUBLISHED',
        versionNumber: 2,
        events: [],
      },
    });
    const user = userEvent.setup();

    renderComponent();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /згенерувати розклад/i }));
    await user.click(await screen.findByText(/варіант #2/i));
    await user.click(screen.getByRole('button', { name: /опублікувати варіант/i }));
    await confirmPublish();

    expect(publishSpy).toHaveBeenCalledWith('ver-cand-2');
  });

  it('loads assignments from listTeachingAssignments and persists edited workload via updateTeachingAssignment', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockResolvedValue({
      data: [
        {
          id: 'assign-loaded-1',
          curriculumPlanId: 'plan-cs-2026',
          disciplineTitle: 'Комп’ютерні мережі',
          teachingType: 'LECTURE',
          academicHours: 32,
          teacherId: 'teacher-10',
          groupId: 'group-1',
          isSaturdayOnly: false,
          hasLateSlotAuthorization: false,
        },
      ],
    });
    const updateSpy = vi.spyOn(timetableApi, 'updateTeachingAssignment').mockResolvedValue({
      data: {
        id: 'assign-loaded-1',
        curriculumPlanId: 'plan-cs-2026',
        disciplineTitle: 'Кібербезпека',
        teachingType: 'LECTURE',
        academicHours: 32,
        teacherId: 'teacher-10',
        groupId: 'group-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
      },
    });
    const createSpy = vi.spyOn(timetableApi, 'createTeachingAssignment');
    const user = userEvent.setup();

    renderComponent();

    const loadedInput = await screen.findByDisplayValue('Комп’ютерні мережі');

    await user.clear(loadedInput);
    await user.type(loadedInput, 'Кібербезпека');

    await user.click(screen.getByRole('button', { name: /зберегти навантаження/i }));

    expect(updateSpy).toHaveBeenCalledWith(
      'assign-loaded-1',
      expect.objectContaining({
        curriculumPlanId: 'plan-cs-2026',
        disciplineTitle: 'Кібербезпека',
        teacherId: 'teacher-10',
      }),
    );
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('blocks saving and generating when the workload cannot be loaded', async () => {
    vi.spyOn(timetableApi, 'listTeachingAssignments').mockRejectedValue(new Error('offline'));

    renderComponent({ initialPlanId: 'plan-cs-2026' });

    expect(await screen.findByText(/Не вдалося завантажити навантаження/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /зберегти навантаження/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeDisabled();
  });

  it('explains an impossible timetable instead of a generic error', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockRejectedValue(
      new Error('Failed to generate timetable draft: NO_FEASIBLE_SOLUTION'),
    );
    const user = userEvent.setup();

    renderComponent();

    const generateBtn = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateBtn).toBeEnabled());
    await user.click(generateBtn);

    expect(await screen.findByText(/Розклад неможливий за цими даними/)).toBeInTheDocument();
  });

  it('offers the streams loaded from the API next to the groups', async () => {
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [{ id: 'group-ks11', code: 'КС11', subgroups: [] }],
    });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({
      data: [{ id: 'stream-uuid-1', name: 'Потік Web' }],
    });

    await renderWithWorkload();

    const firstSelect = screen.getAllByLabelText(/^Група \/ Потік: /)[0];

    expect(
      await within(firstSelect).findByRole('option', { name: 'Потік Web' }),
    ).toBeInTheDocument();
    expect(within(firstSelect).getByRole('option', { name: 'КС11' })).toBeInTheDocument();
    expect(within(firstSelect).queryByRole('option', { name: /вказати потік/i })).toBeNull();
  });

  it('displays error message and does not create fake candidates on draft generation failure', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockRejectedValue(
      new Error('Generation failed'),
    );
    const user = userEvent.setup();

    renderComponent();

    const generateBtn = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateBtn).toBeEnabled());
    await user.click(generateBtn);

    expect(screen.getByRole('alert')).toHaveTextContent(/не вдалося згенерувати розклад/i);
    expect(screen.queryByRole('heading', { name: 'Чернетка розкладу' })).not.toBeInTheDocument();
  });

  it('displays error message and does not mark published when publishing fails', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-draft-101',
        versionIds: ['ver-draft-101'],
        candidateSummaries: [],
        candidates: [{ events: [], penaltyScore: 0 }],
        diagnostics: { statesExplored: 10, timeMs: 5 },
      },
    });
    vi.spyOn(timetableApi, 'publishTimetableVersion').mockRejectedValue(
      new Error('Publishing failed'),
    );
    const user = userEvent.setup();

    renderComponent();

    const generateBtn = screen.getByRole('button', { name: /згенерувати розклад/i });

    await waitFor(() => expect(generateBtn).toBeEnabled());
    await user.click(generateBtn);

    const publishBtn = screen.getByRole('button', { name: /опублікувати варіант/i });

    await user.click(publishBtn);
    await confirmPublish();

    expect(screen.getByRole('alert')).toHaveTextContent(/не вдалося опублікувати розклад/i);
    expect(screen.queryByText(/розклад успішно опубліковано/i)).not.toBeInTheDocument();
  });

  it('keeps unavailable groups out of the editor and retries a failed request', async () => {
    vi.spyOn(timetableApi, 'listAcademicGroups')
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ data: [] });
    const user = userEvent.setup();

    await renderWithWorkload();

    expect(await screen.findByRole('alert')).toHaveTextContent('Не вдалося завантажити групи');
    expect(screen.queryByRole('option', { name: 'КС11' })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('alert')).getByRole('button'));
    expect(await screen.findByText('Академічних груп ще немає.')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'КС11' })).not.toBeInTheDocument();
  });

  it('fetches available academic groups on mount', async () => {
    const listGroupsSpy = vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [
        {
          id: 'group-cs-11',
          code: 'КС11',
          subgroups: [
            { id: 'sub-cs-11-1', name: 'Підгрупа 1', academicGroupId: 'group-cs-11' },
            { id: 'sub-cs-11-2', name: 'Підгрупа 2', academicGroupId: 'group-cs-11' },
          ],
        },
      ],
    });

    await renderWithWorkload();

    expect(listGroupsSpy).toHaveBeenCalled();
    expect(await screen.findAllByRole('option', { name: 'КС11' })).not.toHaveLength(0);
  });

  it('allows selecting group and subgroup and passes them to updateTeachingAssignment', async () => {
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({
      data: [
        {
          id: 'group-cs-11',
          code: 'КС11',
          subgroups: [
            { id: 'sub-cs-11-1', name: 'Підгрупа 1', academicGroupId: 'group-cs-11' },
            { id: 'sub-cs-11-2', name: 'Підгрупа 2', academicGroupId: 'group-cs-11' },
          ],
        },
        {
          id: 'group-cs-12',
          code: 'КС12',
          subgroups: [
            { id: 'sub-cs-12-1', name: 'Підгрупа 1', academicGroupId: 'group-cs-12' },
            { id: 'sub-cs-12-2', name: 'Підгрупа 2', academicGroupId: 'group-cs-12' },
            { id: 'opaque-lab', name: 'Лабораторна секція', academicGroupId: 'group-cs-12' },
          ],
        },
      ],
    });
    const updateSpy = vi.spyOn(timetableApi, 'updateTeachingAssignment').mockResolvedValue({
      data: {
        id: 'assign-1',
        curriculumPlanId: 'plan-cs-2026',
        disciplineTitle: 'Паралельні та розподілені обчислення',
        teachingType: 'LECTURE',
        academicHours: 32,
        teacherId: 'teacher-1',
        groupId: 'group-cs-12',
        subgroupId: 'opaque-lab',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
      },
    });
    const user = userEvent.setup();

    await renderWithWorkload();

    await waitFor(() =>
      expect(screen.getAllByRole('option', { name: 'КС12' })[0]).toHaveValue('group-cs-12'),
    );
    const groupSelects = screen.getAllByLabelText(/^Група \/ Потік: /);
    const subgroupSelects = screen.getAllByLabelText(/^Підгрупа: /);

    await user.selectOptions(groupSelects[0], 'group-cs-12');
    await user.selectOptions(
      subgroupSelects[0],
      within(subgroupSelects[0]).getByRole('option', { name: 'Лабораторна секція' }),
    );

    await user.click(screen.getByRole('button', { name: /зберегти навантаження/i }));

    expect(updateSpy).toHaveBeenCalledWith(
      'row-1',
      expect.objectContaining({
        groupId: 'group-cs-12',
        subgroupId: 'opaque-lab',
      }),
    );
  });

  it('allows selecting stream, disables subgroup select, and sends streamId', async () => {
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({
      data: [{ id: 'stream-uuid-1', name: 'Потік Web' }],
    });
    const updateSpy = vi.spyOn(timetableApi, 'updateTeachingAssignment').mockResolvedValue({
      data: {
        id: 'assign-stream-1',
        curriculumPlanId: 'plan-cs-2026',
        disciplineTitle: 'Паралельні та розподілені обчислення',
        teachingType: 'LECTURE',
        academicHours: 32,
        teacherId: 'teacher-1',
        streamId: 'stream-uuid-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
      },
    });
    const user = userEvent.setup();

    await renderWithWorkload();

    const groupSelects = screen.getAllByLabelText(/^Група \/ Потік: /);
    const subgroupSelects = screen.getAllByLabelText(/^Підгрупа: /);

    await within(groupSelects[0]).findByRole('option', { name: 'Потік Web' });
    await user.selectOptions(groupSelects[0], 'stream-uuid-1');

    expect(subgroupSelects[0]).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /зберегти навантаження/i }));

    expect(updateSpy).toHaveBeenCalledWith(
      'row-1',
      expect.objectContaining({
        streamId: 'stream-uuid-1',
        groupId: undefined,
        subgroupId: null,
      }),
    );
  });

  it('renders weekly schedule preview grid for the selected candidate', async () => {
    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({
      data: [
        { id: 'teacher-cloud', name: 'Коваль О.П.' },
        { id: 'teacher-sec', name: 'Шевченко І.В.' },
      ],
    });
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'ver-cand-1',
        versionIds: ['ver-cand-1'],
        candidateSummaries: [],
        candidates: [
          {
            versionId: 'ver-cand-1',
            candidateIndex: 0,
            penaltyScore: 0,
            events: [
              {
                id: 'ev-1',
                teachingAssignmentId: 'assign-1',
                disciplineTitle: 'Архітектура хмарних систем',
                teachingType: 'LECTURE',
                teacherId: 'teacher-cloud',
                groupIds: ['group-1'],
                streamId: 'stream-cs',
                date: '2026-09-07',
                pair: 1,
                isSaturdayOnly: true,
              },
            ],
          },
          {
            versionId: 'ver-cand-2',
            candidateIndex: 1,
            penaltyScore: 10,
            events: [
              {
                id: 'ev-2',
                teachingAssignmentId: 'assign-2',
                disciplineTitle: 'Безпека мереж',
                teachingType: 'LABORATORY',
                teacherId: 'teacher-sec',
                groupIds: ['group-2'],
                subgroupId: 'subgroup-3',
                date: '2026-09-08',
                pair: 2,
              },
            ],
          },
        ],
        diagnostics: {
          statesExplored: 42,
          timeMs: 27,
        },
      },
    });
    const user = userEvent.setup();

    renderComponent();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /згенерувати розклад/i }));

    expect(screen.getByText('27 мс')).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: /тижневий розклад обраного варіанта/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Пн')).toBeInTheDocument();
    expect(screen.getByText('08:30–09:50')).toBeInTheDocument();
    expect(screen.getByText('Архітектура хмарних систем')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: /тижневий розклад/i })).getByText('Коваль О.П.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Потік: stream-cs')).toBeInTheDocument();

    await user.click(screen.getByText(/варіант #2/i));

    expect(screen.getByText('Безпека мереж')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: /тижневий розклад/i })).getByText('Шевченко І.В.'),
    ).toBeInTheDocument();
  });
  it('creates a curriculum plan from the dialog and switches to it', async () => {
    const createdPlan = {
      id: 'plan-new',
      faculty: 'ННІ КН та ШІ',
      title: 'Новий план',
      academicYear: '2026/2027',
      semester: 2,
      studySemester: null,
      isDraft: true,
    };
    const listPlans = vi.spyOn(timetableApi, 'listCurriculumPlans');

    vi.spyOn(timetableApi, 'createCurriculumPlan').mockImplementation(async () => {
      listPlans.mockResolvedValue({ data: [createdPlan] });

      return { data: createdPlan };
    });
    const listAssignments = vi.spyOn(timetableApi, 'listTeachingAssignments');
    const user = userEvent.setup();

    renderComponent();
    await waitFor(() => expect(screen.getByRole('button', { name: /Додати план/i })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: /Додати план/i }));

    const dialog = screen.getByRole('dialog');

    await user.type(within(dialog).getByLabelText('Назва плану'), 'Новий план');
    await user.click(within(dialog).getByRole('button', { name: 'Створити план' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Навчальний план')).toHaveValue('plan-new');
    await waitFor(() => expect(listAssignments).toHaveBeenLastCalledWith('plan-new'));
  });

  it("tints the preview with the chosen teacher's slots and flags undesirable placements", async () => {
    vi.spyOn(timetableApi, 'listSemesterSlotPreferences').mockResolvedValue({
      data: [
        {
          teacherId: 'teacher-1',
          semesterCalendarId: 'calendar-1',
          weekday: 1,
          pair: 1,
          preference: 'UNDESIRABLE',
        },
        {
          teacherId: 'teacher-1',
          semesterCalendarId: 'calendar-1',
          weekday: 1,
          pair: 2,
          preference: 'PREFERRED',
        },
      ],
    });
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockResolvedValue({
      data: {
        generationId: 'generation-1',
        versionId: 'version-1',
        versionIds: ['version-1'],
        candidateSummaries: [],
        candidates: [
          {
            versionId: 'version-1',
            penaltyScore: 0,
            events: [
              {
                id: 'ev-1',
                teachingAssignmentId: 'assign-1',
                disciplineTitle: 'Чисельні методи',
                teachingType: 'LECTURE',
                teacherId: 'teacher-1',
                groupIds: ['group-1'],
                date: '2026-09-07',
                pair: 1,
              },
            ],
          },
        ],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      },
    });
    const user = userEvent.setup();

    renderComponent();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /згенерувати розклад/i }));

    expect(await screen.findByText('Небажаний слот')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Подоляка О.М.' }));

    const grid = screen.getByRole('region', { name: /тижневий розклад/i });
    const mondayCells = within(grid)
      .getAllByRole('row')
      .slice(1, 3)
      .map((row) => within(row).getAllByRole('cell')[0]);

    expect(mondayCells[0]).toHaveAttribute('data-preference', 'undesirable');
    expect(mondayCells[1]).toHaveAttribute('data-preference', 'preferred');
    expect(screen.getByText('Бажаний час')).toBeInTheDocument();
  });

  it('preserves typed spaces in discipline titles without merging separate groups', async () => {
    const user = userEvent.setup();

    await renderWithWorkload([
      {
        id: 'row-existing',
        curriculumPlanId: 'plan-cs-2026',
        disciplineTitle: 'Linear Algebra',
        teachingType: 'LECTURE',
        academicHours: 32,
        groupId: 'group-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
      },
    ]);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Додати дисципліну' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Додати дисципліну' }));

    const inputs = screen.getAllByPlaceholderText('Дисципліна');

    expect(inputs).toHaveLength(2);
    await user.type(inputs[1], 'Linear Algebra');

    expect(screen.getAllByPlaceholderText('Дисципліна')).toHaveLength(2);
    expect(inputs[1]).toHaveValue('Linear Algebra');
  });

  it('omits empty plan placeholder when plans exist', async () => {
    renderComponent();

    const planSelect = await screen.findByLabelText('Навчальний план');

    await waitFor(() => expect(within(planSelect).getAllByRole('option')).toHaveLength(1));
    expect(
      within(planSelect).queryByRole('option', { name: /оберіть план/i }),
    ).not.toBeInTheDocument();
  });

  it('explains a solver timeout instead of showing the raw server error', async () => {
    vi.spyOn(timetableApi, 'generateTimetableDraft').mockRejectedValue(
      new Error('Failed to generate timetable draft: TIMEOUT (HTTP 400)'),
    );
    const user = userEvent.setup();

    await renderWithWorkload([
      {
        id: 'assignment-1',
        curriculumPlanId: 'plan-cs-2026',
        disciplineTitle: 'Фізичне виховання',
        teachingType: 'PRACTICAL',
        academicHours: 30,
        groupId: 'group-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
      },
    ]);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /згенерувати розклад/i })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: /згенерувати розклад/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Генератор не встиг скласти розклад',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('TIMEOUT');
  });
});
