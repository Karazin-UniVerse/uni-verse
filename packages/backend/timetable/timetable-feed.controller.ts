import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  CalendarSubscriptionTokenResponse,
  IcsCalendarEvent,
} from '@universe/core/types/timetable';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { FeedTokenThrottlerGuard } from './guards/feed-token-throttler.guard';
import { ParseFeedTokenPipe } from './pipes/parse-feed-token.pipe';
import { TimetableFeedService } from './timetable-feed.service';

@ApiTags('timetable')
@Controller('timetable')
export class TimetableFeedController {
  constructor(private readonly feedService: TimetableFeedService) {}

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get current user schedule events for published timetable',
  })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Published schedule events for the current user',
  })
  @ApiResponse({ status: 404, description: 'User not found' })
  @Get('my/events')
  getMyScheduleEvents(
    @GetUser('sub') userId: string,
  ): Promise<IcsCalendarEvent[]> {
    return this.feedService.getMyScheduleEvents(userId);
  }

  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get or create a personal calendar subscription token',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Active calendar subscription token',
  })
  @Post('calendar/tokens')
  createSubscriptionToken(
    @GetUser('sub') userId: string,
  ): Promise<CalendarSubscriptionTokenResponse> {
    return this.feedService.createSubscriptionToken(userId);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Rotate personal calendar subscription token',
  })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Rotated calendar subscription token',
  })
  @Post('calendar/tokens/rotate')
  rotateSubscriptionToken(
    @GetUser('sub') userId: string,
  ): Promise<CalendarSubscriptionTokenResponse> {
    return this.feedService.rotateSubscriptionToken(userId);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Revoke all active personal calendar subscription tokens',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Number of revoked subscription tokens',
  })
  @Delete('calendar/tokens')
  revokeSubscriptionTokens(
    @GetUser('sub') userId: string,
  ): Promise<{ count: number }> {
    return this.feedService.revokeSubscriptionTokens(userId);
  }

  @Public()
  @UseGuards(FeedTokenThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @ApiOperation({ summary: 'Get calendar feed in ICS format' })
  @ApiResponse({
    status: 200,
    type: String,
    description: 'RFC 5545 iCalendar feed',
  })
  @ApiResponse({ status: 400, description: 'Invalid token format' })
  @ApiResponse({ status: 404, description: 'Token not found or inactive' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Disposition', 'inline; filename="universe-timetable.ics"')
  @Get('calendar/feed/:token')
  getCalendarFeed(
    @Param('token', ParseFeedTokenPipe) token: string,
  ): Promise<string> {
    return this.feedService.getIcsFeed(token);
  }
}
