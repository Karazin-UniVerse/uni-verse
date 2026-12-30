import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { OPPORTUNITY_AVAILABILITY } from '@core/constants/opportunity-availability';
import type { OpportunityApplication } from '@core/types/opportunities';
import { MyApplicationsTab, type MyApplicationsTabProps } from './MyApplicationsTab';
import { STORAGE_KEYS } from '@core/constants/storage';

const mockApplications: OpportunityApplication[] = [
  {
    id: 'app-sub-12345678',
    applicantName: 'Test Applicant',
    contactInfo: 'applicant@example.com',
    motivation: 'I am passionate about open source and React.',
    status: 'SUBMITTED',
    ownerComment: null,
    opportunityId: 'opp-1',
    opportunity: {
      id: 'opp-1',
      title: 'Frontend Intern',
      description: 'Exciting frontend internship with React.',
      ownerContactInfo: 'mentor@example.com',
      status: 'PUBLISHED',
      lifecycleState: 'ACTIVE',
      paymentType: 'PAID',
      paymentDetails: '300$ / month',
      ownerId: 'owner-1',
      owner: {
        id: 'owner-1',
        name: 'Alice Johnson',
        email: 'alice@example.com',
      },
      createdAt: '2026-10-01T10:00:00.000Z',
      updatedAt: '2026-10-01T10:00:00.000Z',
    },
    applicantId: 'user-1',
    createdAt: '2026-10-10T12:00:00.000Z',
    updatedAt: '2026-10-10T12:00:00.000Z',
  },
  {
    id: 'app-rev-23456789',
    applicantName: 'Test Applicant',
    contactInfo: 'applicant@example.com',
    motivation: null,
    status: 'UNDER_REVIEW',
    ownerComment: 'Reviewing your portfolio right now.',
    opportunityId: 'opp-2',
    opportunity: {
      id: 'opp-2',
      title: 'Backend Volunteer',
      description: 'Volunteer backend role.',
      ownerContactInfo: 'lead@example.com',
      status: 'PUBLISHED',
      lifecycleState: 'ACTIVE',
      paymentType: 'UNPAID',
      paymentDetails: null,
      ownerId: 'owner-2',
      owner: {
        id: 'owner-2',
        name: null,
        email: 'bob@example.com',
      },
      createdAt: '2026-10-02T10:00:00.000Z',
      updatedAt: '2026-10-02T10:00:00.000Z',
    },
    applicantId: 'user-1',
    createdAt: '2026-10-11T12:00:00.000Z',
    updatedAt: '2026-10-11T12:00:00.000Z',
  },
];

const renderMyApplicationsTab = (props: Partial<MyApplicationsTabProps> = {}) => {
  const defaultProps: MyApplicationsTabProps = {
    loading: false,
    isError: false,
    onRetry: vi.fn(),
    myApplications: mockApplications,
    onWithdraw: vi.fn(),
  };

  return {
    ...render(withLanguage(<MyApplicationsTab {...defaultProps} {...props} />)),
    props: { ...defaultProps, ...props },
  };
};

