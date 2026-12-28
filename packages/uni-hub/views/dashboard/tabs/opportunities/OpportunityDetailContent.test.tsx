import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@una';
import { opportunitiesApi } from '@uni-hub/services/api.opportunities';
import { OPPORTUNITY_VIEW, OPPORTUNITY_VIEW_PARAM } from '@core/constants/opportunities';
import type { OpportunityApplication } from '@core/types/opportunities';
import { OpportunityDetailContent } from './OpportunityDetailContent';
import { opportunityKeys } from './queryKeys';
import { buildOpportunity } from './test-utils';

let query = new URLSearchParams(`${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}`);
let userId: string | null = 'owner-1';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => query,
}));

vi.mock('@uni-hub/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ userId, roles: [], name: 'Owner' }),
}));

vi.mock('@uni-hub/i18n/LanguageContext', () => ({
  useLanguage: () => ({
    formatMessage: (key: string) => key,
    language: 'en',
    localeTag: 'en-US',
  }),
}));

const application: OpportunityApplication = {
  id: 'application-1',
  applicantId: 'candidate-1',
  opportunityId: 'opportunity-1',
  applicantName: 'Candidate One',
  contactInfo: '@candidate_one',
  motivation: 'Research experience',
  status: 'SUBMITTED',
  createdAt: '2026-10-01T10:00:00Z',
  updatedAt: '2026-10-01T10:00:00Z',
};

function renderDetail(
  opportunity = buildOpportunity('opportunity-1'),
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
): ReturnType<typeof render> {
  return render(<OpportunityDetailContent opportunity={opportunity} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    ),
  });
}

describe('OpportunityDetailContent applicants deep-link', () => {
  beforeEach(() => {
    query = new URLSearchParams(`${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}`);
    userId = 'owner-1';
    vi.spyOn(opportunitiesApi, 'getOpportunityApplications').mockResolvedValue({
      data: [application],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toggles a published opportunity in favorites and updates its pressed state', async () => {
    userId = 'candidate-1';
    const user = userEvent.setup();
    const opportunity = { ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' } as const;
    const listFavorites = vi
      .spyOn(opportunitiesApi, 'getFavorites')
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValue({ data: [opportunity] });
    const setFavorite = vi
      .spyOn(opportunitiesApi, 'setFavorite')
      .mockResolvedValue({ data: { saved: true } });

    vi.spyOn(opportunitiesApi, 'getMyApplications').mockResolvedValue({ data: [] });

    renderDetail(opportunity);

    const button = screen.getByRole('button', { name: 'opportunities.favorites.toggle' });

    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.click(button);

    expect(setFavorite).toHaveBeenCalledWith(opportunity.id, true);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    expect(
      screen.getByRole('button', { name: 'opportunities.favorites.toggle', pressed: true }),
    ).toBe(button);
    await waitFor(() => expect(listFavorites).toHaveBeenCalledTimes(2));
  });

  it('opens from the URL, stays closed after closing, and allows manual reopening', async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    expect(opportunitiesApi.getOpportunityApplications).toHaveBeenCalledWith('opportunity-1');

    await user.click(screen.getByRole('button', { name: 'opportunities.applicantsModal.close' }));
    rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-1')} />);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'opportunities.card.applications' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('handles a new applicants URL after the query was removed', async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'opportunities.applicantsModal.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    query = new URLSearchParams();
    rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-1')} />);
    query = new URLSearchParams(`${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}`);
    rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-1')} />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('loads applicants for a different opportunity without remounting', async () => {
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    vi.mocked(opportunitiesApi.getOpportunityApplications).mockResolvedValue({
      data: [
        {
          ...application,
          id: 'application-2',
          opportunityId: 'opportunity-2',
          applicantName: 'Candidate Two',
        },
      ],
    });

    rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-2')} />);

    expect(await screen.findByText('Candidate Two')).toBeInTheDocument();
    expect(opportunitiesApi.getOpportunityApplications).toHaveBeenCalledWith('opportunity-2');
    expect(screen.queryByText('Candidate One')).not.toBeInTheDocument();
  });

  it('handles a changed query on the same opportunity', async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'opportunities.applicantsModal.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    query = new URLSearchParams(
      `${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}&source=notification`,
    );
    rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-1')} />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('closes applicants when navigating to another opportunity without a deep-link', async () => {
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    query = new URLSearchParams();
    rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-2')} />);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opportunitiesApi.getOpportunityApplications).not.toHaveBeenCalledWith('opportunity-2');
  });

  it('closes applicants when the next deep-linked opportunity belongs to another owner', async () => {
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    rerender(
      <OpportunityDetailContent
        opportunity={{ ...buildOpportunity('opportunity-2'), ownerId: 'owner-2' }}
      />,
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opportunitiesApi.getOpportunityApplications).not.toHaveBeenCalledWith('opportunity-2');
  });

  it.each(['candidate-1', null])(
    'closes applicants when the user changes to %s',
    async (nextUserId) => {
      const { rerender } = renderDetail();

      expect(await screen.findByText('Candidate One')).toBeInTheDocument();
      userId = nextUserId;
      rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-1')} />);

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      userId = 'owner-1';
      rerender(<OpportunityDetailContent opportunity={buildOpportunity('opportunity-1')} />);

      expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    },
  );

  it('closes applicants when ownership changes on the displayed opportunity', async () => {
    const { rerender } = renderDetail();

    expect(await screen.findByText('Candidate One')).toBeInTheDocument();
    rerender(
      <OpportunityDetailContent
        opportunity={{ ...buildOpportunity('opportunity-1'), ownerId: 'owner-2' }}
      />,
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('does not open or request applicants for a non-owner', () => {
    userId = 'candidate-1';
    renderDetail();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'opportunities.card.applications' }),
    ).not.toBeInTheDocument();
    expect(opportunitiesApi.getOpportunityApplications).not.toHaveBeenCalled();
  });
});

