import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ROLE } from '@core/constants/roles';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { withLanguage } from '@uni-hub/utils/test-utils';
import { TimetableManagementView } from './TimetableManagementView';

vi.mock('@uni-hub/hooks/useCurrentUser', () => ({ useCurrentUser: vi.fn() }));

vi.mock('@uni-hub/components/timetable', () => ({
  TimetableManagement: () => <p>timetable-management</p>,
}));

describe('TimetableManagementView', () => {
  it('tells a signed-in non-admin that the page is for administrators', () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'teacher', roles: [ROLE.INSTRUCTOR] });

    render(withLanguage(<TimetableManagementView />));

    expect(screen.getByText('Керувати розкладом можуть лише адміністратори.')).toBeInTheDocument();
    expect(screen.queryByText('timetable-management')).not.toBeInTheDocument();
  });

  it('shows the management page to an admin', () => {
    vi.mocked(useCurrentUser).mockReturnValue({ userId: 'admin', roles: [ROLE.ADMIN] });

    render(withLanguage(<TimetableManagementView />));

    expect(screen.getByText('timetable-management')).toBeInTheDocument();
  });
});
