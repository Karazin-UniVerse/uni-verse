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
    expect(undesirableRadio.className).not.toMatch(/undesirable/);

    neutralRadio.focus();
    await user.keyboard('{ArrowDown}');
    expect(undesirableRadio).toBeChecked();
    expect(undesirableRadio).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(neutralRadio).toBeChecked();
    expect(neutralRadio).toHaveFocus();

    await user.click(undesirableRadio);
    await user.click(screen.getByRole('button', { name: /Apply preferences/i }));

    expect(api.saveMySlotPreferences).toHaveBeenCalledWith('semester-1', {
      slots: [{ weekday: 2, pair: 2, preference: 'UNDESIRABLE' }],
    });
  });

  it('renders desktop grid inside a semantic section landmark without wrapper tabIndex', async () => {
    renderPreferences();

    const region = await screen.findByRole('region', {
      name: 'Schedule Preferences (Teacher)',
    });

    expect(region.tagName).toBe('SECTION');
    expect(region).not.toHaveAttribute('tabindex');
  });

  it('shows an empty state when no semester calendars are configured', async () => {
    api.listPreferenceSemesters.mockResolvedValue({ data: [] });

    renderPreferences();

    expect(await screen.findByText('No semester calendars configured yet')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
