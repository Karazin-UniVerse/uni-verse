import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@universe/database';
import type {
  ReschedulePreviewResponse,
  RescheduleRequestPage,
  RescheduleRequestResponse,
} from '@universe/core/types/timetable';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ListRescheduleRequestsDto,
  RejectRescheduleRequestDto,
  RescheduleEventDto,
  RescheduleRequestDto,
} from './dto';
import { TimetableRescheduleRequestsService } from './timetable-reschedule-requests.service';
import { TimetableReschedulingService } from './timetable-rescheduling.service';

@ApiTags('timetable')
@ApiBearerAuth()
@Controller('timetable')
export class TimetableRescheduleRequestsController {
  constructor(
    private readonly requests: TimetableRescheduleRequestsService,
    private readonly rescheduling: TimetableReschedulingService,
  ) {}

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Directly reschedule published occurrences as administrator',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Applied rescheduling changes',
  })
  @ApiResponse({ status: 400, description: 'Invalid rescheduling request' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Timetable event not found' })
  @ApiResponse({ status: 409, description: 'Timetable conflict' })
  @Patch('events/:id/reschedule')
  reschedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RescheduleEventDto,
    @GetUser('sub') userId: string,
  ): Promise<ReschedulePreviewResponse> {
    return this.rescheduling.reschedule({ ...dto, eventId: id }, userId);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Preview an instructor request or administrator move',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Previewed rescheduling changes',
  })
  @ApiResponse({ status: 400, description: 'Invalid rescheduling proposal' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Timetable event not found' })
  @ApiResponse({ status: 409, description: 'Timetable conflict' })
  @Post('reschedule-preview')
  preview(
    @Body() dto: RescheduleRequestDto,
    @GetUser('sub') userId: string,
    @GetUser('roles') roles?: string[],
  ): Promise<ReschedulePreviewResponse> {
    return this.rescheduling.preview(
      dto,
      userId,
      roles?.includes(Role.ADMIN) ? Role.ADMIN : Role.INSTRUCTOR,
    );
  }

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR)
  @ApiOperation({ summary: 'Request rescheduling of own published classes' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Pending rescheduling request created',
  })
  @ApiResponse({ status: 400, description: 'Invalid rescheduling request' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Timetable event not found' })
  @ApiResponse({
    status: 409,
    description: 'Timetable conflict or a pending request already exists',
  })
  @Post('my/reschedule-requests')
  create(
    @Body() dto: RescheduleRequestDto,
    @GetUser('sub') userId: string,
  ): Promise<RescheduleRequestResponse> {
    return this.requests.create(userId, dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR)
  @ApiOperation({ summary: 'List own rescheduling requests' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Paginated list of instructor rescheduling requests',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('my/reschedule-requests')
  listMine(
    @Query() query: ListRescheduleRequestsDto,
    @GetUser('sub') userId: string,
  ): Promise<RescheduleRequestPage> {
    return this.requests.listMine(userId, query);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'List requests for dean review' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Paginated list of rescheduling requests',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('reschedule-requests')
  list(
    @Query() query: ListRescheduleRequestsDto,
  ): Promise<RescheduleRequestPage> {
    return this.requests.listForReview(query);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve and atomically apply a rescheduling request',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Approved rescheduling request',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Request not found' })
  @ApiResponse({ status: 409, description: 'Stale request or conflict' })
  @Post('reschedule-requests/:id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('sub') userId: string,
  ): Promise<RescheduleRequestResponse> {
    return this.requests.approve(id, userId);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reject a rescheduling request with an explanation',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Rejected rescheduling request',
  })
  @ApiResponse({ status: 400, description: 'Invalid rejection explanation' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Request not found' })
  @ApiResponse({ status: 409, description: 'Request already decided' })
  @Post('reschedule-requests/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRescheduleRequestDto,
    @GetUser('sub') userId: string,
  ): Promise<RescheduleRequestResponse> {
    return this.requests.reject(id, userId, dto.explanation);
  }
}