describe('OpportunityDetailContent delete', () => {
  beforeEach(() => {
    query = new URLSearchParams();
    userId = 'owner-1';
    pushMock.mockClear();
    vi.spyOn(opportunitiesApi, 'deleteOpportunity').mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows owner to delete a draft opportunity with confirmation', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <OpportunityDetailContent
        opportunity={{ ...buildOpportunity('opp-draft'), status: 'DRAFT' }}
      />,
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      },
    );

    const deleteBtn = screen.getByRole('button', { name: 'opportunities.detailModal.delete' });

    expect(deleteBtn).toBeInTheDocument();

    await user.click(deleteBtn);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('opportunities.confirm.deleteTitle')).toBeInTheDocument();

    const confirmBtn = screen.getByRole('button', {
      name: 'opportunities.confirm.deleteConfirm',
    });

    await user.click(confirmBtn);

    expect(opportunitiesApi.deleteOpportunity).toHaveBeenCalledWith('opp-draft');
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/opportunities'));
  });

  it('does not display delete button for non-draft opportunities', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <OpportunityDetailContent
        opportunity={{ ...buildOpportunity('opp-published'), status: 'PUBLISHED' }}
      />,
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      },
    );

    expect(
      screen.queryByRole('button', { name: 'opportunities.detailModal.delete' }),
    ).not.toBeInTheDocument();
  });

  it('does not navigate and shows error toast when delete fails', async () => {
    const user = userEvent.setup();

    vi.spyOn(opportunitiesApi, 'deleteOpportunity').mockRejectedValue(new Error('Deletion failed'));

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <OpportunityDetailContent
        opportunity={{ ...buildOpportunity('opp-draft'), status: 'DRAFT' }}
      />,
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      },
    );

    const deleteBtn = screen.getByRole('button', { name: 'opportunities.detailModal.delete' });

    await user.click(deleteBtn);

    const confirmBtn = screen.getByRole('button', {
      name: 'opportunities.confirm.deleteConfirm',
    });

    await user.click(confirmBtn);

    expect(opportunitiesApi.deleteOpportunity).toHaveBeenCalledWith('opp-draft');
    await waitFor(() => {
      expect(screen.getByText('Deletion failed')).toBeInTheDocument();
    });
    expect(pushMock).not.toHaveBeenCalled();
  });
});

