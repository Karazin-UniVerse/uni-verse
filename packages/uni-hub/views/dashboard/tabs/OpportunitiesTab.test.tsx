import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ROLE } from '@core/constants/roles';
import { MAX_APPLICATION_REAPPLIES } from '@core/constants/opportunities';
import { opportunitiesApi } from '@uni-hub/services/api.opportunities';
import { useOpportunitiesStore } from '@uni-hub/store/useOpportunitiesStore';
import { createTestQueryClient, withAppProviders } from '@uni-hub/utils/test-utils';
import { OPPORTUNITY_SUB_TAB } from './opportunities/constants';
import { opportunityKeys } from './opportunities/queryKeys';
import { buildOpportunity } from './opportunities/test-utils';
import { OpportunitiesTab } from './OpportunitiesTab';

let mockCurrentUser = {
  userId: 'user-1',
  roles: [ROLE.OPPORTUNITIES_USER] as string[],
  email: 'student@example.com',
  name: 'Student User',
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@uni-hub/hooks/useCurrentUser', () => ({
  useCurrentUser: () => mockCurrentUser,
}));

const renderOpportunitiesTab = (queryClient = createTestQueryClient()) => {
  return render(withAppProviders(<OpportunitiesTab />, queryClient));
};

describe('OpportunitiesTab component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOpportunitiesStore.getState().reset();
    mockCurrentUser = {
      userId: 'user-1',
      roles: [ROLE.OPPORTUNITIES_USER],
      email: 'student@example.com',
      name: 'Student User',
    };

    vi.spyOn(opportunitiesApi, 'getOpportunities').mockResolvedValue({ data: [] });
    vi.spyOn(opportunitiesApi, 'getFavorites').mockResolvedValue({ data: [] });
    vi.spyOn(opportunitiesApi, 'getMyOpportunities').mockResolvedValue({ data: [] });
    vi.spyOn(opportunitiesApi, 'getMyApplications').mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should render a saved opportunity on the Favorites tab', async (): Promise<void> => {
    const user = userEvent.setup();

    const saved = {
      ...buildOpportunity('saved'),
      status: 'PUBLISHED' as const,
      title: 'Saved research placement',
    };

    vi.mocked(opportunitiesApi.getFavorites).mockResolvedValue({ data: [saved] });

    renderOpportunitiesTab();

    await user.click(screen.getByRole('tab', { name: /обрані/i }));

    expect(await screen.findByRole('heading', { name: saved.title })).toBeInTheDocument();

    const removeButton = screen.getByRole('button', { name: /зберегти в обране/i, pressed: true });

    expect(removeButton).toBeInTheDocument();
    expect(removeButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows success toasts when saving and removing a catalog opportunity', async () => {
    const user = userEvent.setup();
    const opportunity = buildOpportunity('catalog-favorite');

    vi.mocked(opportunitiesApi.getOpportunities).mockResolvedValue({ data: [opportunity] });
    vi.mocked(opportunitiesApi.getFavorites)
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [opportunity] })
      .mockResolvedValue({ data: [] });
    vi.spyOn(opportunitiesApi, 'setFavorite').mockImplementation(async (_id, saved) => ({
      data: { saved },
    }));

    renderOpportunitiesTab();

    const card = await screen.findByRole('article');
    const button = within(card).getByRole('button', { pressed: false });

    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);

    expect(
      await screen.findByText('Додано до обраного. Ви отримуватимете оновлення.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await user.click(button);

    expect(await screen.findByText('Видалено з обраного.')).toBeInTheDocument();
  });

  it('only disables the favorite button for the card being saved and invalidates once when overlapping writes finish', async () => {
    const user = userEvent.setup();
    const first = buildOpportunity('first');
    const second = buildOpportunity('second');

    vi.mocked(opportunitiesApi.getOpportunities).mockResolvedValue({ data: [first, second] });
    const firstWrite =
      Promise.withResolvers<Awaited<ReturnType<typeof opportunitiesApi.setFavorite>>>();
    const secondWrite =
      Promise.withResolvers<Awaited<ReturnType<typeof opportunitiesApi.setFavorite>>>();
    const finalRefresh =
      Promise.withResolvers<Awaited<ReturnType<typeof opportunitiesApi.getFavorites>>>();
    const save = vi
      .spyOn(opportunitiesApi, 'setFavorite')
      .mockReturnValueOnce(firstWrite.promise)
      .mockReturnValueOnce(secondWrite.promise);

    renderOpportunitiesTab();

    const [firstCard, secondCard] = await screen.findAllByRole('article');
    const firstButton = within(firstCard).getByRole('button', {
      name: /зберегти в обране/i,
      pressed: false,
    });
    const secondButton = within(secondCard).getByRole('button', {
      name: /зберегти в обране/i,
      pressed: false,
    });

    await waitFor(() => expect(firstButton).toBeEnabled());
    vi.mocked(opportunitiesApi.getFavorites)
      .mockReturnValueOnce(finalRefresh.promise)
      .mockResolvedValue({ data: [first, second] });
    await user.click(firstButton);

    try {
      expect(save).toHaveBeenCalledWith(first.id, true);
      await waitFor(() => expect(firstButton).toBeDisabled());
      expect(secondButton).toBeEnabled();
      await user.click(secondButton);
      expect(save).toHaveBeenCalledWith(second.id, true);

      await act(async () => firstWrite.resolve({ data: { saved: true } }));
      await waitFor(() => expect(firstButton).toBeEnabled());
      expect(secondButton).toBeDisabled();
      expect(opportunitiesApi.getFavorites).toHaveBeenCalledTimes(1);

      await act(async () => secondWrite.resolve({ data: { saved: true } }));
      await waitFor(() => expect(opportunitiesApi.getFavorites).toHaveBeenCalledTimes(2));

      await act(async () => finalRefresh.resolve({ data: [first, second] }));
      await waitFor(() => {
        expect(
          within(firstCard).getByRole('button', { name: /зберегти в обране/i, pressed: true }),
        ).toBeEnabled();
        expect(
          within(secondCard).getByRole('button', { name: /зберегти в обране/i, pressed: true }),
        ).toBeEnabled();
      });
    } finally {
      firstWrite.resolve({ data: { saved: true } });
      secondWrite.resolve({ data: { saved: true } });
      finalRefresh.resolve({ data: [first, second] });
    }
  });

  it('refetches favorites when a second save settles during an in-flight favorites refresh', async () => {
    const user = userEvent.setup();
    const first = buildOpportunity('first');
    const second = buildOpportunity('second');

    vi.mocked(opportunitiesApi.getOpportunities).mockResolvedValue({ data: [first, second] });
    const staleRefresh =
      Promise.withResolvers<Awaited<ReturnType<typeof opportunitiesApi.getFavorites>>>();
    const freshRefresh =
      Promise.withResolvers<Awaited<ReturnType<typeof opportunitiesApi.getFavorites>>>();

    vi.spyOn(opportunitiesApi, 'setFavorite').mockResolvedValue({ data: { saved: true } });

    renderOpportunitiesTab();

    const [firstCard, secondCard] = await screen.findAllByRole('article');
    const firstButton = within(firstCard).getByRole('button', {
      name: /зберегти в обране/i,
      pressed: false,
    });
    const secondButton = within(secondCard).getByRole('button', {
      name: /зберегти в обране/i,
      pressed: false,
    });

    await waitFor(() => expect(firstButton).toBeEnabled());
    vi.mocked(opportunitiesApi.getFavorites)
      .mockReturnValueOnce(staleRefresh.promise)
      .mockReturnValueOnce(freshRefresh.promise);

    try {
      await user.click(firstButton);
      await waitFor(() => expect(opportunitiesApi.getFavorites).toHaveBeenCalledTimes(2));

      await user.click(secondButton);
      await waitFor(() => expect(opportunitiesApi.getFavorites).toHaveBeenCalledTimes(3));

      await act(async () => freshRefresh.resolve({ data: [first, second] }));
      await act(async () => staleRefresh.resolve({ data: [first] }));

      await waitFor(() => {
        expect(
          within(firstCard).getByRole('button', { name: /зберегти в обране/i, pressed: true }),
        ).toBeEnabled();
        expect(
          within(secondCard).getByRole('button', { name: /зберегти в обране/i, pressed: true }),
        ).toBeEnabled();
      });
    } finally {
      staleRefresh.resolve({ data: [first] });
      freshRefresh.resolve({ data: [first, second] });
    }
  });

  it('should render tab navigation for Catalog, My Opportunities, and My Applications for regular user', () => {
    renderOpportunitiesTab();

    expect(screen.getByRole('tablist')).toBeInTheDocument();

    const catalogTab = screen.getByRole('tab', { name: /каталог/i });
    const myOpportunitiesTab = screen.getByRole('tab', { name: /мої можливості/i });
    const myApplicationsTab = screen.getByRole('tab', { name: /мої відгуки/i });

    expect(catalogTab).toBeInTheDocument();
    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(myOpportunitiesTab).toBeInTheDocument();
    expect(myOpportunitiesTab).toHaveAttribute('aria-selected', 'false');
    expect(myApplicationsTab).toBeInTheDocument();
    expect(myApplicationsTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByRole('tab', { name: /модерація/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /створити можливість/i })).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-catalog');
  });

  it('should render Moderation Queue tab without own opportunities when current user has OPPORTUNITIES_MODERATOR role', async () => {
    const user = userEvent.setup();

    mockCurrentUser = {
      ...mockCurrentUser,
      roles: [ROLE.OPPORTUNITIES_MODERATOR],
    };

    const queryClient = createTestQueryClient();
    const queue = [
      buildOpportunity('mod-1'),
      { ...buildOpportunity('own-mod-1'), ownerId: 'user-1' },
    ];

    queryClient.setQueryData(opportunityKeys.moderation(), queue);
    vi.mocked(opportunitiesApi.getOpportunities).mockResolvedValue({ data: queue });

    renderOpportunitiesTab(queryClient);

    const moderationTab = screen.getByRole('tab', { name: /модерація/i });

    expect(moderationTab).toBeInTheDocument();
    expect(moderationTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('1')).toBeInTheDocument();

    await user.click(moderationTab);
    expect(screen.getByText('Opportunity mod-1')).toBeInTheDocument();
    expect(screen.queryByText('Opportunity own-mod-1')).not.toBeInTheDocument();
  });

  it('should render Create Opportunity button only on My Opportunities tab when logged in as moderator', async (): Promise<void> => {
    const user = userEvent.setup();

    mockCurrentUser = {
      ...mockCurrentUser,
      roles: [ROLE.OPPORTUNITIES_USER, ROLE.OPPORTUNITIES_MODERATOR],
    };

    renderOpportunitiesTab();

    expect(screen.queryByRole('button', { name: /створити можливість/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /мої можливості/i }));
    expect(screen.getByRole('button', { name: /створити можливість/i })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /модерація/i }));
    expect(screen.queryByRole('button', { name: /створити можливість/i })).not.toBeInTheDocument();
  });

  it('should switch active sub-tab when clicking a tab button', async (): Promise<void> => {
    const user = userEvent.setup();

    renderOpportunitiesTab();

    const myOpportunitiesTab = screen.getByRole('tab', { name: /мої можливості/i });
    const catalogTab = screen.getByRole('tab', { name: /каталог/i });

    await user.click(myOpportunitiesTab);

    expect(useOpportunitiesStore.getState().activeSubTab).toBe(OPPORTUNITY_SUB_TAB.MyOpportunities);
    expect(myOpportunitiesTab).toHaveAttribute('aria-selected', 'true');
    expect(catalogTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-my-opportunities');
    expect(screen.getByRole('button', { name: /створити можливість/i })).toBeInTheDocument();

    const myApplicationsTab = screen.getByRole('tab', { name: /мої відгуки/i });

    await user.click(myApplicationsTab);

    expect(useOpportunitiesStore.getState().activeSubTab).toBe(OPPORTUNITY_SUB_TAB.MyApplications);
    expect(myApplicationsTab).toHaveAttribute('aria-selected', 'true');
    expect(myOpportunitiesTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-my-applications');
    expect(screen.queryByRole('button', { name: /створити можливість/i })).not.toBeInTheDocument();
  });

  it('should trigger create opportunity modal when clicking Post Opportunity button', async (): Promise<void> => {
    const user = userEvent.setup();

    renderOpportunitiesTab();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /мої можливості/i }));

    const createButton = screen.getByRole('button', { name: /створити можливість/i });

    await user.click(createButton);

    expect(screen.getByRole('dialog', { name: /створити нову можливість/i })).toBeInTheDocument();
  });

  it('keeps an acknowledged favorite removal even if the post-mutation refetch fails', async () => {
    const user = userEvent.setup();
    const saved = {
      ...buildOpportunity('saved'),
      status: 'PUBLISHED' as const,
      title: 'Saved placement',
    };

    vi.mocked(opportunitiesApi.getOpportunities).mockResolvedValue({ data: [saved] });
    vi.mocked(opportunitiesApi.getFavorites).mockResolvedValueOnce({ data: [saved] });
    vi.spyOn(opportunitiesApi, 'setFavorite').mockResolvedValue({ data: { saved: false } });

    renderOpportunitiesTab();

    const removeButton = await screen.findByRole('button', {
      name: /зберегти в обране/i,
      pressed: true,
    });

    await waitFor(() => expect(removeButton).toBeEnabled());
    vi.mocked(opportunitiesApi.getFavorites).mockRejectedValueOnce(new Error('Refetch failed'));

    await user.click(removeButton);

    await waitFor(() => {
      const addButton = screen.getByRole('button', { name: /зберегти в обране/i, pressed: false });

      expect(addButton).toHaveAttribute('aria-pressed', 'false');
      expect(addButton).toBeEnabled();
    });
  });

  it('shows a retry banner in Catalog when favorites fail to load without hiding catalog items', async () => {
    const user = userEvent.setup();
    const item = {
      ...buildOpportunity('catalog-1'),
      status: 'PUBLISHED' as const,
      title: 'Visible catalog item',
    };

    vi.mocked(opportunitiesApi.getOpportunities).mockResolvedValue({ data: [item] });
    vi.mocked(opportunitiesApi.getFavorites)
      .mockRejectedValueOnce(new Error('Favorites unavailable'))
      .mockResolvedValueOnce({ data: [item] });

    renderOpportunitiesTab();

    expect(await screen.findByRole('heading', { name: item.title })).toBeInTheDocument();

    const banner = await screen.findByRole('status');

    expect(banner).toHaveTextContent('Не вдалося завантажити обрані можливості.');
    expect(
      screen.getByRole('button', { name: /зберегти в обране/i, pressed: false }),
    ).toBeDisabled();

    await user.click(within(banner).getByRole('button', { name: /спробувати знову/i }));

    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /зберегти в обране/i, pressed: true }),
      ).toBeEnabled();
    });
  });

  it('shows the last-chance warning when confirming withdrawal of the final attempt', async () => {
    const user = userEvent.setup();

    vi.mocked(opportunitiesApi.getMyApplications).mockResolvedValue({
      data: [
        {
          id: 'app-last-1',
          opportunityId: 'opportunity-1',
          applicantId: 'user-1',
          applicantName: 'Student User',
          contactInfo: '@student',
          motivation: 'Interested',
          status: 'SUBMITTED',
          reapplyCount: 2,
          createdAt: '2026-10-01T10:00:00.000Z',
          updatedAt: '2026-10-01T10:00:00.000Z',
          opportunity: { ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' },
        },
      ],
    });

    renderOpportunitiesTab();

    await user.click(screen.getByRole('tab', { name: /мої відгуки/i }));
    await user.click(await screen.findByRole('button', { name: /відкликати відгук/i }));

    const dialog = screen.getByRole('dialog', { name: 'Відкликання відгуку' });

    expect(
      within(dialog).getByText(
        'Ви впевнені, що бажаєте відкликати свій відгук? Це остання можливість відкликати його — після повторної подачі відкликати відгук більше не вдасться.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the generic limit message when confirming withdrawal before the final attempt', async () => {
    const user = userEvent.setup();

    vi.mocked(opportunitiesApi.getMyApplications).mockResolvedValue({
      data: [
        {
          id: 'app-regular-1',
          opportunityId: 'opportunity-1',
          applicantId: 'user-1',
          applicantName: 'Student User',
          contactInfo: '@student',
          motivation: 'Interested',
          status: 'SUBMITTED',
          reapplyCount: 1,
          createdAt: '2026-10-01T10:00:00.000Z',
          updatedAt: '2026-10-01T10:00:00.000Z',
          opportunity: { ...buildOpportunity('opportunity-1'), status: 'PUBLISHED' },
        },
      ],
    });

    renderOpportunitiesTab();

    await user.click(screen.getByRole('tab', { name: /мої відгуки/i }));
    await user.click(await screen.findByRole('button', { name: /відкликати відгук/i }));

    const dialog = screen.getByRole('dialog', { name: 'Відкликання відгуку' });

    expect(
      within(dialog).getByText(
        `Ви впевнені, що бажаєте відкликати свій відгук? Відкликати та подати відгук наново на одну можливість можна не більше ${MAX_APPLICATION_REAPPLIES} разів.`,
      ),
    ).toBeInTheDocument();
  });
});
