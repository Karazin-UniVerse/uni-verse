import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@una';
import { LanguageProvider } from '@uni-hub/i18n/LanguageContext';
import type { OpportunityApplication } from '@core/types/opportunities';
import { OPPORTUNITY_APP_STATUS } from '@core/constants/opportunities';
import { useApplicants } from './useApplicants';

const { updateApplicationStatusMock, getOpportunityApplicationsMock } = vi.hoisted(() => ({
  updateApplicationStatusMock: vi.fn(),
  getOpportunityApplicationsMock: vi.fn(),
}));

vi.mock('@uni-hub/services/api.opportunities', () => ({
  opportunitiesApi: {
    updateApplicationStatus: updateApplicationStatusMock,
    getOpportunityApplications: getOpportunityApplicationsMock,
  },
}));

const mockApplication: OpportunityApplication = {
  id: 'app-1',
  applicantName: 'Олена Коваль',
  contactInfo: '@olena_tg',
  motivation: 'Хочу долучитися до проєкту.',
  status: 'SUBMITTED',
  reapplyCount: 1,
  opportunityId: 'opp-1',
  applicantId: 'user-1',
  createdAt: '2026-10-10T10:00:00.000Z',
  updatedAt: '2026-10-10T10:00:00.000Z',
};

function createWrapper(): React.FC<{ children: React.ReactNode }> {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return function Wrapper({ children }: { children: React.ReactNode }): React.ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <ToastProvider>{children}</ToastProvider>
        </LanguageProvider>
      </QueryClientProvider>
    );
  };
}

describe('useApplicants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateApplicationStatusMock.mockResolvedValue({ ...mockApplication, status: 'ACCEPTED' });
    getOpportunityApplicationsMock.mockResolvedValue([mockApplication]);
  });

  it('should forward optional owner comment to updateApplicationStatus when provided', async () => {
    const { result } = renderHook(() => useApplicants(), { wrapper: createWrapper() });
    let updated = false;

    await act(async () => {
      updated = await result.current.handleUpdateStatus(
        mockApplication,
        OPPORTUNITY_APP_STATUS.ACCEPTED,
        'Вітаємо у команді!',
      );
    });

    expect(updated).toBe(true);
    expect(updateApplicationStatusMock).toHaveBeenCalledTimes(1);
    expect(updateApplicationStatusMock).toHaveBeenCalledWith('app-1', {
      status: OPPORTUNITY_APP_STATUS.ACCEPTED,
      reapplyCount: 1,
      comment: 'Вітаємо у команді!',
    });
  });

  it('should omit comment from payload when not provided', async () => {
    const { result } = renderHook(() => useApplicants(), { wrapper: createWrapper() });
    let updated = false;

    await act(async () => {
      updated = await result.current.handleUpdateStatus(
        mockApplication,
        OPPORTUNITY_APP_STATUS.REJECTED,
      );
    });

    expect(updated).toBe(true);
    expect(updateApplicationStatusMock).toHaveBeenCalledTimes(1);
    expect(updateApplicationStatusMock).toHaveBeenCalledWith('app-1', {
      status: OPPORTUNITY_APP_STATUS.REJECTED,
      reapplyCount: 1,
    });
  });

  it('should return false when updateApplicationStatus fails', async () => {
    updateApplicationStatusMock.mockRejectedValueOnce(new Error('Network error'));

    const { result } = renderHook(() => useApplicants(), { wrapper: createWrapper() });
    let updated = true;

    await act(async () => {
      updated = await result.current.handleUpdateStatus(
        mockApplication,
        OPPORTUNITY_APP_STATUS.REJECTED,
        'Спроба відхилити',
      );
    });

    expect(updated).toBe(false);
  });
});
