import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { OpportunityDetailView } from './OpportunityDetailView';
import { buildOpportunity } from '../test-utils';
import { STORAGE_KEYS } from '@core/constants/storage';

describe('OpportunityDetailView resubmission', () => {
  it.each(['', '   ', '@organizer'])(
    'should show profile email and only a supplied alternative contact %j',
    (ownerContactInfo) => {
      localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
      render(
        withLanguage(
          <OpportunityDetailView
            opportunity={{
              ...buildOpportunity('contact-1'),
              owner: { id: 'owner-1', name: 'Organizer', email: 'profile@example.com' },
              ownerContactInfo,
            }}
            userId="candidate"
            onBack={vi.fn()}
            onSendToReview={vi.fn()}
            onOpenApply={vi.fn()}
          />,
        ),
      );

      expect(screen.getByText('profile@example.com')).toBeInTheDocument();
      expect(screen.getByText('Електронна пошта:')).toBeInTheDocument();

      if (ownerContactInfo.trim()) {
        expect(screen.getByText('@organizer')).toBeInTheDocument();
        expect(screen.getByText('Альтернативний контакт:')).toBeInTheDocument();
      } else {
        expect(screen.queryByText('Альтернативний контакт:')).not.toBeInTheDocument();
      }
    },
  );

  it('allows owner to edit a PUBLISHED opportunity while hiding draft-only actions', async () => {
    const onEdit = vi.fn();
    const user = userEvent.setup();
    const publishedOpportunity = {
      ...buildOpportunity('published-1'),
      status: 'PUBLISHED' as const,
    };

    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={publishedOpportunity}
          userId="owner-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          onEdit={onEdit}
          onDelete={vi.fn()}
        />,
      ),
    );

    const editBtn = screen.getByRole('button', { name: 'Редагувати' });

    expect(editBtn).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Надіслати на модерацію' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Видалити' })).not.toBeInTheDocument();

    await user.click(editBtn);
    expect(onEdit).toHaveBeenCalledWith(publishedOpportunity);
  });

  it('shows delete button for owner only when status is DRAFT and calls onDelete when clicked', async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();

    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('draft-1'), status: 'DRAFT' }}
          userId="owner-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          onDelete={onDelete}
        />,
      ),
    );

    const deleteBtn = screen.getByRole('button', { name: 'Видалити' });

    expect(deleteBtn).toBeInTheDocument();
    await user.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it.each(['REQUIRES_CHANGES', 'READY_FOR_REVIEW', 'PUBLISHED', 'REJECTED'] as const)(
    'hides delete button for owner when opportunity status is %s',
    (status) => {
      localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
      render(
        withLanguage(
          <OpportunityDetailView
            opportunity={{ ...buildOpportunity('opp-1'), status }}
            userId="owner-1"
            onBack={vi.fn()}
            onSendToReview={vi.fn()}
            onOpenApply={vi.fn()}
            onDelete={vi.fn()}
          />,
        ),
      );

      expect(screen.queryByRole('button', { name: 'Видалити' })).not.toBeInTheDocument();
    },
  );

  it.each(['READY_FOR_REVIEW', 'REJECTED'] as const)(
    'hides edit button for owner when opportunity status is %s',
    (status) => {
      localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
      render(
        withLanguage(
          <OpportunityDetailView
            opportunity={{ ...buildOpportunity('opp-1'), status }}
            userId="owner-1"
            onBack={vi.fn()}
            onSendToReview={vi.fn()}
            onOpenApply={vi.fn()}
            onEdit={vi.fn()}
          />,
        ),
      );

      expect(screen.queryByRole('button', { name: 'Редагувати' })).not.toBeInTheDocument();
    },
  );

  it('should keep unchanged revisions disabled and explain the required edit', async () => {
    const onSendToReview = vi.fn();
    const user = userEvent.setup();

    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('revision-1'), status: 'REQUIRES_CHANGES' }}
          userId="owner-1"
          onBack={vi.fn()}
          onSendToReview={onSendToReview}
          onOpenApply={vi.fn()}
        />,
      ),
    );

    const button = screen.getByRole('button', { name: 'Надіслати на модерацію' });

    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(
      'Перед повторним надсиланням змініть назву, опис, контакти або умови оплати можливості.',
    );
    await user.click(button);
    expect(onSendToReview).not.toHaveBeenCalled();
  });

  it.each([
    ['DRAFT', true],
    ['REQUIRES_CHANGES', false],
  ] as const)('should show delete for %s only when it is a draft', (status, visible) => {
    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('delete-1'), status }}
          userId="owner-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );

    expect(screen.queryByRole('button', { name: 'Видалити' }) !== null).toBe(visible);
  });

  it.each(['DRAFT', 'REQUIRES_CHANGES'] as const)(
    'should allow submitting %s when revisions are satisfied',
    async (status) => {
      const onSendToReview = vi.fn();
      const user = userEvent.setup();

      localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
      render(
        withLanguage(
          <OpportunityDetailView
            opportunity={{ ...buildOpportunity('revision-1'), status, canResubmit: true }}
            userId="owner-1"
            onBack={vi.fn()}
            onSendToReview={onSendToReview}
            onOpenApply={vi.fn()}
          />,
        ),
      );
      await user.click(screen.getByRole('button', { name: 'Надіслати на модерацію' }));
      expect(onSendToReview).toHaveBeenCalledWith('revision-1');
    },
  );

  it('disables applying with a limit notice when the candidate reached the reapply limit', () => {
    localStorage.setItem('universe-lang', 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('limit-1'), status: 'PUBLISHED' }}
          userId="candidate-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          hasReachedReapplyLimit={true}
        />,
      ),
    );

    const disabledBtn = screen.getByRole('button', {
      name: 'Ви вже подавали відгук на цю можливість повторно максимальну кількість разів (3).',
    });

    expect(disabledBtn).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Відгукнутися на можливість' }),
    ).not.toBeInTheDocument();
  });

  it('keeps applicationsClosedText instead of reapply limit when opportunity is closed', () => {
    localStorage.setItem('universe-lang', 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{
            ...buildOpportunity('closed-1'),
            status: 'PUBLISHED',
            acceptsApplications: false,
          }}
          userId="candidate-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          hasReachedReapplyLimit={true}
        />,
      ),
    );

    expect(
      screen.getByRole('button', { name: 'Прийом заявок призупинено автором' }),
    ).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: /максимальну кількість разів/ }),
    ).not.toBeInTheDocument();
  });

  it('disables apply while eligibility check is pending without showing an error banner', () => {
    localStorage.setItem('universe-lang', 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('pending-1'), status: 'PUBLISHED' }}
          userId="candidate-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          isApplyCheckPending={true}
        />,
      ),
    );

    expect(screen.getByRole('button', { name: 'Відгукнутися на можливість' })).toBeDisabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('disables apply, shows a warning banner, and triggers retry when eligibility check fails', async () => {
    const onRetryApplyCheck = vi.fn();
    const user = userEvent.setup();

    localStorage.setItem('universe-lang', 'uk');
    render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('error-1'), status: 'PUBLISHED' }}
          userId="candidate-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          isApplyCheckFailed={true}
          onRetryApplyCheck={onRetryApplyCheck}
        />,
      ),
    );

    const applyBtn = screen.getByRole('button', { name: 'Відгукнутися на можливість' });

    expect(applyBtn).toBeDisabled();
    expect(applyBtn).toHaveAccessibleDescription(
      'Не вдалося перевірити статус ваших відгуків. Спробувати знову',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Не вдалося перевірити статус ваших відгуків.',
    );

    await user.click(screen.getByRole('button', { name: 'Спробувати знову' }));
    expect(onRetryApplyCheck).toHaveBeenCalledTimes(1);
  });

  it('hides the eligibility error banner when closed or already at the reapply limit', () => {
    localStorage.setItem('universe-lang', 'uk');
    const { rerender } = render(
      withLanguage(
        <OpportunityDetailView
          opportunity={{
            ...buildOpportunity('closed-err-1'),
            status: 'PUBLISHED',
            acceptsApplications: false,
          }}
          userId="candidate-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          isApplyCheckFailed={true}
          onRetryApplyCheck={vi.fn()}
        />,
      ),
    );

    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    rerender(
      withLanguage(
        <OpportunityDetailView
          opportunity={{ ...buildOpportunity('limit-err-1'), status: 'PUBLISHED' }}
          userId="candidate-1"
          onBack={vi.fn()}
          onSendToReview={vi.fn()}
          onOpenApply={vi.fn()}
          hasReachedReapplyLimit={true}
          isApplyCheckFailed={true}
          onRetryApplyCheck={vi.fn()}
        />,
      ),
    );

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
