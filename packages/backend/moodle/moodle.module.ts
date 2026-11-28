import { Module } from '@nestjs/common';
import { UserModule } from '../user/user.module';
import { MoodleCredentialsGuard } from './guards/moodle-credentials.guard';
import { MoodleClientService } from './moodle-client/moodle.client.service';
import { MoodleController } from './moodle.controller';
import { MoodleCoursesService } from './moodle-courses/moodle-courses.service';
import { MoodleGradesService } from './moodle-grades/moodle-grades.service';
import { MoodleAssignmentsService } from './moodle-assignments/moodle-assignments.service';
import { MoodleAssignmentsController } from './moodle-assignments/moodle-assignments.controller';
import { MoodleEventsService } from './moodle-events/moodle-events.service';
import { MoodleEventsController } from './moodle-events/moodle-events.controller';
import { MoodleNotificationsService } from './moodle-notifications/moodle-notifications.service';
import { MoodleNotificationsController } from './moodle-notifications/moodle-notifications.controller';
import { MoodleFilesService } from './moodle-files/moodle-files.service';
import { MoodleFilesController } from './moodle-files/moodle-files.controller';
import { MoodleStatisticsService } from './moodle-statistics/moodle-statistics.service';
import { MoodleStatisticsController } from './moodle-statistics/moodle-statistics.controller';
import { MoodleCourseContentsService } from './moodle-course-contents/moodle-course-contents.service';
import { MoodleCourseContentsController } from './moodle-course-contents/moodle-course-contents.controller';
import { MoodleProfileService } from './moodle-profile/moodle-profile.service';
import { MoodleProfileController } from './moodle-profile/moodle-profile.controller';

@Module({
  imports: [UserModule],
  controllers: [
    MoodleController,
    MoodleAssignmentsController,
    MoodleEventsController,
    MoodleNotificationsController,
    MoodleFilesController,
    MoodleStatisticsController,
    MoodleCourseContentsController,
    MoodleProfileController,
  ],
  providers: [
    MoodleClientService,
    MoodleCredentialsGuard,
    MoodleCoursesService,
    MoodleGradesService,
    MoodleAssignmentsService,
    MoodleEventsService,
    MoodleNotificationsService,
    MoodleFilesService,
    MoodleStatisticsService,
    MoodleCourseContentsService,
    MoodleProfileService,
  ],
  exports: [
    MoodleClientService,
    MoodleCoursesService,
    MoodleGradesService,
    MoodleAssignmentsService,
    MoodleEventsService,
    MoodleNotificationsService,
    MoodleFilesService,
    MoodleStatisticsService,
    MoodleCourseContentsService,
    MoodleProfileService,
  ],
})
export class MoodleModule {}
