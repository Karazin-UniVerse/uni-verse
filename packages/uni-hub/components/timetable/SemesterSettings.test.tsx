import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MAX_TEACHING_WEEKS } from '@core/constants/timetable';
import { createTestQueryClient, withLanguage, withQueryClient } from '@uni-hub/utils/test-utils';
import { SemesterSettings } from './SemesterSettings';

const api = vi.hoisted(() => ({
  getSemesterCalendar: vi.fn(),
  configureSemesterCalendar: vi.fn(),
}));

vi.mock('@uni-hub/services/api.timetable', () => ({ timetableApi: api }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
});

beforeEach(() => {
  localStorage.setItem('universe-lang', 'en');
  api.getSemesterCalendar.mockResolvedValue({
    data: {
      id: 'calendar',
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-07',
      teachingWeeks: 14,
      excludedDates: ['2026-10-14'],
      makeupSaturdays: [],
    },
  });
  api.configureSemesterCalendar.mockResolvedValue({ data: {} });
});

it('loads a non-default duration and preserves calendar exceptions when saving', async () => {
  const user = userEvent.setup();

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  const input = await screen.findByLabelText('Teaching weeks');

  await waitFor(() => expect(input).toHaveValue(14));
  expect(
    screen.getByText(
      'All teaching hours must fit within the semester, accounting for available Saturdays and timetable constraints.',
    ),
  ).toBeInTheDocument();
  await user.clear(input);
  expect(
    screen.queryByText(/All teaching hours must fit within the semester/),
  ).not.toBeInTheDocument();
  await user.type(input, '16');
  expect(
    screen.queryByText(/All teaching hours must fit within the semester/),
  ).not.toBeInTheDocument();
  await user.clear(input);
  await user.type(input, '18');
  expect(
    screen.queryByText(/All teaching hours must fit within the semester/),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save semester settings' }));

  await waitFor(() =>
    expect(api.configureSemesterCalendar).toHaveBeenCalledWith({
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-07',
      teachingWeeks: 18,
      excludedDates: ['2026-10-14'],
      makeupSaturdays: [],
    }),
  );
});

it('creates a missing semester calendar from the start date and weeks', async () => {
  const user = userEvent.setup();
  const onReadyChange = vi.fn();

  api.getSemesterCalendar.mockRejectedValue(new Error('Semester calendar not found (HTTP 404)'));
  api.configureSemesterCalendar.mockResolvedValue({
    data: {
      id: 'calendar-2',
      academicYear: '2026/2027',
      semester: 2,
      startDate: '2027-02-01',
      teachingWeeks: 16,
      excludedDates: [],
      makeupSaturdays: [],
    },
  });

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={2} onReadyChange={onReadyChange} />,
      ),
    ),
  );

  expect(await screen.findByText('The semester calendar is not set up yet')).toBeInTheDocument();
  expect(screen.getByLabelText('Teaching weeks')).toHaveValue(16);

  await user.type(screen.getByLabelText('Semester start'), '2027-02-01');
  await user.click(screen.getByRole('button', { name: 'Save semester settings' }));

  await waitFor(() =>
    expect(api.configureSemesterCalendar).toHaveBeenCalledWith({
      academicYear: '2026/2027',
      semester: 2,
      startDate: '2027-02-01',
      teachingWeeks: 16,
      excludedDates: [],
      makeupSaturdays: [],
    }),
  );
});

it('explains that published classes block a change of semester dates', async () => {
  const user = userEvent.setup();

  api.configureSemesterCalendar.mockRejectedValue(
    new Error('Calendar change would exclude published classes (HTTP 409)'),
  );

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  const input = await screen.findByLabelText('Teaching weeks');

  await waitFor(() => expect(input).toHaveValue(14));
  await user.clear(input);
  await user.type(input, '12');
  await user.click(screen.getByRole('button', { name: 'Save semester settings' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This semester already has a published timetable with classes outside the new dates.',
  );
});

it('asks to save again when another save won the race', async () => {
  const user = userEvent.setup();

  api.configureSemesterCalendar.mockRejectedValue(
    new Error('Calendar changed concurrently; retry saving (HTTP 409)'),
  );

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  const input = screen.getByLabelText('Teaching weeks');

  await waitFor(() => expect(input).toHaveValue(14));
  await user.clear(input);
  await user.type(input, '15');
  await user.click(screen.getByRole('button', { name: 'Save semester settings' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Save again');
});

it('shows a loading status without Save until the calendar arrives', async () => {
  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  expect(screen.getByText('Loading semester settings…')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save semester settings' })).not.toBeInTheDocument();
  expect(await screen.findByText(/^Saved/)).toBeInTheDocument();
});

it('keeps Save in place while a missing calendar is requested again', async () => {
  const queryClient = createTestQueryClient();

  api.getSemesterCalendar.mockRejectedValueOnce(
    new Error('Semester calendar not found (HTTP 404)'),
  );
  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={2} onReadyChange={vi.fn()} />,
      ),
      queryClient,
    ),
  );

  const saveButton = await screen.findByRole('button', { name: 'Save semester settings' });

  api.getSemesterCalendar.mockReturnValueOnce(new Promise(() => {}));
  act(() => void queryClient.invalidateQueries());

  await waitFor(() => expect(api.getSemesterCalendar).toHaveBeenCalledTimes(2));
  expect(saveButton).toBeInTheDocument();
  expect(saveButton).toBeDisabled();
});

it('stays ready when a background refetch fails after a successful load', async () => {
  const onReadyChange = vi.fn();
  const queryClient = createTestQueryClient();

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={onReadyChange} />,
      ),
      queryClient,
    ),
  );
  await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(true));

  api.getSemesterCalendar.mockRejectedValueOnce(new Error('Server error (HTTP 500)'));
  await act(() => queryClient.invalidateQueries());

  expect(api.getSemesterCalendar).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Teaching weeks')).toBeEnabled();
  expect(onReadyChange).toHaveBeenLastCalledWith(true);
});

