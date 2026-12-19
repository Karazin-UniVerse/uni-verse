import {
  RescheduleRequestStatus,
  RescheduleScope,
  SlotPreference,
  TeachingType,
  TimetableStatus,
} from '@universe/database';
import {
  RESCHEDULE_REQUEST_STATUS,
  RESCHEDULE_SCOPE,
  SLOT_PREFERENCE,
  TIMETABLE_ASSIGNMENT_TEACHING_TYPE,
  TIMETABLE_STATUS,
} from '@universe/core/constants/timetable';

describe('timetable contracts match the Prisma schema', () => {
  it('TimetableStatus enum matches TIMETABLE_STATUS', () => {
    expect(Object.values(TimetableStatus).sort()).toEqual(
      Object.values(TIMETABLE_STATUS).sort(),
    );
  });

  it('rescheduling scope and request status match the database enums', () => {
    expect(Object.values(RescheduleScope).sort()).toEqual(
      Object.values(RESCHEDULE_SCOPE).sort(),
    );
    expect(Object.values(RescheduleRequestStatus).sort()).toEqual(
      Object.values(RESCHEDULE_REQUEST_STATUS).sort(),
    );
  });

  it('TeachingType enum matches TIMETABLE_ASSIGNMENT_TEACHING_TYPE', () => {
    expect(Object.values(TeachingType).sort()).toEqual(
      Object.values(TIMETABLE_ASSIGNMENT_TEACHING_TYPE).sort(),
    );
  });

  it('SlotPreference enum matches SLOT_PREFERENCE', () => {
    expect(Object.values(SlotPreference).sort()).toEqual(
      Object.values(SLOT_PREFERENCE).sort(),
    );
  });
});
