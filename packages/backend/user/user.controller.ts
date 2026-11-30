import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  Put,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { User } from '@universe/database';
import { Role } from '@universe/database';
import * as bcrypt from 'bcrypt';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BCRYPT_SALT_ROUNDS } from '../constants/auth';
import { SetAcademicMembershipDto } from './set-academic-membership.dto';
import { CreateUserDto, SelfUpdateUserDto, UserResponseDto } from './user-dto';
import { UserService } from './user.service';

function toUserResponse(user: User): UserResponseDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roles: user.roles,
    moodleId: user.moodleId,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

@ApiTags('user')
@ApiBearerAuth()
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Get all users' })
  @ApiResponse({ status: 200, type: [UserResponseDto] })
  @Get()
  async getAllUsers(): Promise<UserResponseDto[]> {
    const users = await this.userService.getAllUsers();

    return users.map(toUserResponse);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create a new user' })
  @ApiBody({ type: CreateUserDto })
  @ApiResponse({ status: 201, type: UserResponseDto })
  @Post()
  async createUser(
    @Body() createUserDto: CreateUserDto,
  ): Promise<UserResponseDto> {
    if (createUserDto?.password) {
      createUserDto.password = await bcrypt.hash(
        createUserDto.password,
        BCRYPT_SALT_ROUNDS,
      );
    }

    const created = await this.userService.createUser(createUserDto);

    return toUserResponse(created);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Replace a student's timetable group and subgroup" })
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: SetAcademicMembershipDto })
  @ApiResponse({ status: 204 })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Put(':id/academic-membership')
  async setAcademicMembership(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() membership: SetAcademicMembershipDto,
  ): Promise<void> {
    await this.userService.setAcademicMembership(id, membership);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Delete user by id' })
  @ApiParam({ name: 'id', type: String })
  @ApiResponse({ status: 200, type: UserResponseDto })
  @Delete(':id')
  async deleteUser(@Param('id') id: string): Promise<UserResponseDto> {
    const deleted = await this.userService.deleteUser(id);

    return toUserResponse(deleted);
  }

  @ApiOperation({ summary: 'Update own user profile' })
  @ApiParam({ name: 'id', type: String })
  @ApiBody({ type: SelfUpdateUserDto })
  @ApiResponse({ status: 200, type: UserResponseDto })
  @Patch(':id')
  async updateUser(
    @GetUser('sub') currentUserId: string,
    @Param('id') id: string,
    @Body() updateUserDto: SelfUpdateUserDto,
  ): Promise<UserResponseDto> {
    const updated = await this.userService.updateOwnProfile(
      currentUserId,
      id,
      updateUserDto,
    );

    return toUserResponse(updated);
  }
}
