import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
  ArchiveTeachingAssignmentResponse,
  TeachingAssignmentResponse,
} from '@universe/core/types/timetable';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  CreateTeachingAssignmentDto,
  ListTeachingAssignmentsQueryDto,
  UpdateMeetingUrlDto,
  UpdateTeachingAssignmentDto,
} from './dto';
import { TimetableAssignmentsService } from './timetable-assignments.service';

@ApiTags('timetable')
@ApiBearerAuth()
@Controller('timetable')
export class TimetableAssignmentsController {
  constructor(
    private readonly assignmentsService: TimetableAssignmentsService,
  ) {}

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create a teaching assignment' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Teaching assignment created',
  })
  @ApiResponse({ status: 400, description: 'Invalid assignment payload' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 409, description: 'Curriculum plan is archived' })
  @Post('assignments')
  createTeachingAssignment(
    @Body() dto: CreateTeachingAssignmentDto,
  ): Promise<TeachingAssignmentResponse> {
    return this.assignmentsService.createTeachingAssignment(dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Update a teaching assignment' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Teaching assignment updated',
  })
  @ApiResponse({ status: 400, description: 'Invalid assignment update' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Teaching assignment not found' })
  @ApiResponse({ status: 409, description: 'Published schedule conflict' })
  @Put('assignments/:id')
  updateTeachingAssignment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTeachingAssignmentDto,
  ): Promise<TeachingAssignmentResponse> {
    return this.assignmentsService.updateTeachingAssignment(id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Archive a teaching assignment without removing scheduled events',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description:
      'Archived count; 0 when the id is missing or already archived (idempotent)',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Delete('assignments/:id')
  deleteTeachingAssignment(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ArchiveTeachingAssignmentResponse> {
    return this.assignmentsService.deleteTeachingAssignment(id);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'List teaching assignments for a curriculum plan' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Teaching assignments list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('assignments')
  listTeachingAssignments(
    @Query() query: ListTeachingAssignmentsQueryDto,
  ): Promise<TeachingAssignmentResponse[]> {
    return this.assignmentsService.listTeachingAssignments(
      query.curriculumPlanId,
    );
  }

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR)
  @ApiOperation({
    summary: 'List teaching assignments for the current teacher',
  })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Teacher assignments list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('my/assignments')
  listMyTeachingAssignments(
    @GetUser('sub') userId: string,
  ): Promise<TeachingAssignmentResponse[]> {
    return this.assignmentsService.listTeacherAssignments(userId);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @ApiOperation({
    summary: 'Update meeting URL for a teaching assignment, archived included',
  })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Updated teaching assignment',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Teaching assignment not found' })
  @Put('assignments/:id/meeting-url')
  updateMeetingUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMeetingUrlDto,
    @GetUser('sub') userId: string,
    @GetUser('roles') roles?: string[],
  ): Promise<TeachingAssignmentResponse> {
    return this.assignmentsService.updateMeetingUrl({
      assignmentId: id,
      meetingUrl: dto.meetingUrl,
      userId,
      roles,
    });
  }
}