describe('MyApplicationsTab component', () => {
  beforeEach(() => {
    localStorage.setItem(STORAGE_KEYS.LANG, 'uk');
  });

  it.each(['', '   ', '@candidate'])(
    'should show applicant email and only a supplied alternative contact %j without opportunity owner contacts',
    (contactInfo) => {
      renderMyApplicationsTab({
        myApplications: [
          {
            ...mockApplications[0],
            applicant: { name: 'Test Applicant', email: 'candidate-profile@example.com' },
            contactInfo,
          },
        ],
      });

      expect(screen.getByText('candidate-profile@example.com')).toBeInTheDocument();
      expect(screen.queryByText('alice@example.com')).not.toBeInTheDocument();
      expect(screen.queryByText('mentor@example.com')).not.toBeInTheDocument();

      if (contactInfo.trim()) {
        expect(screen.getByText('@candidate')).toBeInTheDocument();
      } else {
        expect(screen.queryByTitle('Альтернативний контакт')).not.toBeInTheDocument();
      }
    },
  );

  it('should link the opportunity title to its details page', () => {
    renderMyApplicationsTab();

    expect(screen.getByRole('link', { name: 'Frontend Intern' })).toHaveAttribute(
      'href',
      '/opportunities/opp-1',
    );
  });

  it('should render list of user applications with opportunity title and status badge', () => {
    renderMyApplicationsTab();

    expect(screen.getByRole('heading', { level: 3, name: 'Frontend Intern' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Backend Volunteer' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Надіслано')).toBeInTheDocument();
    expect(screen.getByText('На розгляді')).toBeInTheDocument();
    expect(screen.getByText('app-sub-')).toBeInTheDocument();
    expect(screen.getByText('app-rev-')).toBeInTheDocument();
    expect(screen.getAllByText(/Подано/i)).toHaveLength(2);
  });

  it('should render motivation, applicant contacts, and owner feedback without owner details or compensation', () => {
    renderMyApplicationsTab();

    expect(screen.queryByText('Alice Johnson')).not.toBeInTheDocument();
    expect(screen.queryByText('alice@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('mentor@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('Оплачувана (300$ / month)')).not.toBeInTheDocument();
    expect(screen.getByText('Ваш супровідний лист / мотивація:')).toBeInTheDocument();
    expect(screen.getByText('I am passionate about open source and React.')).toBeInTheDocument();
    expect(screen.getAllByText('applicant@example.com')).toHaveLength(2);

    expect(screen.queryByText('bob@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('lead@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('Практика')).not.toBeInTheDocument();
    expect(screen.getByText(/Відповідь автора пропозиції:/i)).toBeInTheDocument();
    expect(screen.getByText('Reviewing your portfolio right now.')).toBeInTheDocument();
  });

  it('shows the last published title and notice for an unavailable opportunity without compensation', () => {
    renderMyApplicationsTab({
      myApplications: [
        {
          ...mockApplications[0],
          opportunity: {
            id: 'opp-1',
            title: 'Last published title',
            availability: OPPORTUNITY_AVAILABILITY.TEMPORARY,
            paymentType: 'PAID',
          },
        },
      ],
    });

    expect(screen.queryByRole('link', { name: 'Last published title' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Last published title' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Тимчасово недоступна');
    expect(screen.queryByText('Оплачувана')).not.toBeInTheDocument();
    expect(screen.queryByText('mentor@example.com')).not.toBeInTheDocument();
  });

  it('should render fallback default title when opportunity title is not provided', () => {
    const appWithoutTitle: OpportunityApplication = {
      ...mockApplications[0],
      id: 'app-no-title-1',
      opportunity: undefined,
    };

    renderMyApplicationsTab({ myApplications: [appWithoutTitle] });

    expect(
      screen.getByRole('heading', { level: 3, name: 'Проектна можливість' }),
    ).toBeInTheDocument();
  });

  it('should render withdraw button and call onWithdraw when clicked for eligible statuses', async () => {
    const user = userEvent.setup();
    const onWithdraw = vi.fn();

    renderMyApplicationsTab({ onWithdraw });

    const withdrawButtons = screen.getAllByRole('button', { name: /відкликати відгук/i });

    expect(withdrawButtons).toHaveLength(2);

    await user.click(withdrawButtons[0]);

    expect(onWithdraw).toHaveBeenCalledTimes(1);
    expect(onWithdraw).toHaveBeenCalledWith('app-sub-12345678');

    await user.click(withdrawButtons[1]);

    expect(onWithdraw).toHaveBeenCalledTimes(2);
    expect(onWithdraw).toHaveBeenCalledWith('app-rev-23456789');
  });

  it('should render withdraw button for an ACCEPTED application', async () => {
    const user = userEvent.setup();
    const onWithdraw = vi.fn();

    renderMyApplicationsTab({
      onWithdraw,
      myApplications: [{ ...mockApplications[0], id: 'app-acc-11111111', status: 'ACCEPTED' }],
    });

    await user.click(screen.getByRole('button', { name: /відкликати відгук/i }));

    expect(onWithdraw).toHaveBeenCalledWith('app-acc-11111111');
  });

  it('should not render withdraw button when application status is terminal (REJECTED, WITHDRAWN)', () => {
    const terminalApplications: OpportunityApplication[] = [
      {
        ...mockApplications[0],
        id: 'app-rej-22222222',
        status: 'REJECTED',
      },
      {
        ...mockApplications[0],
        id: 'app-wit-33333333',
        status: 'WITHDRAWN',
      },
    ];

    renderMyApplicationsTab({ myApplications: terminalApplications });

    expect(screen.queryByRole('button', { name: /відкликати відгук/i })).not.toBeInTheDocument();
    expect(screen.getByText('Організатор відхилив відгук')).toBeInTheDocument();
    expect(screen.getByText('Ви відкликали цей відгук')).toBeInTheDocument();
  });

  it.each(['REJECTED', 'WITHDRAWN'] as const)(
    'explains the re-apply limit for %s applications',
    (status) => {
      const maxedOutApplication: OpportunityApplication = {
        ...mockApplications[0],
        id: 'app-max-33333333',
        status,
        reapplyCount: 3,
      };

      renderMyApplicationsTab({ myApplications: [maxedOutApplication] });

      expect(
        screen.getByText(
          'Ви вже подавали відгук на цю можливість повторно максимальну кількість разів (3).',
        ),
      ).toBeInTheDocument();
    },
  );

  it('hides the redundant withdrawn notice when a withdrawn application reached the reapply limit', () => {
    renderMyApplicationsTab({
      myApplications: [
        {
          ...mockApplications[0],
          id: 'app-max-withdrawn',
          status: 'WITHDRAWN',
          reapplyCount: 3,
        },
      ],
    });

    expect(
      screen.getByText(
        'Ви вже подавали відгук на цю можливість повторно максимальну кількість разів (3).',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ви відкликали цей відгук')).not.toBeInTheDocument();
  });

  it.each(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED'] as const)(
    'hides the withdraw button and explains the withdrawal limit for %s applications at the limit',
    (status) => {
      renderMyApplicationsTab({
        myApplications: [{ ...mockApplications[0], status, reapplyCount: 3 }],
      });

      expect(screen.queryByRole('button', { name: /відкликати відгук/i })).not.toBeInTheDocument();
      expect(
        screen.getByText(
          'Після 3 повторних подань відгуку на цю можливість відкликання недоступне.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/повторно максимальну кількість/)).not.toBeInTheDocument();
    },
  );

  it('should keep the withdraw button for active applications below the limit', () => {
    renderMyApplicationsTab({
      myApplications: [{ ...mockApplications[0], status: 'SUBMITTED', reapplyCount: 2 }],
    });

    expect(screen.getByRole('button', { name: /відкликати відгук/i })).toBeInTheDocument();
    expect(screen.queryByText(/відкликання недоступне/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/максимальну кількість разів/)).not.toBeInTheDocument();
  });

  it('should render empty state when myApplications is empty', () => {
    renderMyApplicationsTab({ myApplications: [] });

    expect(screen.getByText('Ви ще не відгукувалися на жодну можливість')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /відкликати відгук/i })).not.toBeInTheDocument();
  });

  it('should render loading state when loading is true', () => {
    renderMyApplicationsTab({ loading: true });

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(
      screen.queryByText('Ви ще не відгукувалися на жодну можливість'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });
});
