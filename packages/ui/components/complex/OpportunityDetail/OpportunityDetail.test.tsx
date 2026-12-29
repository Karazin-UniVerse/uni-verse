import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { OpportunityDetail } from './OpportunityDetail';
import type { OpportunityDetailProps } from './OpportunityDetail.types';
import styles from './OpportunityDetail.module.scss';

describe('OpportunityDetail Component', () => {
  const defaultProps: OpportunityDetailProps = {
    onBack: vi.fn(),
    backText: 'Back to opportunities',
    title: 'Junior React Developer',
    descriptionTitle: 'Description',
    descriptionText: 'Exciting startup opportunity',
    contactLabel: 'Contact:',
    contactValue: 'hr@example.com',
    applyText: 'Apply now',
    applicationsClosedText: 'Applications closed by author',
    manageTitle: 'Manage Opportunity',
    deleteText: 'Delete draft',
  };

  it('should render details content with title, description, and contact info', () => {
    render(<OpportunityDetail {...defaultProps} />);

    expect(
      screen.getByRole('heading', { level: 3, name: 'Junior React Developer' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Exciting startup opportunity')).toBeInTheDocument();
    expect(screen.getByText('hr@example.com')).toBeInTheDocument();
  });

  it('should render active apply button for candidate when canApply is true', () => {
    const onOpenApply = vi.fn();

    render(
      <OpportunityDetail
        {...defaultProps}
        isOwner={false}
        canApply={true}
        acceptsApplications={true}
        onOpenApply={onOpenApply}
      />,
    );

    const applyBtn = screen.getByRole('button', { name: 'Apply now' });

    expect(applyBtn).toBeInTheDocument();
    expect(applyBtn).toBeEnabled();

    fireEvent.click(applyBtn);

    expect(onOpenApply).toHaveBeenCalledTimes(1);
  });

  it('should render disabled applications closed button when acceptsApplications is false', () => {
    render(
      <OpportunityDetail
        {...defaultProps}
        isOwner={false}
        canApply={false}
        acceptsApplications={false}
      />,
    );

    const closedBtn = screen.getByRole('button', { name: 'Applications closed by author' });

    expect(closedBtn).toBeInTheDocument();
    expect(closedBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Apply now' })).not.toBeInTheDocument();
  });

  it('should render author management panel with delete button when isOwner and canDelete are true', () => {
    const onDelete = vi.fn();

    render(
      <OpportunityDetail {...defaultProps} isOwner={true} canDelete={true} onDelete={onDelete} />,
    );

    expect(screen.getByText('Manage Opportunity')).toBeInTheDocument();

    const deleteBtn = screen.getByRole('button', { name: 'Delete draft' });

    expect(deleteBtn).toBeInTheDocument();

    fireEvent.click(deleteBtn);

    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('should render view applicants button in author panel when onOpenApplicants is provided', () => {
    const onOpenApplicants = vi.fn();

    render(
      <OpportunityDetail
        {...defaultProps}
        isOwner={true}
        onOpenApplicants={onOpenApplicants}
        viewApplicantsText="View applicants"
      />,
    );

    const applicantsBtn = screen.getByRole('button', { name: 'View applicants' });

    expect(applicantsBtn).toBeInTheDocument();

    fireEvent.click(applicantsBtn);

    expect(onOpenApplicants).toHaveBeenCalledTimes(1);
  });

  it('should not render phase select or accepts applications checkbox in management box', () => {
    render(<OpportunityDetail {...defaultProps} isOwner={true} />);

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('should apply wrapping paymentTag class to long payment details', () => {
    const longPaymentText =
      'Оплата: 15 000 грн за повністю завершений та задеплоєний проєкт без скорочень';

    render(
      <OpportunityDetail
        {...defaultProps}
        paymentTagText={longPaymentText}
        paymentTone="success"
      />,
    );

    expect(screen.getByText(longPaymentText)).toHaveClass(styles.paymentTag);
  });

  it('should render disabled button with applyDisabledText when candidate cannot reapply', () => {
    render(
      <OpportunityDetail
        {...defaultProps}
        isOwner={false}
        canApply={false}
        applyDisabledText="Reapply limit reached"
      />,
    );

    const disabledBtn = screen.getByRole('button', { name: 'Reapply limit reached' });

    expect(disabledBtn).toBeInTheDocument();
    expect(disabledBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Apply now' })).not.toBeInTheDocument();
  });

  it('should disable apply button when applyDisabled is true and render applyNotice only for candidates', () => {
    const onOpenApply = vi.fn();
    const { rerender } = render(
      <OpportunityDetail
        {...defaultProps}
        isOwner={false}
        canApply={true}
        applyDisabled={true}
        onOpenApply={onOpenApply}
        applyNotice={<div role="status">Check failed</div>}
      />,
    );

    const applyBtn = screen.getByRole('button', { name: 'Apply now' });

    expect(applyBtn).toBeDisabled();
    expect(applyBtn).toHaveAccessibleDescription('Check failed');
    fireEvent.click(applyBtn);
    expect(onOpenApply).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Check failed');

    rerender(
      <OpportunityDetail
        {...defaultProps}
        isOwner={true}
        applyNotice={<div role="status">Check failed</div>}
      />,
    );

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
