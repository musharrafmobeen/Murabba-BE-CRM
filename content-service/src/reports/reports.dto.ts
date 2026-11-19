import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  REPORT_CATEGORIES,
  type ReportCategory,
} from './video-report.entity.js';
import { REPORT_MESSAGE_MAX } from './reports.constants.js';

export class CreateVideoReportDto {
  /** Validated in service for localized REPORT_CATEGORY_REQUIRED. */
  @IsOptional()
  @IsString()
  @IsIn(REPORT_CATEGORIES)
  category?: ReportCategory;

  /** Required when category is OTHER. */
  @IsOptional()
  @IsString()
  @MaxLength(REPORT_MESSAGE_MAX)
  message?: string;
}
