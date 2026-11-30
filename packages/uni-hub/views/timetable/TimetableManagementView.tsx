'use client';

import React from 'react';
import { ROLE } from '@core/constants/roles';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { TimetableManagement } from '@uni-hub/components/timetable';

export const TimetableManagementView: React.FC = (): React.JSX.Element | null => {
  const { roles } = useCurrentUser();

  if (!roles.includes(ROLE.ADMIN)) {
    return null;
  }

  return <TimetableManagement />;
};
