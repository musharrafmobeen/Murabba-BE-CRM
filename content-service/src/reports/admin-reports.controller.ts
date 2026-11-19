import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../admin/admin.guard.js';
import { ReportsService } from './reports.service.js';

@Controller('admin/video-reports')
@UseGuards(AdminGuard)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  listOpen(
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.reports.listOpen({ limit, offset });
  }
}