describe('OpportunityDetailContent published opportunity controls', () => {
  beforeEach(() => {
    query = new URLSearchParams();
    userId = 'owner-1';
    pushMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows owner to edit phase and recruitment on a published opportunity without re-moderation warning, and shows warning when content changes', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    vi.spyOn(opportunitiesApi, 'updateOpportunity').mockResolvedValue({
      data: {
        ...buildOpportunity('opp-published'),
        status: 'PUBLISHED',
        lifecycleState: 'PAUSED',
        acceptsApplications: false,
      },
    } as never);

    render(
      <OpportunityDetailContent
        opportunity={{
          ...buildOpportunity('opp-published'),
          status: 'PUBLISHED',
          lifecycleState: 'ACTIVE',
          acceptsApplications: true,
        }}
      />,
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      },
    );

    const editBtn = screen.getByRole('button', { name: 'opportunities.detailModal.edit' });

    await user.click(editBtn);

    expect(
      screen.getByRole('dialog', { name: 'opportunities.createModal.editTitle' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    const phaseSelect = screen.getByLabelText('opportunities.createModal.phaseLabel');
    const recruitmentCheckbox = screen.getByRole('checkbox', {
      name: 'opportunities.createModal.acceptsApplications',
    });

    await user.selectOptions(phaseSelect, 'PAUSED');

    expect(recruitmentCheckbox).toBeDisabled();
    expect(recruitmentCheckbox).not.toBeChecked();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    const titleInput = screen.getByLabelText('opportunities.createModal.titleLabel');

    expect(titleInput).toHaveValue('Opportunity opp-published');

    await user.type(titleInput, ' Updated');

    expect(screen.getByRole('status')).toHaveTextContent(
      'opportunities.createModal.remoderationWarning',
    );

    await user.type(titleInput, '{backspace}'.repeat(' Updated'.length));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await user.type(titleInput, ' Updated');

    const submitBtn = screen.getByRole('button', {
      name: 'opportunities.createModal.saveChanges',
    });

    await user.click(submitBtn);

    expect(opportunitiesApi.updateOpportunity).toHaveBeenCalledWith(
      'opp-published',
      expect.objectContaining({
        title: 'Opportunity opp-published Updated',
        lifecycleState: 'PAUSED',
        acceptsApplications: false,
      }),
    );
  });

  it('submits lifecycleState and acceptsApplications without re-moderation warning when only phase changes', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    vi.spyOn(opportunitiesApi, 'updateOpportunity').mockResolvedValue({
      data: {
        ...buildOpportunity('opp-published'),
        status: 'PUBLISHED',
        lifecycleState: 'PAUSED',
        acceptsApplications: false,
      },
    } as never);

    render(
      <OpportunityDetailContent
        opportunity={{
          ...buildOpportunity('opp-published'),
          status: 'PUBLISHED',
          lifecycleState: 'ACTIVE',
          acceptsApplications: true,
        }}
      />,
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      },
    );

    const editBtn = screen.getByRole('button', {
      name: 'opportunities.detailModal.edit',
    });

    await user.click(editBtn);

    const phaseSelect = screen.getByLabelText('opportunities.createModal.phaseLabel');
    const recruitmentCheckbox = screen.getByRole('checkbox', {
      name: 'opportunities.createModal.acceptsApplications',
    });

    await user.selectOptions(phaseSelect, 'PAUSED');

    expect(recruitmentCheckbox).toBeDisabled();
    expect(recruitmentCheckbox).not.toBeChecked();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    const submitBtn = screen.getByRole('button', {
      name: 'opportunities.createModal.saveChanges',
    });

    await user.click(submitBtn);

    expect(opportunitiesApi.updateOpportunity).toHaveBeenCalledWith(
      'opp-published',
      expect.objectContaining({
        lifecycleState: 'PAUSED',
        acceptsApplications: false,
      }),
    );
  });

  it('omits unchanged legacy ownerContactInfo when editing other fields', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const opportunity = {
      ...buildOpportunity('opp-legacy'),
      ownerContactInfo: 'legacy@example.com',
      status: 'PUBLISHED' as const,
      lifecycleState: 'ACTIVE' as const,
      acceptsApplications: true,
    };

    const updateSpy = vi.spyOn(opportunitiesApi, 'updateOpportunity').mockResolvedValueOnce({
      data: {
        ...opportunity,
        lifecycleState: 'PAUSED',
        acceptsApplications: false,
      },
    } as never);

    updateSpy.mockClear();

    render(<OpportunityDetailContent opportunity={opportunity} />, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          <ToastProvider>{children}</ToastProvider>
        </QueryClientProvider>
      ),
    });

    await user.click(screen.getByRole('button', { name: 'opportunities.detailModal.edit' }));
    await user.selectOptions(
      screen.getByLabelText('opportunities.createModal.phaseLabel'),
      'PAUSED',
    );
    await user.click(screen.getByRole('button', { name: 'opportunities.createModal.saveChanges' }));

    expect(updateSpy).toHaveBeenCalledTimes(1);
    const [, payload] = updateSpy.mock.calls[0];

    expect(payload).not.toHaveProperty('ownerContactInfo');
  });

  it('does not render phase select or accepts applications checkbox directly on detail page', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <OpportunityDetailContent
        opportunity={{
          ...buildOpportunity('opp-published'),
          status: 'PUBLISHED',
          lifecycleState: 'ACTIVE',
          acceptsApplications: true,
        }}
      />,
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      },
    );

    expect(
      screen.queryByRole('button', { name: 'opportunities.detailModal.sendToReview' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'opportunities.detailModal.delete' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', {
        name: 'opportunities.detailModal.phaseLabel',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', {
        name: 'opportunities.detailModal.acceptsApplications',
      }),
    ).not.toBeInTheDocument();
  });
});

