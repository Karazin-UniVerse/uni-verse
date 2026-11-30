import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
  SemesterCalendarResponse,
  TeacherSlotPreference,
  TeacherUnavailabilityResponse,
} from '@universe/core/types/timetable';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ConfirmTeacherUnavailabilityDto,
  CreateTeacherUnavailabilityDto,
  SaveSlotPreferencesDto,
} from './dto';
import { TimetablePreferencesService } from './timetable-preferences.service';

@ApiTags('timetable')
@ApiBearerAuth()
@Controller('timetable')
export class TimetablePreferencesController {
  constructor(
    private readonly preferencesService: TimetablePreferencesService,
  ) {}

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR)
  @ApiOperation({ summary: 'List semesters for instructor preferences' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Semester calendars list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('my/slot-preferences/semesters')
  listPreferenceSemesters(
    @GetUser('sub') userId: string,
  ): Promise<SemesterCalendarResponse[]> {
    return this.preferencesService.listPreferenceSemesters(userId);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR)
  @ApiOperation({ summary: 'Read own semester slot preferences' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Teacher slot preferences',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Semester calendar not found' })
  @Get('my/slot-preferences/:semesterCalendarId')
  getMySlotPreferences(
    @GetUser('sub') userId: string,
    @Param('semesterCalendarId', ParseUUIDPipe) semesterCalendarId: string,
  ): Promise<TeacherSlotPreference[]> {
    return this.preferencesService.getMySlotPreferences(
      userId,
      semesterCalendarId,
    );
  }

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR)
  @ApiOperation({ summary: 'Replace own semester slot preferences' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Updated teacher slot preferences',
  })
  @ApiResponse({ status: 400, description: 'Invalid slot preferences' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Semester calendar not found' })
  @ApiResponse({ status: 409, description: 'Concurrent modification conflict' })
  @Put('my/slot-preferences/:semesterCalendarId')
  saveMySlotPreferences(
    @GetUser('sub') userId: string,
    @Param('semesterCalendarId', ParseUUIDPipe) semesterCalendarId: string,
    @Body() dto: SaveSlotPreferencesDto,
  ): Promise<TeacherSlotPreference[]> {
    return this.preferencesService.saveMySlotPreferences(
      userId,
      semesterCalendarId,
      dto,
    );
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "List every teacher's slot preferences for a semester",
  })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'All teachers slot preferences for semester',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Semester calendar not found' })
  @Get('semester-calendar/:semesterCalendarId/slot-preferences')
  listSemesterSlotPreferences(
    @Param('semesterCalendarId', ParseUUIDPipe) semesterCalendarId: string,
  ): Promise<TeacherSlotPreference[]> {
    return this.preferencesService.listSemesterSlotPreferences(
      semesterCalendarId,
    );
  }

  @UseGuards(RolesGuard)
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @ApiOperation({ summary: 'Request teacher unavailability' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Teacher unavailability request recorded',
  })
  @ApiResponse({ status: 400, description: 'Invalid unavailability payload' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Instructor not found' })
  @Post('teachers/:teacherId/unavailability')
  requestTeacherUnavailability(
    @Param('teacherId', ParseUUIDPipe) teacherId: string,
    @Body() dto: CreateTeacherUnavailabilityDto,
    @GetUser('sub') userId: string,
    @GetUser('roles') roles?: string[],
  ): Promise<TeacherUnavailabilityResponse> {
    return this.preferencesService.requestTeacherUnavailability({
      teacherId,
      dto,
      actorId: userId,
      roles,
    });
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Confirm teacher unavailability' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Confirmed or rejected teacher unavailability',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({
    status: 404,
    description: 'Teacher unavailability not found',
  })
  @Put('unavailability/:id/confirm')
  confirmTeacherUnavailability(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmTeacherUnavailabilityDto,
  ): Promise<TeacherUnavailabilityResponse> {
    return this.preferencesService.confirmTeacherUnavailability(id, dto);
  }
}
