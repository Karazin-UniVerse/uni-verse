import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
  AcademicGroupResponse,
  AcademicStreamResponse,
  CurriculumPlanResponse,
  SafeTeacherResponse,
  SemesterCalendarResponse,
} from '@universe/core/types/timetable';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  CreateAcademicGroupDto,
  CreateCurriculumPlanDto,
  CreateSemesterCalendarDto,
  GetSemesterCalendarQueryDto,
} from './dto';
import { TimetableCatalogService } from './timetable-catalog.service';

@ApiTags('timetable')
@ApiBearerAuth()
@Controller('timetable')
export class TimetableCatalogController {
  constructor(private readonly catalogService: TimetableCatalogService) {}

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create an academic group' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Academic group created',
  })
  @ApiResponse({ status: 400, description: 'Invalid group payload' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 409, description: 'Academic group already exists' })
  @Post('groups')
  createAcademicGroup(
    @Body() dto: CreateAcademicGroupDto,
  ): Promise<AcademicGroupResponse> {
    return this.catalogService.createAcademicGroup(dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.INSTRUCTOR, Role.MOODLE_STUDENT)
  @ApiOperation({ summary: 'List all academic groups' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Academic groups list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('groups')
  listAcademicGroups(): Promise<AcademicGroupResponse[]> {
    return this.catalogService.listAcademicGroups();
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.INSTRUCTOR, Role.MOODLE_STUDENT)
  @ApiOperation({ summary: 'List all lecture streams' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Academic streams list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('streams')
  listAcademicStreams(): Promise<AcademicStreamResponse[]> {
    return this.catalogService.listAcademicStreams();
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'List teachers available for assignments' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Instructors list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('teachers')
  listTeachers(): Promise<SafeTeacherResponse[]> {
    return this.catalogService.listTeachers();
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create a curriculum plan' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Curriculum plan created',
  })
  @ApiResponse({ status: 400, description: 'Invalid curriculum plan payload' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Post('curriculum-plans')
  createCurriculumPlan(
    @Body() dto: CreateCurriculumPlanDto,
  ): Promise<CurriculumPlanResponse> {
    return this.catalogService.createCurriculumPlan(dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'List active curriculum plans' })
  @ApiResponse({
    status: 200,
    type: [Object],
    description: 'Active curriculum plans list',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @Get('curriculum-plans')
  listCurriculumPlans(): Promise<CurriculumPlanResponse[]> {
    return this.catalogService.listCurriculumPlans();
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Get a curriculum plan by ID' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Curriculum plan with active assignments',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Curriculum plan not found' })
  @Get('curriculum-plans/:id')
  getCurriculumPlan(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CurriculumPlanResponse> {
    return this.catalogService.getCurriculumPlan(id);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Configure or upsert a semester calendar' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Semester calendar saved',
  })
  @ApiResponse({ status: 400, description: 'Invalid calendar payload' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({
    status: 409,
    description: 'Calendar change conflicts with published events',
  })
  @Post('calendar')
  configureSemesterCalendar(
    @Body() dto: CreateSemesterCalendarDto,
  ): Promise<SemesterCalendarResponse> {
    return this.catalogService.configureSemesterCalendar(dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Get a semester calendar' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Semester calendar',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Semester calendar not found' })
  @Get('calendar')
  getSemesterCalendar(
    @Query() query: GetSemesterCalendarQueryDto,
  ): Promise<SemesterCalendarResponse> {
    return this.catalogService.getSemesterCalendar(
      query.academicYear,
      query.semester,
    );
  }
}
