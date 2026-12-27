import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { ScheduleToolbar } from './ScheduleToolbar';
import type { ScheduleToolbarProps } from './ScheduleView.types';
import { STORAGE_KEYS } from '@core/constants/storage';

describe('ScheduleToolbar', () => {
  const defaultProps: ScheduleToolbarProps = {
    viewMode: 'week',
    onViewModeChange: vi.fn(),
    onExportICS: vi.fn(),
  };

  const renderToolbar = (props: Partial<ScheduleToolbarProps> = {}) => {
    return render(withLanguage(<ScheduleToolbar {...defaultProps} {...props} />));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
    window.dispatchEvent(new Event('language-change'));
  });

  afterEach(() => {
    localStorage.removeItem(STORAGE_KEYS.LANG);
    localStorage.clear();
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('language-change'));
  });

  it('should render view switch radiogroup with month, week, day options', () => {
    renderToolbar();

    const radiogroup = screen.getByRole('radiogroup', { name: 'Режим розкладу' });
    const radios = screen.getAllByRole('radio');
    const exportButton = screen.getByRole('button', { name: /експорт у ical/i });

    expect(radiogroup).toBeInTheDocument();
    expect(radios.map((radio) => radio.textContent)).toEqual(['Місяць', 'Тиждень', 'День']);
    expect(exportButton).toBeInTheDocument();
  });

  it('should indicate currently active view mode via checked radio button', () => {
    const { rerender } = renderToolbar({ viewMode: 'week' });
    const monthRadio = screen.getByRole('radio', { name: 'Місяць' });
    const weekRadio = screen.getByRole('radio', { name: 'Тиждень' });
    const dayRadio = screen.getByRole('radio', { name: 'День' });

    expect(weekRadio).toBeChecked();
    expect(monthRadio).not.toBeChecked();
    expect(dayRadio).not.toBeChecked();

    rerender(withLanguage(<ScheduleToolbar {...defaultProps} viewMode="month" />));

    expect(screen.getByRole('radio', { name: 'Місяць' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Тиждень' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'День' })).not.toBeChecked();

    rerender(withLanguage(<ScheduleToolbar {...defaultProps} viewMode="day" />));

    expect(screen.getByRole('radio', { name: 'День' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Місяць' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Тиждень' })).not.toBeChecked();
  });

  it('should call onViewModeChange when another view mode radio is selected', async () => {
    const handleViewModeChange = vi.fn();
    const user = userEvent.setup();

    renderToolbar({ viewMode: 'week', onViewModeChange: handleViewModeChange });

    const monthRadio = screen.getByRole('radio', { name: 'Місяць' });
    const dayRadio = screen.getByRole('radio', { name: 'День' });

    await user.click(monthRadio);

    expect(handleViewModeChange).toHaveBeenCalledTimes(1);
    expect(handleViewModeChange).toHaveBeenCalledWith('month');

    await user.click(dayRadio);

    expect(handleViewModeChange).toHaveBeenCalledTimes(2);
    expect(handleViewModeChange).toHaveBeenLastCalledWith('day');
  });

  it('should call onExportICS when export button is clicked', async () => {
    const handleExportICS = vi.fn();
    const user = userEvent.setup();

    renderToolbar({ onExportICS: handleExportICS });

    const exportButton = screen.getByRole('button', { name: /експорт у ical/i });

    await user.click(exportButton);

    expect(handleExportICS).toHaveBeenCalledTimes(1);
  });

  it('should render subscribe calendar button and handle clicks when onSubscribeCalendar is provided', async () => {
    const handleSubscribe = vi.fn();
    const user = userEvent.setup();

    renderToolbar({ onSubscribeCalendar: handleSubscribe });

    const subscribeButton = screen.getByRole('button', { name: /підписка на календар/i });

    expect(subscribeButton).toBeInTheDocument();

    await user.click(subscribeButton);

    expect(handleSubscribe).toHaveBeenCalledTimes(1);
  });

  it('supports WAI-ARIA radiogroup arrow, Home, and End keyboard navigation', async () => {
    const handleViewModeChange = vi.fn();
    const user = userEvent.setup();

    renderToolbar({ viewMode: 'week', onViewModeChange: handleViewModeChange });

    const monthRadio = screen.getByRole('radio', { name: 'Місяць' });
    const weekRadio = screen.getByRole('radio', { name: 'Тиждень' });
    const dayRadio = screen.getByRole('radio', { name: 'День' });

    expect(weekRadio).toHaveAttribute('tabindex', '0');
    expect(monthRadio).toHaveAttribute('tabindex', '-1');
    expect(dayRadio).toHaveAttribute('tabindex', '-1');

    weekRadio.focus();
    await user.keyboard('{ArrowRight}');
    expect(handleViewModeChange).toHaveBeenLastCalledWith('day');

    await user.keyboard('{Home}');
    expect(handleViewModeChange).toHaveBeenLastCalledWith('month');

    await user.keyboard('{End}');
    expect(handleViewModeChange).toHaveBeenLastCalledWith('day');
  });
});
