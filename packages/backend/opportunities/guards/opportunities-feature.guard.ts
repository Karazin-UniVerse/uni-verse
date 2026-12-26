import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_ENV_KEYS,
  OPPORTUNITIES_FEATURE_ENV_KEY,
} from '@universe/core/constants/features';
import { parseBoolean } from '@universe/core/utils/boolean';

@Injectable()
export class OpportunitiesFeatureGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(): boolean {
    const parsed =
      parseBoolean(
        this.configService.get<string>(OPPORTUNITIES_FEATURE_ENV_KEY),
      ) ??
      parseBoolean(
        this.configService.get<string>(
          FEATURE_ENV_KEYS.isOpportunitiesPlatformEnabled,
        ),
      );
    const isEnabled =
      parsed ?? DEFAULT_FEATURE_FLAGS.isOpportunitiesPlatformEnabled;

    if (!isEnabled) {
      throw new NotFoundException('Opportunities module is disabled');
    }

    return true;
  }
}
