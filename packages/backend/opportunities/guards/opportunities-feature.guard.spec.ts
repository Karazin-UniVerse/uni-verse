import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { OPPORTUNITIES_FEATURE_ENV_KEY } from '@universe/core/constants/features';
import { OpportunitiesFeatureGuard } from './opportunities-feature.guard';

function createGuard(
  values: Record<string, string | undefined>,
): OpportunitiesFeatureGuard {
  const configService = {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;

  return new OpportunitiesFeatureGuard(configService);
}

describe('OpportunitiesFeatureGuard', () => {
  it('allows access by default when no feature env vars are configured', () => {
    const guard = createGuard({});

    expect(guard.canActivate()).toBe(true);
  });

  it('throws NotFoundException when FEATURE_OPPORTUNITIES is false', () => {
    const guard = createGuard({
      [OPPORTUNITIES_FEATURE_ENV_KEY]: 'false',
    });

    expect(() => guard.canActivate()).toThrow(NotFoundException);
  });

  it('falls back to NEXT_PUBLIC_FEATURE_OPPORTUNITIES when FEATURE_OPPORTUNITIES is unset or blank', () => {
    const guardUnset = createGuard({
      NEXT_PUBLIC_FEATURE_OPPORTUNITIES: 'false',
    });
    const guardBlank = createGuard({
      [OPPORTUNITIES_FEATURE_ENV_KEY]: '',
      NEXT_PUBLIC_FEATURE_OPPORTUNITIES: 'false',
    });

    expect(() => guardUnset.canActivate()).toThrow(NotFoundException);
    expect(() => guardBlank.canActivate()).toThrow(NotFoundException);
  });

  it('prefers FEATURE_OPPORTUNITIES over NEXT_PUBLIC_FEATURE_OPPORTUNITIES', () => {
    const guard = createGuard({
      [OPPORTUNITIES_FEATURE_ENV_KEY]: 'true',
      NEXT_PUBLIC_FEATURE_OPPORTUNITIES: 'false',
    });

    expect(guard.canActivate()).toBe(true);
  });
});
