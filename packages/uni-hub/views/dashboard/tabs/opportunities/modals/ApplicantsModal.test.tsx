import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import type { OpportunityApplication } from '@core/types/opportunities';
import { OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH } from '@core/constants/opportunities';
import { ApplicantsModal, type ApplicantsModalProps } from './ApplicantsModal';
import styles from '../../OpportunitiesTab.module.scss';
import { STORAGE_KEYS } from '@core/constants/storage';

const mockApplications: OpportunityApplication[] = [
  {
    id: 'app-1',
    applicantName: 'Олена Коваль',
    contactInfo: '@olena_tg',
    motivation: 'Маю досвід у React та TypeScript, хочу приєднатися до проєкту.',
    status: 'SUBMITTED',
    opportunityId: 'opp-1',
    applicantId: 'user-1',
    applicant: {
      name: 'Олена Коваль',
      email: 'olena@karazin.ua',
    },
    createdAt: '2026-10-10T10:00:00.000Z',
    updatedAt: '2026-10-10T10:00:00.000Z',
  },
  {
    id: 'app-2',
    applicantName: 'Іван Петренко',
    contactInfo: '+380501234567',
    motivation: 'Цікавлюсь backend розробкою.',
    status: 'UNDER_REVIEW',
    opportunityId: 'opp-1',
    applicantId: 'user-2',
    applicant: {
      name: 'Іван Петренко',
      email: 'ivan@karazin.ua',
    },
    createdAt: '2026-10-11T12:00:00.000Z',
    updatedAt: '2026-10-11T12:00:00.000Z',
  },
];

const renderApplicantsModal = (props?: Partial<ApplicantsModalProps>) => {
  const defaultProps: ApplicantsModalProps = {
    open: true,
    onClose: vi.fn(),
    applications: mockApplications,
    loading: false,
    isError: false,
    onRetry: vi.fn(),
    onUpdateStatus: vi.fn().mockResolvedValue(true),
    ...props,
  };

  return {
    ...render(withLanguage(<ApplicantsModal {...defaultProps} />)),
    props: defaultProps,
  };
};

