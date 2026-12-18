import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { HttpStatus } from '@nestjs/common';
import {
  OptionalJwtAuthGuard,
  type OptionalAuthRequest,
} from '../auth/optional-jwt-auth.guard.js';
import { AppError, ErrorCode } from '../common/errors.js';
import { DealService } from './deal.service.js';

/**
 * Deal button → poster contact (WhatsApp / city).
 * Guest → bilingual login required; logged-in → contact or unavailable.
 */
@Controller('videos')
export class DealController {
  constructor(private readonly deal: DealService) {}

  @Get(':videoId/deal')
  @UseGuards(OptionalJwtAuthGuard)
  forVideo(
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Req() req: OptionalAuthRequest,
  ) {
    if (!req.user) {
      throw new AppError(ErrorCode.DEAL_LOGIN_REQUIRED, HttpStatus.UNAUTHORIZED);
    }
    return this.deal.forVideo(videoId, req.user);
  }
}