it('counts the last class day from a midweek start', async () => {
  api.getSemesterCalendar.mockResolvedValue({
    data: {
      id: 'calendar',
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-01',
      teachingWeeks: 16,
      excludedDates: [],
      makeupSaturdays: [],
    },
  });

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  expect(await screen.findByText(/December 21/)).toBeInTheDocument();
});

it('reports not ready once it unmounts so the parent does not keep a stale ready flag', async () => {
  const onReadyChange = vi.fn();
  const view = render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={onReadyChange} />,
      ),
    ),
  );

  await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(true));
  view.unmount();

  expect(onReadyChange).toHaveBeenLastCalledWith(false);
});

it('blocks the form and offers a retry when the calendar fails to load for a reason other than 404', async () => {
  const user = userEvent.setup();

  api.getSemesterCalendar.mockRejectedValueOnce(new Error('Server error (HTTP 500)'));

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load semester settings');
  expect(screen.getByLabelText('Teaching weeks')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save semester settings' })).not.toBeInTheDocument();
  expect(screen.queryByText('The semester calendar is not set up yet')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(screen.getByLabelText('Teaching weeks')).toHaveValue(14));
  expect(api.configureSemesterCalendar).not.toHaveBeenCalled();
});

it('clears save error when editing start date or weeks and enforces MAX_TEACHING_WEEKS', async () => {
  const user = userEvent.setup();

  api.configureSemesterCalendar.mockRejectedValueOnce(new Error('Server error (HTTP 500)'));

  render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
    ),
  );

  const weeksInput = await screen.findByLabelText('Teaching weeks');

  expect(weeksInput).toHaveAttribute('max', String(MAX_TEACHING_WEEKS));

  await waitFor(() => expect(weeksInput).toHaveValue(14));
  await user.clear(weeksInput);
  await user.type(weeksInput, '15');
  await user.click(screen.getByRole('button', { name: 'Save semester settings' }));

  expect(await screen.findByRole('alert')).toBeInTheDocument();

  await user.clear(weeksInput);
  await user.type(weeksInput, String(MAX_TEACHING_WEEKS + 1));

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save semester settings' })).toBeDisabled();

  await user.clear(weeksInput);
  await user.type(weeksInput, '16');

  expect(screen.getByRole('button', { name: 'Save semester settings' })).toBeEnabled();
});

it('scopes unsaved drafts and in-flight saves to the originating semester', async () => {
  const user = userEvent.setup();
  const queryClient = createTestQueryClient();
  let resolveSave!: (value: {
    data: {
      id: string;
      academicYear: string;
      semester: number;
      startDate: string;
      teachingWeeks: number;
      excludedDates: string[];
      makeupSaturdays: never[];
    };
  }) => void;

  api.getSemesterCalendar.mockImplementation(async (_year: string, sem: number) => ({
    data: {
      id: `calendar-${sem}`,
      academicYear: '2026/2027',
      semester: sem,
      startDate: sem === 1 ? '2026-09-07' : '2027-02-01',
      teachingWeeks: sem === 1 ? 14 : 16,
      excludedDates: [],
      makeupSaturdays: [],
    },
  }));
  api.configureSemesterCalendar.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
  );

  const { rerender } = render(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={1} onReadyChange={vi.fn()} />,
      ),
      queryClient,
    ),
  );

  const weeksInput = await screen.findByLabelText('Teaching weeks');

  await waitFor(() => expect(weeksInput).toHaveValue(14));
  await user.clear(weeksInput);
  await user.type(weeksInput, '15');
  await user.click(screen.getByRole('button', { name: 'Save semester settings' }));

  rerender(
    withQueryClient(
      withLanguage(
        <SemesterSettings academicYear="2026/2027" semester={2} onReadyChange={vi.fn()} />,
      ),
      queryClient,
    ),
  );

  await waitFor(() => expect(screen.getByLabelText('Semester start')).toHaveValue('2027-02-01'));
  expect(screen.getByLabelText('Teaching weeks')).toHaveValue(16);

  resolveSave({
    data: {
      id: 'calendar-1',
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-07',
      teachingWeeks: 15,
      excludedDates: [],
      makeupSaturdays: [],
    },
  });

  await waitFor(() =>
    expect(
      queryClient.getQueryData(['timetable', 'semesterCalendar', '2026/2027', 1]),
    ).toMatchObject({ teachingWeeks: 15 }),
  );
  expect(queryClient.getQueryData(['timetable', 'semesterCalendar', '2026/2027', 2])).toMatchObject(
    {
      teachingWeeks: 16,
    },
  );
});