describe('OpportunityDetailContent reapply limit', () => {
  beforeEach(() => {
    query = new URLSearchParams();
    userId = 'candidate-1';
    vi.spyOn(opportunitiesApi, 'getFavorites').mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['WITHDRAWN', 'REJECTED'] as const)(
    'disables applying when candidate has a %s application at the reapply limit',
    async (status) => {
      vi.spyOn(opportunitiesApi, 'getMyApplications').mockResolvedValue({
        data: [{ ...application, status, reapplyCount: 3 }],
      });

      renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' });

      const disabledBtn = await screen.findByRole('button', {
        name: 'opportunities.errors.reapplyLimitReached',
      });

      expect(disabledBtn).toBeDisabled();
      expect(
        screen.queryByRole('button', { name: 'opportunities.detailModal.apply' }),
      ).not.toBeInTheDocument();
    },
  );

  it.each(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED'] as const)(
    'does not show reapply limit reached for an active %s application at count 3',
    async (status) => {
      const getMyApplications = vi.spyOn(opportunitiesApi, 'getMyApplications').mockResolvedValue({
        data: [{ ...application, status, reapplyCount: 3 }],
      });
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });

      renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' }, queryClient);

      await waitFor(() => {
        expect(getMyApplications).toHaveBeenCalledTimes(1);
        expect(queryClient.getQueryState(opportunityKeys.applications())?.status).toBe('success');
      });

      expect(
        screen.queryByRole('button', { name: 'opportunities.errors.reapplyLimitReached' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeEnabled();
    },
  );

  it('does not fetch my applications for unauthenticated users, the owner, or unpublished opportunities', async () => {
    const getMyApplications = vi
      .spyOn(opportunitiesApi, 'getMyApplications')
      .mockResolvedValue({ data: [] });

    userId = null;
    const unauth = renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' });

    expect(getMyApplications).not.toHaveBeenCalled();
    unauth.unmount();

    userId = 'owner-1';
    const owner = renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' });

    expect(getMyApplications).not.toHaveBeenCalled();
    owner.unmount();

    userId = 'candidate-1';
    const draft = renderDetail({ ...buildOpportunity('opportunity-1'), status: 'DRAFT' });

    expect(getMyApplications).not.toHaveBeenCalled();
    draft.unmount();

    // Positive control: prove the spy observes the fetch once enabled is true.
    userId = 'candidate-1';
    renderDetail({ ...buildOpportunity('opportunity-2'), status: 'PUBLISHED' });

    await waitFor(() => expect(getMyApplications).toHaveBeenCalledTimes(1));
  });

  it('keeps apply disabled while the initial applications check is pending', async () => {
    const pendingCheck =
      Promise.withResolvers<Awaited<ReturnType<typeof opportunitiesApi.getMyApplications>>>();

    vi.spyOn(opportunitiesApi, 'getMyApplications').mockReturnValue(pendingCheck.promise);

    renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' });

    expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeDisabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    pendingCheck.resolve({ data: [{ ...application, status: 'WITHDRAWN', reapplyCount: 3 }] });

    expect(
      await screen.findByRole('button', { name: 'opportunities.errors.reapplyLimitReached' }),
    ).toBeDisabled();
  });

  it('disables apply with a retry banner when the initial applications check fails and recovers on retry', async () => {
    const user = userEvent.setup();
    const getMyApplications = vi
      .spyOn(opportunitiesApi, 'getMyApplications')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ data: [] });

    renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' });

    const banner = await screen.findByRole('status');

    expect(banner).toHaveTextContent('opportunities.detailModal.eligibilityCheckError');
    expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeDisabled();

    await user.click(within(banner).getByRole('button', { name: 'common.error.retry' }));

    await waitFor(() => {
      expect(getMyApplications).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeEnabled();
    });
  });

  it('keeps cached eligibility usable when a background refetch fails', async () => {
    const getMyApplications = vi
      .spyOn(opportunitiesApi, 'getMyApplications')
      .mockResolvedValueOnce({ data: [] })
      .mockRejectedValueOnce(new Error('Background failure'));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' }, queryClient);

    await waitFor(() => {
      expect(getMyApplications).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeEnabled();
    });

    await queryClient.refetchQueries({ queryKey: opportunityKeys.applications() });

    await waitFor(() => expect(getMyApplications).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeEnabled();
  });

  it('does not disable apply for unauthenticated users when the applications query is disabled', () => {
    userId = null;
    vi.spyOn(opportunitiesApi, 'getMyApplications').mockResolvedValue({ data: [] });

    renderDetail({ ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' });

    expect(screen.getByRole('button', { name: 'opportunities.detailModal.apply' })).toBeEnabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
