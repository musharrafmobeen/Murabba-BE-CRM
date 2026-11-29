import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { CreateVideoReportDto } from './reports.dto.js';
import { ReportsService } from './reports.service.js';

@Controller('videos')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Public category list for the report form (labels EN/AR). */
  @Get('report-categories')
  categories() {
    return this.reports.categories();
  }

  /**
   * My Reports — Settings → My Reports.
   * Static path must stay above :videoId routes.
   */
  @Get('reports/me')
  @UseGuards(JwtAuthGuard)
  myReports(
    @CurrentUser() user: AuthUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.reports.listMine(user, { limit, offset });
  }

  @Post(':videoId/reports')
  @UseGuards(JwtAuthGuard)
  create(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Body() dto: CreateVideoReportDto,
    @Req() req: Request,
  ) {
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined) ||
      req.ip ||
      null;
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent']
        : null;

    return this.reports.create(user, videoId, dto, { ip, userAgent });
  }
}
