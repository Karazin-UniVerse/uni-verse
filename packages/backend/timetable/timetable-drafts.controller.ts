import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  AdjustDraftSlotResponse,
  GenerateTimetableDraftResult,
  TimetableVersionResponse,
} from '@universe/core/types/timetable';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdjustDraftSlotDto, GenerateTimetableDto } from './dto';
import { TimetableGenerationService } from './timetable-generation.service';

@ApiTags('timetable')
@ApiBearerAuth()
@Controller('timetable')
export class TimetableDraftsController {
  constructor(private readonly generationService: TimetableGenerationService) {}

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Generate timetable draft candidates' })
  @ApiResponse({
    status: 201,
    type: Object,
    description: 'Generated timetable draft candidates',
  })
  @ApiResponse({ status: 400, description: 'Invalid generation request' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Plan or calendar not found' })
  @ApiResponse({ status: 409, description: 'Plan archived or concurrent edit' })
  @ApiResponse({ status: 429, description: 'Timetable generator is busy' })
  @Post('plans/:id/generate')
  generateTimetableDraft(
    @Param('id', ParseUUIDPipe) planId: string,
    @Body() dto: GenerateTimetableDto,
    @GetUser('sub') userId: string,
  ): Promise<GenerateTimetableDraftResult> {
    return this.generationService.generateTimetableDraft(planId, dto, userId);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Adjust a recurring draft timetable slot' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Updated draft version events and penalty score',
  })
  @ApiResponse({ status: 400, description: 'Invalid slot adjustment' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Draft version or slot not found' })
  @ApiResponse({ status: 409, description: 'Slot adjustment conflict' })
  @Patch('versions/:versionId/slots')
  adjustDraftSlot(
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body() dto: AdjustDraftSlotDto,
  ): Promise<AdjustDraftSlotResponse> {
    return this.generationService.adjustDraftSlot(versionId, dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Publish a timetable version' })
  @ApiResponse({
    status: 200,
    type: Object,
    description: 'Published timetable version',
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Timetable version not found' })
  @ApiResponse({
    status: 409,
    description: 'Conflicts or incomplete workload prevent publication',
  })
  @Post('versions/:id/publish')
  publishTimetableVersion(
    @Param('id', ParseUUIDPipe) versionId: string,
  ): Promise<TimetableVersionResponse> {
    return this.generationService.publishTimetableVersion(versionId);
  }
}
