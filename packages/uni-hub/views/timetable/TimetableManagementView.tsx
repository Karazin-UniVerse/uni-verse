'use client';

import React from 'react';
import { Empty } from '@una';
import { ROLE } from '@core/constants/roles';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { TimetableManagement } from '@uni-hub/components/timetable';

export const TimetableManagementView: React.FC = (): React.JSX.Element | null => {
  const { userId, roles } = useCurrentUser();
  const { formatMessage } = useLanguage();

  // No session yet: wait instead of flashing the no-access message.
  if (!userId) {
    return null;
  }

  if (!roles.includes(ROLE.ADMIN)) {
    return <Empty description={formatMessage('timetable.noAccess')} />;
  }

  return <TimetableManagement />;
};
