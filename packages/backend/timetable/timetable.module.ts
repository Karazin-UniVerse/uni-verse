import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { RolesGuard } from '../auth/guards/roles.guard';
import { FEED_THROTTLE } from '../constants/timetable';
import { FeedTokenThrottlerGuard } from './guards/feed-token-throttler.guard';
import { TimetableAssignmentsController } from './timetable-assignments.controller';
import { TimetableAssignmentsService } from './timetable-assignments.service';
import { TimetableCatalogController } from './timetable-catalog.controller';
import { TimetableCatalogService } from './timetable-catalog.service';
import { TimetableDraftsController } from './timetable-drafts.controller';
import { TimetableFeedController } from './timetable-feed.controller';
import { TimetableFeedService } from './timetable-feed.service';
import { TimetableGenerationService } from './timetable-generation.service';
import { TimetablePreferencesController } from './timetable-preferences.controller';
import { TimetablePreferencesService } from './timetable-preferences.service';
import { TimetableRescheduleRequestsController } from './timetable-reschedule-requests.controller';
import { TimetableRescheduleRequestsService } from './timetable-reschedule-requests.service';
import { TimetableReschedulingService } from './timetable-rescheduling.service';
import { TimetableSolverService } from './timetable-solver';

@Module({
  imports: [ThrottlerModule.forRoot([FEED_THROTTLE])],
  controllers: [
    TimetableCatalogController,
    TimetableAssignmentsController,
    TimetablePreferencesController,
    TimetableDraftsController,
    TimetableFeedController,
    TimetableRescheduleRequestsController,
  ],
  providers: [
    RolesGuard,
    FeedTokenThrottlerGuard,
    TimetableSolverService,
    TimetableCatalogService,
    TimetableAssignmentsService,
    TimetablePreferencesService,
    TimetableGenerationService,
    TimetableFeedService,
    TimetableReschedulingService,
    TimetableRescheduleRequestsService,
  ],
})
export class TimetableModule {}
