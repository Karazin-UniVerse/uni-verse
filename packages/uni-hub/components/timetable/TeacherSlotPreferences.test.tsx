import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withLanguage, withQueryClient, withToast } from '@uni-hub/utils/test-utils';
import { TeacherSlotPreferences } from './TeacherSlotPreferences';

const api = vi.hoisted(() => ({
  listPreferenceSemesters: vi.fn(),
  getMySlotPreferences: vi.fn(),
  saveMySlotPreferences: vi.fn(),
}));

vi.mock('@uni-hub/services/api.timetable', () => ({
  timetableApi: api,
}));

const media = vi.hoisted(() => ({ isMobile: false }));

vi.mock('@uni-hub/hooks/useMediaQuery', () => ({ useMediaQuery: () => media.isMobile }));

function renderPreferences() {
  return render(withQueryClient(withToast(withLanguage(<TeacherSlotPreferences />))));
}

describe('TeacherSlotPreferences', () => {
  beforeEach(() => {
    localStorage.setItem('universe-lang', 'en');
    vi.clearAllMocks();
    media.isMobile = false;

    api.listPreferenceSemesters.mockResolvedValue({
      data: [{ id: 'semester-1', academicYear: '2026/2027', semester: 1 }],
    });
    api.getMySlotPreferences.mockResolvedValue({ data: [] });
    api.saveMySlotPreferences.mockResolvedValue({
      data: [{ weekday: 1, pair: 1, preference: 'PREFERRED' }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('waits for saved preferences to load before allowing replacement', async () => {
    api.getMySlotPreferences.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({
      data: [{ weekday: 1, pair: 1, preference: 'PREFERRED' }],
    });
    const user = userEvent.setup();

    renderPreferences();

    const alert = await screen.findByRole('alert');

    expect(screen.getByRole('button', { name: /Mon.*1.*Neutral/i })).toBeDisabled();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /Mon.*1.*Preferred/i })).toBeEnabled();
    expect(api.saveMySlotPreferences).not.toHaveBeenCalled();
  });

  it('cycles Neutral -> Preferred -> Undesirable -> Neutral and saves', async () => {
    const user = userEvent.setup();

    renderPreferences();

    await waitFor(() => {
      expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-1');
    });

    const cell = screen.getByRole('button', { name: /Mon.*1.*Neutral/i });

    await user.click(cell);
    expect(cell).toHaveAccessibleName(/Preferred/i);

    await user.click(cell);
    expect(cell).toHaveAccessibleName(/Undesirable/i);

    await user.click(cell);
    expect(cell).toHaveAccessibleName(/Neutral/i);
    expect(screen.getByRole('status')).toHaveTextContent('Mon, pair 1: Neutral');

    // One more click so there is a non-neutral slot to save.
    await user.click(cell);
    await user.click(screen.getByRole('button', { name: /Apply preferences/i }));

    expect(api.saveMySlotPreferences).toHaveBeenCalledWith('semester-1', {
      slots: [{ weekday: 1, pair: 1, preference: 'PREFERRED' }],
    });
    expect(await screen.findByText('Preferences saved successfully')).toBeInTheDocument();
  });

  it('locks semester switch while dirty, allows discarding edits, and keeps failed saves', async () => {
    api.listPreferenceSemesters.mockResolvedValue({
      data: [
        { id: 'semester-1', academicYear: '2026/2027', semester: 1 },
        { id: 'semester-2', academicYear: '2026/2027', semester: 2 },
      ],
    });
    api.saveMySlotPreferences.mockRejectedValueOnce(new Error('Network error'));

    const user = userEvent.setup();

    renderPreferences();

    await waitFor(() => {
      expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-1');
    });

    const cell = screen.getByRole('button', { name: /Mon.*1.*Neutral/i });
    const select = screen.getByRole('combobox');

    await user.click(cell);
    expect(select).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Apply preferences/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load or save preferences',
    );
    expect(cell).toHaveAccessibleName(/Preferred/i);

    await user.click(screen.getByRole('button', { name: /Discard changes/i }));
    expect(cell).toHaveAccessibleName(/Neutral/i);
    expect(select).toBeEnabled();

    await user.selectOptions(select, 'semester-2');
    expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-2');
  });

  it('lets a phone pick an explicit preference per pair, one day at a time, including ArrowUp/ArrowDown', async () => {
    media.isMobile = true;
    const user = userEvent.setup();

    renderPreferences();
    await waitFor(() => expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-1'));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Tue' }));

    const secondPair = screen.getByRole('radiogroup', { name: 'Tue, pair 2' });
    const neutralRadio = within(secondPair).getByRole('radio', { name: 'Neutral' });
    const undesirableRadio = within(secondPair).getByRole('radio', { name: 'Undesirable' });

    expect(neutralRadio).toBeChecked();

    neutralRadio.focus();
    await user.keyboard('{ArrowDown}');
    expect(undesirableRadio).toBeChecked();
    expect(undesirableRadio).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(neutralRadio).toBeChecked();
    expect(neutralRadio).toHaveFocus();

    await user.click(undesirableRadio);
    expect(screen.getByRole('tab', { name: 'Tue Undesirable' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Apply preferences/i }));

    expect(api.saveMySlotPreferences).toHaveBeenCalledWith('semester-1', {
      slots: [{ weekday: 2, pair: 2, preference: 'UNDESIRABLE' }],
    });
  });

  it('moves between day tabs with arrows, Home and End, keeping one tab in the tab order', async () => {
    media.isMobile = true;
    const user = userEvent.setup();

    renderPreferences();
    await waitFor(() => expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-1'));

    const monday = screen.getByRole('tab', { name: 'Mon' });
    const friday = screen.getByRole('tab', { name: 'Fri' });

    monday.focus();
    await user.keyboard('{ArrowLeft}');
    expect(friday).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(monday).toHaveFocus();
    await user.keyboard('{End}');
    expect(friday).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(monday).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getAllByRole('tab').filter((tab) => tab.getAttribute('tabindex') === '0'),
    ).toEqual([monday]);
  });

  it('keeps a failed phone save as a draft that can be discarded', async () => {
    media.isMobile = true;
    api.saveMySlotPreferences.mockRejectedValueOnce(new Error('Network error'));
    const user = userEvent.setup();

    renderPreferences();
    await waitFor(() => expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-1'));

    const firstPair = screen.getByRole('radiogroup', { name: 'Mon, pair 1' });

    await user.click(within(firstPair).getByRole('radio', { name: 'Preferred' }));
    await user.click(screen.getByRole('button', { name: /Apply preferences/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(within(firstPair).getByRole('radio', { name: 'Preferred' })).toBeChecked();
    expect(screen.getByRole('combobox')).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Discard changes/i }));
    expect(within(firstPair).getByRole('radio', { name: 'Neutral' })).toBeChecked();
  });

  it('sends one save while the first is in flight', async () => {
    api.saveMySlotPreferences.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();

    renderPreferences();
    await waitFor(() => expect(api.getMySlotPreferences).toHaveBeenCalledWith('semester-1'));
    await user.click(screen.getByRole('button', { name: /Mon.*1.*Neutral/i }));

    const save = screen.getByRole('button', { name: /Apply preferences/i });

    await user.click(save);
    await user.click(save);

    expect(save).toBeDisabled();
    expect(screen.getByRole('button', { name: /Mon.*1.*Preferred/i })).toBeDisabled();
    expect(api.saveMySlotPreferences).toHaveBeenCalledTimes(1);
  });

  it('shows only the error and a retry when semesters fail to load', async () => {
    api.listPreferenceSemesters.mockRejectedValue(new Error('Offline'));

    renderPreferences();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows an empty state when no semester calendars are configured', async () => {
    api.listPreferenceSemesters.mockResolvedValue({ data: [] });

    renderPreferences();

    expect(await screen.findByText('No semester calendars configured yet')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
