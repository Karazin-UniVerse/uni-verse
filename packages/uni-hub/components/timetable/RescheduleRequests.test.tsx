import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withLanguage, withQueryClient } from '@uni-hub/utils/test-utils';
import { RescheduleRequests } from './RescheduleRequests';

const api = vi.hoisted(() => ({
  listRescheduleRequests: vi.fn(),
  listMyRescheduleRequests: vi.fn(),
  approveRescheduleRequest: vi.fn(),
  rejectRescheduleRequest: vi.fn(),
}));

vi.mock('@uni-hub/services/api.timetable', () => ({ timetableApi: api }));
vi.mock('@uni-hub/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ userId: 'admin-1', roles: ['ADMIN'] }),
}));

const firstPage = {
  items: [
    {
      id: 'request-1',
      eventId: 'event-1',
      disciplineTitle: 'Calculus',
      requesterName: 'Teacher',
      scope: 'ONCE',
      status: 'PENDING',
      reason: 'Conference',
      changes: [
        {
          eventId: 'event-1',
          oldDate: '2027-10-04',
          oldPair: 1,
          newDate: '2027-10-05',
          newPair: 2,
        },
      ],
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('universe-lang', 'en');
  api.listRescheduleRequests.mockResolvedValue({ data: firstPage });
  api.approveRescheduleRequest.mockResolvedValue({ data: {} });
  api.rejectRescheduleRequest.mockResolvedValue({ data: {} });
});

it('shows proposal and requires an explanation before rejection', async () => {
  const user = userEvent.setup();

  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  expect(await screen.findByText('Calculus')).toBeInTheDocument();
  expect(api.listRescheduleRequests).toHaveBeenCalledWith({
    page: 1,
    pageSize: 20,
    status: 'PENDING',
  });
  expect(screen.getByText(/Oct 4, 2027, pair 1/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reject request' })).toBeDisabled();
  await user.type(screen.getByLabelText('Rejection explanation'), 'Target unavailable');
  await user.click(screen.getByRole('button', { name: 'Reject request' }));
  expect(api.rejectRescheduleRequest).toHaveBeenCalledWith('request-1', 'Target unavailable');
});

it('does not expose decision controls in the instructor view', async () => {
  api.listMyRescheduleRequests.mockImplementation(api.listRescheduleRequests);
  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin={false} />)));
  expect(await screen.findByText('Calculus')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve transfer' })).not.toBeInTheDocument();
  expect(api.listMyRescheduleRequests).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
});

it('keeps the previous-page button when the requested page turns out to be empty', async () => {
  const user = userEvent.setup();

  api.listRescheduleRequests
    .mockResolvedValueOnce({ data: { ...firstPage, total: 25 } })
    .mockResolvedValueOnce({ data: { items: [], total: 20, page: 2, pageSize: 20 } });

  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  expect(await screen.findByText('Calculus')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next requests' }));

  expect(await screen.findByText('No rescheduling requests')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous requests' })).toBeEnabled();
});

it('approves a request and refreshes the list', async () => {
  const user = userEvent.setup();

  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  await user.click(await screen.findByRole('button', { name: 'Approve transfer' }));

  expect(api.approveRescheduleRequest).toHaveBeenCalledWith('request-1');
  await waitFor(() => expect(api.listRescheduleRequests).toHaveBeenCalledTimes(2));
});

it('sends a trimmed rejection explanation', async () => {
  const user = userEvent.setup();

  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  await user.type(await screen.findByLabelText('Rejection explanation'), '  Busy room  ');
  await user.click(screen.getByRole('button', { name: 'Reject request' }));

  expect(api.rejectRescheduleRequest).toHaveBeenCalledWith('request-1', 'Busy room');
});

it('goes back a page after deciding the last request on a later page', async () => {
  const user = userEvent.setup();

  api.listRescheduleRequests.mockResolvedValue({ data: { ...firstPage, total: 21 } });
  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  await user.click(await screen.findByRole('button', { name: 'Next requests' }));
  expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Approve transfer' }));

  expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument();
});

it('shows a decision error separately and clears it when the explanation changes', async () => {
  const user = userEvent.setup();

  api.approveRescheduleRequest.mockRejectedValueOnce(new Error('Server error (HTTP 500)'));
  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  await user.click(await screen.findByRole('button', { name: 'Approve transfer' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the decision');
  expect(screen.queryByRole('button', { name: 'Retry loading requests' })).not.toBeInTheDocument();

  await user.type(screen.getByLabelText('Rejection explanation'), 'Updated');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not call a request decided when a conflict leaves it pending', async () => {
  const user = userEvent.setup();

  api.approveRescheduleRequest.mockRejectedValueOnce(
    new Error('Source events changed; submit a new request (HTTP 409)'),
  );
  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  await user.click(await screen.findByRole('button', { name: 'Approve transfer' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'already decided or the timetable has changed',
  );
  await waitFor(() => expect(api.listRescheduleRequests).toHaveBeenCalledTimes(2));
  expect(screen.getByText('Calculus')).toBeInTheDocument();
});

it('locks pagination while a decision is pending', async () => {
  const user = userEvent.setup();

  api.listRescheduleRequests.mockResolvedValue({ data: { ...firstPage, total: 25 } });
  api.approveRescheduleRequest.mockReturnValueOnce(new Promise(() => {}));
  render(withQueryClient(withLanguage(<RescheduleRequests isAdmin />)));
  await user.click(await screen.findByRole('button', { name: 'Approve transfer' }));

  expect(screen.getByRole('button', { name: 'Next requests' })).toBeDisabled();
});
