import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserService } from '../../user/user.service';

@Injectable()
export class MoodleCredentialsGuard implements CanActivate {
  constructor(private readonly userService: UserService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const user = request.user as Record<string, unknown> | undefined;

    if (!user || typeof user.sub !== 'string' || !user.sub) {
      throw new UnauthorizedException('User identity is missing');
    }

    const foundUser = await this.userService.findById(user.sub);

    if (!foundUser) {
      throw new UnauthorizedException('User account not found');
    }

    if (!foundUser.token || !foundUser.moodleId) {
      throw new BadRequestException('Moodle account is not linked');
    }

    user.moodleToken = foundUser.token;
    user.moodleId = foundUser.moodleId;

    return true;
  }
}
