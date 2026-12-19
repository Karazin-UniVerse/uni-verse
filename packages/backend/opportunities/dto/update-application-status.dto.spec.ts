import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH } from '@universe/core/constants/opportunities';
import { ApplicationStatus } from '@universe/database';
import { UpdateApplicationStatusDto } from './update-application-status.dto';

describe('UpdateApplicationStatusDto reapplyCount', () => {
  it.each([0, 2])('should accept the reviewed count %j', (reapplyCount) => {
    const dto = plainToInstance(UpdateApplicationStatusDto, {
      status: ApplicationStatus.ACCEPTED,
      reapplyCount,
    });

    expect(validateSync(dto)).toEqual([]);
  });

  it.each([undefined, -1, 1.5, '1'])(
    'should reject a missing or invalid count %j',
    (reapplyCount) => {
      const dto = plainToInstance(UpdateApplicationStatusDto, {
        status: ApplicationStatus.ACCEPTED,
        reapplyCount,
      });

      expect(validateSync(dto)).toEqual([
        expect.objectContaining({ property: 'reapplyCount' }),
      ]);
    },
  );
});

describe('UpdateApplicationStatusDto comment', () => {
  it('should accept an optional comment up to OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH characters', () => {
    const dto = plainToInstance(UpdateApplicationStatusDto, {
      status: ApplicationStatus.ACCEPTED,
      reapplyCount: 0,
      comment: 'a'.repeat(OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH),
    });

    expect(validateSync(dto)).toEqual([]);
  });

  it('should reject a comment longer than OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH characters', () => {
    const dto = plainToInstance(UpdateApplicationStatusDto, {
      status: ApplicationStatus.REJECTED,
      reapplyCount: 0,
      comment: 'a'.repeat(OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH + 1),
    });

    expect(validateSync(dto)).toEqual([
      expect.objectContaining({ property: 'comment' }),
    ]);
  });
});
