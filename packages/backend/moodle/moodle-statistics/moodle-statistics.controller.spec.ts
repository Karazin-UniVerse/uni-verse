import { Test, TestingModule } from '@nestjs/testing';
import { UserService } from '../../user/user.service';
import { MoodleStatisticsController } from './moodle-statistics.controller';
import { MoodleStatisticsService } from './moodle-statistics.service';

describe('MoodleStatisticsController', () => {
  let controller: MoodleStatisticsController;

  const MOCK_SERVICE = {
    getStatistics: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MoodleStatisticsController],
      providers: [
        {
          provide: UserService,
          useValue: { findById: jest.fn() },
        },
        { provide: MoodleStatisticsService, useValue: MOCK_SERVICE },
      ],
    }).compile();

    controller = module.get<MoodleStatisticsController>(
      MoodleStatisticsController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
