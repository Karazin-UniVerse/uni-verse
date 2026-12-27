import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { noop } from '@core/utils/fn';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { PlanSelectorBar } from './PlanSelectorBar';

describe('PlanSelectorBar', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    { isLoaded: false, isLoadFailed: false, label: 'Loading curriculum plans…', canAdd: false },
    {
      isLoaded: false,
      isLoadFailed: true,
      label: 'Failed to load curriculum plans',
      canAdd: false,
    },
    { isLoaded: true, isLoadFailed: false, label: 'No curriculum plans found', canAdd: true },
  ])('shows "$label" for an empty list', ({ isLoaded, isLoadFailed, label, canAdd }) => {
    localStorage.setItem('universe-lang', 'en');
    render(
      withLanguage(
        <PlanSelectorBar
          planId=""
          plans={[]}
          isLoaded={isLoaded}
          isLoadFailed={isLoadFailed}
          disabled={false}
          onSelectPlan={noop}
          onOpenCreatePlan={noop}
        />,
      ),
    );

    expect(screen.getByRole('option', { name: label })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add plan' }).hasAttribute('disabled')).toBe(!canAdd);
  });
});