describe('ApplicantsModal component', () => {
  beforeEach(() => {
    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
  });

  it.each(['', '   '])(
    'should show only profile email when the alternative contact is %j',
    (contactInfo) => {
      renderApplicantsModal({ applications: [{ ...mockApplications[0], contactInfo }] });

      expect(screen.getByText('olena@karazin.ua')).toBeInTheDocument();
      expect(screen.queryByTitle('Альтернативний контакт')).not.toBeInTheDocument();
    },
  );

  it('should render applicants modal when open with applicant details and status', () => {
    renderApplicantsModal();

    expect(screen.getByRole('dialog', { name: 'Кандидати на можливість (2)' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Кандидати на можливість (2)' }),
    ).toBeInTheDocument();

    expect(screen.getByText('Олена Коваль')).toBeInTheDocument();
    expect(screen.getByText('olena@karazin.ua')).toBeInTheDocument();
    expect(screen.getByText('@olena_tg')).toBeInTheDocument();
    expect(screen.getByText('Надіслано')).toBeInTheDocument();
    expect(screen.getAllByText('Супровідне повідомлення:')).toHaveLength(2);
    expect(
      screen.getByText('Маю досвід у React та TypeScript, хочу приєднатися до проєкту.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/10 жовт/i)).toBeInTheDocument();

    expect(screen.getByText('Іван Петренко')).toBeInTheDocument();
    expect(screen.getByText('ivan@karazin.ua')).toBeInTheDocument();
    expect(screen.getByText('На розгляді')).toBeInTheDocument();
    expect(screen.getByText('Цікавлюсь backend розробкою.')).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: 'Закрити' })).toHaveLength(2);
  });

  it.each([
    ['SUBMITTED', ['Прийняти', 'На розгляд', 'Відхилити']],
    ['UNDER_REVIEW', ['Прийняти', 'Відхилити']],
    ['ACCEPTED', []],
    ['REJECTED', []],
    ['WITHDRAWN', []],
  ] as const)('should render only the allowed action buttons for %s', (status, expected) => {
    renderApplicantsModal({ applications: [{ ...mockApplications[0], status }] });

    for (const name of ['Прийняти', 'На розгляд', 'Відхилити']) {
      const button = screen.queryByRole('button', { name });

      if ((expected as readonly string[]).includes(name)) {
        expect(button).toBeInTheDocument();
      } else {
        expect(button).not.toBeInTheDocument();
      }
    }
  });

  it('should show a neutral notice instead of buttons for a withdrawn application', () => {
    renderApplicantsModal({ applications: [{ ...mockApplications[0], status: 'WITHDRAWN' }] });

    expect(screen.getByText('Кандидат відкликав відгук')).toBeInTheDocument();
  });

  it.each([
    ['Прийняти', 'Прийняти кандидата', 'ACCEPTED'],
    ['Відхилити', 'Відхилити кандидата', 'REJECTED'],
  ] as const)(
    'should ask for confirmation before %s and call onUpdateStatus only after confirming',
    async (buttonName, dialogName, status) => {
      const user = userEvent.setup();
      const onUpdateStatus = vi.fn().mockResolvedValue(true);

      renderApplicantsModal({ onUpdateStatus });

      await user.click(screen.getAllByRole('button', { name: buttonName })[0]);

      expect(onUpdateStatus).not.toHaveBeenCalled();

      const confirmDialog = screen.getByRole('dialog', { name: dialogName });

      expect(confirmDialog).toHaveTextContent('Рішення остаточне');

      await user.click(within(confirmDialog).getByRole('button', { name: buttonName }));

      expect(onUpdateStatus).toHaveBeenCalledTimes(1);
      expect(onUpdateStatus).toHaveBeenCalledWith(mockApplications[0], status);
      expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument();
    },
  );

  it.each([
    ['Прийняти', 'Прийняти кандидата'],
    ['Відхилити', 'Відхилити кандидата'],
  ])(
    'should not call onUpdateStatus when the %s confirmation is cancelled',
    async (buttonName, dialogName) => {
      const user = userEvent.setup();
      const onUpdateStatus = vi.fn();

      renderApplicantsModal({ onUpdateStatus });

      await user.click(screen.getAllByRole('button', { name: buttonName })[0]);
      await user.click(
        within(screen.getByRole('dialog', { name: dialogName })).getByRole('button', {
          name: 'Скасувати',
        }),
      );

      expect(onUpdateStatus).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument();
    },
  );

  it.each([
    ['Прийняти', 'Прийняти кандидата', 'Прийняти'],
    ['Відхилити', 'Відхилити кандидата', 'Відхилити'],
    ['Прийняти', 'Прийняти кандидата', 'Скасувати'],
    ['Відхилити', 'Відхилити кандидата', 'Скасувати'],
  ])(
    'should keep the applicants list open after "%s" confirmation (%s) is answered with "%s"',
    async (buttonName, dialogName, answerName) => {
      const user = userEvent.setup();
      const onClose = vi.fn();

      renderApplicantsModal({ onClose });

      await user.click(screen.getAllByRole('button', { name: buttonName })[0]);
      await user.click(
        within(screen.getByRole('dialog', { name: dialogName })).getByRole('button', {
          name: answerName,
        }),
      );

      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it("should call onUpdateStatus with 'UNDER_REVIEW' directly without confirmation", async () => {
    const user = userEvent.setup();
    const onUpdateStatus = vi.fn();

    renderApplicantsModal({ onUpdateStatus });

    const underReviewButtons = screen.getAllByRole('button', { name: 'На розгляд' });

    expect(underReviewButtons).toHaveLength(1);

    await user.click(underReviewButtons[0]);

    expect(onUpdateStatus).toHaveBeenCalledTimes(1);
    expect(onUpdateStatus).toHaveBeenCalledWith(mockApplications[0], 'UNDER_REVIEW');
  });

  it('should render empty state when applications array is empty', () => {
    renderApplicantsModal({ applications: [] });

    expect(screen.getByRole('dialog', { name: 'Кандидати на можливість (0)' })).toBeInTheDocument();
    expect(screen.getByText('На цю можливість ще немає відгуків')).toBeInTheDocument();
    expect(screen.queryByText('Олена Коваль')).not.toBeInTheDocument();
  });

  it('should render loading spinner when loading is true', () => {
    renderApplicantsModal({ loading: true });

    expect(screen.getByRole('status', { name: 'Завантаження...' })).toBeInTheDocument();
    expect(screen.queryByText('Олена Коваль')).not.toBeInTheDocument();
    expect(screen.queryByText('На цю можливість ще немає відгуків')).not.toBeInTheDocument();
  });

  it('should call onClose when closing the modal', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    renderApplicantsModal({ onClose });

    const footer = screen.getByRole('dialog').querySelector<HTMLElement>(`.${styles.modalFooter}`);

    expect(footer).not.toBeNull();

    await user.click(within(footer as HTMLElement).getByRole('button', { name: 'Закрити' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('should call onClose when clicking the labelled header close button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    renderApplicantsModal({ onClose });

    await user.click(screen.getByTitle('Закрити'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('should not render modal when open is false', () => {
    renderApplicantsModal({ open: false });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('should drop a pending confirmation when the parent closes the list without onClose', async () => {
    const user = userEvent.setup();
    const onUpdateStatus = vi.fn();
    const props: ApplicantsModalProps = {
      open: true,
      onClose: vi.fn(),
      applications: mockApplications,
      loading: false,
      isError: false,
      onRetry: vi.fn(),
      onUpdateStatus,
    };
    const { rerender } = render(withLanguage(<ApplicantsModal {...props} />));

    await user.click(screen.getAllByRole('button', { name: 'Прийняти' })[0]);

    expect(screen.getByRole('dialog', { name: 'Прийняти кандидата' })).toBeInTheDocument();

    rerender(withLanguage(<ApplicantsModal {...props} open={false} />));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(withLanguage(<ApplicantsModal {...props} open />));

    expect(screen.queryByRole('dialog', { name: 'Прийняти кандидата' })).not.toBeInTheDocument();
    expect(onUpdateStatus).not.toHaveBeenCalled();
  });

  it('should render fallback values when applicant name and motivation are missing', () => {
    const minimalApplication: OpportunityApplication[] = [
      {
        id: 'app-fallback',
        applicantName: '',
        contactInfo: 'anonymous@karazin.ua',
        motivation: null,
        status: 'ACCEPTED',
        opportunityId: 'opp-1',
        applicantId: 'user-3',
        createdAt: '2026-10-12T10:00:00.000Z',
        updatedAt: '2026-10-12T10:00:00.000Z',
      },
    ];

    renderApplicantsModal({ applications: minimalApplication });

    expect(screen.getByText('Студент')).toBeInTheDocument();
    expect(screen.getByText('S')).toBeInTheDocument();
    expect(screen.getByText('anonymous@karazin.ua')).toBeInTheDocument();
    expect(screen.getByText('Прийнято')).toBeInTheDocument();
    expect(screen.queryByText('Супровідне повідомлення:')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Прийняти' })).not.toBeInTheDocument();
  });

  it('should render candidate contacts grouped inside the applicantContacts container', () => {
    const { container } = renderApplicantsModal();
    const contactsContainer = container.querySelector(`.${styles.applicantContacts}`);

    expect(contactsContainer).toBeInTheDocument();
    expect(contactsContainer).toHaveTextContent('olena@karazin.ua');
    expect(contactsContainer).toHaveTextContent('@olena_tg');
  });

  it.each([
    ['Прийняти', 'Прийняти кандидата', 'ACCEPTED', 'Вітаємо! Напишіть у Telegram.'],
    ['Відхилити', 'Відхилити кандидата', 'REJECTED', 'На жаль, позиція вже закрита.'],
  ] as const)(
    'should forward trimmed owner comment when confirming %s',
    async (buttonName, dialogName, status, commentText) => {
      const user = userEvent.setup();
      const onUpdateStatus = vi.fn().mockResolvedValue(true);

      renderApplicantsModal({ onUpdateStatus });

      await user.click(screen.getAllByRole('button', { name: buttonName })[0]);

      const confirmDialog = screen.getByRole('dialog', { name: dialogName });
      const commentField = within(confirmDialog).getByLabelText(
        'Коментар для кандидата (необовʼязково)',
      );

      expect(commentField).toHaveAttribute(
        'maxLength',
        String(OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH),
      );

      await user.type(commentField, `  ${commentText}  `);
      await user.click(within(confirmDialog).getByRole('button', { name: buttonName }));

      expect(onUpdateStatus).toHaveBeenCalledTimes(1);
      expect(onUpdateStatus).toHaveBeenCalledWith(mockApplications[0], status, commentText);
    },
  );

  it('should omit comment when only whitespace is entered and clear it on cancel', async () => {
    const user = userEvent.setup();
    const onUpdateStatus = vi.fn().mockResolvedValue(true);

    renderApplicantsModal({ onUpdateStatus });

    await user.click(screen.getAllByRole('button', { name: 'Прийняти' })[0]);

    const firstDialog = screen.getByRole('dialog', { name: 'Прийняти кандидата' });
    const firstCommentField = within(firstDialog).getByLabelText(
      'Коментар для кандидата (необовʼязково)',
    );

    await user.type(firstCommentField, 'Тимчасовий коментар');
    await user.click(within(firstDialog).getByRole('button', { name: 'Скасувати' }));

    await user.click(screen.getAllByRole('button', { name: 'Відхилити' })[0]);

    const secondDialog = screen.getByRole('dialog', { name: 'Відхилити кандидата' });
    const secondCommentField = within(secondDialog).getByLabelText(
      'Коментар для кандидата (необовʼязково)',
    );

    expect(secondCommentField).toHaveValue('');

    await user.type(secondCommentField, '   ');
    await user.click(within(secondDialog).getByRole('button', { name: 'Відхилити' }));

    expect(onUpdateStatus).toHaveBeenCalledTimes(1);
    expect(onUpdateStatus).toHaveBeenCalledWith(mockApplications[0], 'REJECTED');
  });

  it('should keep the dialog open and preserve the comment when status update fails', async () => {
    const user = userEvent.setup();
    const onUpdateStatus = vi.fn().mockResolvedValue(false);

    renderApplicantsModal({ onUpdateStatus });

    await user.click(screen.getAllByRole('button', { name: 'Відхилити' })[0]);

    const confirmDialog = screen.getByRole('dialog', { name: 'Відхилити кандидата' });
    const commentField = within(confirmDialog).getByLabelText(
      'Коментар для кандидата (необовʼязково)',
    );

    await user.type(commentField, 'Пояснення відмови');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Відхилити' }));

    expect(onUpdateStatus).toHaveBeenCalledTimes(1);
    expect(onUpdateStatus).toHaveBeenCalledWith(
      mockApplications[0],
      'REJECTED',
      'Пояснення відмови',
    );
    expect(screen.getByRole('dialog', { name: 'Відхилити кандидата' })).toBeInTheDocument();
    expect(commentField).toHaveValue('Пояснення відмови');
  });

  it('should disable confirmation controls while the status update is pending', async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (value: boolean) => void;
    const onUpdateStatus = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    renderApplicantsModal({ onUpdateStatus });

    await user.click(screen.getAllByRole('button', { name: 'Прийняти' })[0]);

    const confirmDialog = screen.getByRole('dialog', { name: 'Прийняти кандидата' });
    const commentField = within(confirmDialog).getByLabelText(
      'Коментар для кандидата (необовʼязково)',
    );
    const confirmButton = within(confirmDialog).getByRole('button', { name: 'Прийняти' });
    const cancelButton = within(confirmDialog).getByRole('button', { name: 'Скасувати' });

    await user.type(commentField, 'Вітаємо!');
    await user.click(confirmButton);

    expect(commentField).toBeDisabled();
    expect(confirmButton).toBeDisabled();
    expect(cancelButton).toBeDisabled();

    resolveUpdate(true);

    expect(
      await screen.findByRole('dialog', { name: 'Кандидати на можливість (2)' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Прийняти кандидата' })).not.toBeInTheDocument();
  });

  it('should ignore stale pending completion after modal closes and reopens', async () => {
    const user = userEvent.setup();
    let resolveFirstUpdate!: (value: boolean) => void;
    const onUpdateStatus = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveFirstUpdate = resolve;
          }),
      )
      .mockResolvedValue(true);
    const props: ApplicantsModalProps = {
      open: true,
      onClose: vi.fn(),
      applications: mockApplications,
      loading: false,
      isError: false,
      onRetry: vi.fn(),
      onUpdateStatus,
    };
    const { rerender } = render(withLanguage(<ApplicantsModal {...props} />));

    await user.click(screen.getAllByRole('button', { name: 'Прийняти' })[0]);
    const firstDialog = screen.getByRole('dialog', { name: 'Прийняти кандидата' });

    await user.click(within(firstDialog).getByRole('button', { name: 'Прийняти' }));

    rerender(withLanguage(<ApplicantsModal {...props} open={false} />));
    rerender(withLanguage(<ApplicantsModal {...props} open />));

    await user.click(screen.getAllByRole('button', { name: 'Відхилити' })[0]);
    const secondDialog = screen.getByRole('dialog', { name: 'Відхилити кандидата' });
    const secondCommentField = within(secondDialog).getByLabelText(
      'Коментар для кандидата (необовʼязково)',
    );

    expect(secondCommentField).not.toBeDisabled();
    await user.type(secondCommentField, 'Новий коментар');

    await act(async () => {
      resolveFirstUpdate(true);
      await Promise.resolve();
    });

    expect(screen.getByRole('dialog', { name: 'Відхилити кандидата' })).toBeInTheDocument();
    expect(secondCommentField).toHaveValue('Новий коментар');
  });

  it('closes the confirm dialog when refreshed applications change reapplyCount or status after a failed update', async () => {
    const user = userEvent.setup();
    const onUpdateStatus = vi.fn().mockResolvedValue(false);
    const props: ApplicantsModalProps = {
      open: true,
      onClose: vi.fn(),
      applications: mockApplications,
      loading: false,
      isError: false,
      onRetry: vi.fn(),
      onUpdateStatus,
    };
    const { rerender } = render(withLanguage(<ApplicantsModal {...props} />));

    await user.click(screen.getAllByRole('button', { name: 'Прийняти' })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Прийняти кандидата' });
    const commentField = within(dialog).getByLabelText('Коментар для кандидата (необовʼязково)');

    await user.type(commentField, 'Коментар');
    await user.click(within(dialog).getByRole('button', { name: 'Прийняти' }));
    expect(screen.getByRole('dialog', { name: 'Прийняти кандидата' })).toBeInTheDocument();

    rerender(
      withLanguage(
        <ApplicantsModal
          {...props}
          applications={[
            { ...mockApplications[0], reapplyCount: (mockApplications[0].reapplyCount ?? 0) + 1 },
            ...mockApplications.slice(1),
          ]}
        />,
      ),
    );

    expect(screen.queryByRole('dialog', { name: 'Прийняти кандидата' })).not.toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Відхилити' })[0]);
    expect(screen.getByRole('dialog', { name: 'Відхилити кандидата' })).toBeInTheDocument();
    expect(screen.getByLabelText('Коментар для кандидата (необовʼязково)')).toHaveValue('');

    rerender(
      withLanguage(
        <ApplicantsModal
          {...props}
          applications={[
            { ...mockApplications[0], status: 'WITHDRAWN' },
            ...mockApplications.slice(1),
          ]}
        />,
      ),
    );

    expect(screen.queryByRole('dialog', { name: 'Відхилити кандидата' })).not.toBeInTheDocument();
  });

  it('closes the confirm dialog when the application is removed from the refreshed list, but keeps it during loading or error', async () => {
    const user = userEvent.setup();
    const props: ApplicantsModalProps = {
      open: true,
      onClose: vi.fn(),
      applications: mockApplications,
      loading: false,
      isError: false,
      onRetry: vi.fn(),
      onUpdateStatus: vi.fn().mockResolvedValue(false),
    };
    const { rerender } = render(withLanguage(<ApplicantsModal {...props} />));

    await user.click(screen.getAllByRole('button', { name: 'Прийняти' })[0]);
    expect(screen.getByRole('dialog', { name: 'Прийняти кандидата' })).toBeInTheDocument();

    rerender(withLanguage(<ApplicantsModal {...props} applications={[]} loading={true} />));
    expect(screen.getByRole('dialog', { name: 'Прийняти кандидата' })).toBeInTheDocument();

    rerender(withLanguage(<ApplicantsModal {...props} applications={[]} isError={true} />));
    expect(screen.getByRole('dialog', { name: 'Прийняти кандидата' })).toBeInTheDocument();

    rerender(withLanguage(<ApplicantsModal {...props} applications={mockApplications.slice(1)} />));
    expect(screen.queryByRole('dialog', { name: 'Прийняти кандидата' })).not.toBeInTheDocument();
  });
});
