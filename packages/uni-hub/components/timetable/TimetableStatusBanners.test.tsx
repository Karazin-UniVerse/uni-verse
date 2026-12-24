import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { TimetableStatusBanners } from './TimetableStatusBanners';

describe('TimetableStatusBanners', () => {
  beforeEach(() => {
    localStorage.setItem('universe-lang', 'en');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('renders distinct messages and retry handlers for references and workload load errors', async () => {
    const onRetryReferences = vi.fn();
    const onRetryWorkload = vi.fn();
    const onRetrySlotPreferences = vi.fn();
    const user = userEvent.setup();

    render(
      withLanguage(
        <TimetableStatusBanners
          isReferencesError
          isWorkloadLoadError
          isSlotPreferencesError
          error="Action failed"
          onRetryReferences={onRetryReferences}
          onRetryWorkload={onRetryWorkload}
          onRetrySlotPreferences={onRetrySlotPreferences}
        />,
      ),
    );

    const alerts = screen.getAllByRole('alert');

    expect(alerts).toHaveLength(4);
    expect(alerts[0]).toHaveTextContent(/references/i);
    expect(alerts[1]).toHaveTextContent(/plan workload/i);
    expect(alerts[2]).toHaveTextContent(/slot preferences/i);
    expect(alerts[3]).toHaveTextContent('Action failed');

    await user.click(within(alerts[0]).getByRole('button', { name: 'Retry' }));
    await user.click(within(alerts[1]).getByRole('button', { name: 'Retry' }));

    await user.click(within(alerts[2]).getByRole('button', { name: 'Retry' }));

    expect(onRetryReferences).toHaveBeenCalledTimes(1);
    expect(onRetrySlotPreferences).toHaveBeenCalledTimes(1);
    expect(onRetryWorkload).toHaveBeenCalledTimes(1);
  });
});
