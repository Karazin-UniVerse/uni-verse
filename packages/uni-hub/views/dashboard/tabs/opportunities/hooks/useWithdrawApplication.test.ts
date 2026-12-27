import { act, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppProvidersWrapper, createTestQueryClient } from '@uni-hub/utils/test-utils';
import { useWithdrawApplication } from './useWithdrawApplication';
import { STORAGE_KEYS } from '@core/constants/storage';

const { withdrawApplication } = vi.hoisted(() => ({ withdrawApplication: vi.fn() }));

vi.mock('@uni-hub/services/api.opportunities', () => ({
  opportunitiesApi: { withdrawApplication },
}));

describe('useWithdrawApplication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
  });

  it('should show a localized toast when the withdrawal limit is reached', async () => {
    withdrawApplication.mockRejectedValueOnce(
      new Error('opportunities.errors.withdrawalLimitReached (HTTP 400)'),
    );
    const queryClient = createTestQueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderHook(() => useWithdrawApplication(), {
      wrapper: createAppProvidersWrapper(queryClient),
    });

    act(() => result.current.setWithdrawApplicationId('app-1'));
    await act(async () => result.current.handleWithdraw());

    expect(
      screen.getByText('Після 3 повторних подань відгуку на цю можливість відкликання недоступне.'),
    ).toBeInTheDocument();
    expect(result.current.withdrawApplicationId).toBeNull();
    expect(invalidateQueries).toHaveBeenCalled();
  });
});
