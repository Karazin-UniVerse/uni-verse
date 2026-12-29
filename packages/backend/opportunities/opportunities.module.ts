import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { OpportunitiesService } from './opportunities.service';
import { OpportunitiesController } from './opportunities.controller';
import { OpportunitiesFeatureGuard } from './guards/opportunities-feature.guard';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [ConfigModule, PrismaModule, NotificationsModule],
  controllers: [OpportunitiesController],
  providers: [OpportunitiesService, OpportunitiesFeatureGuard],
  exports: [OpportunitiesService],
})
export class OpportunitiesModule {}
