import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from '../admin/admin.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { SearchModule } from '../search/search.module.js';
import { AdminReportsController } from './admin-reports.controller.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { VideoReport } from './video-report.entity.js';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    SearchModule,
    TypeOrmModule.forFeature([VideoReport, Post, PostMedia]),
  ],
  controllers: [ReportsController, AdminReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
