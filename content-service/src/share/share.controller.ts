import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  OptionalJwtAuthGuard,
  type OptionalAuthRequest,
} from '../auth/optional-jwt-auth.guard.js';
import { ShareVideoDto } from './share.dto.js';
import { ShareService } from './share.service.js';

/**
 * Share a published video: unique link, preview metadata, share count.
 * Guests and logged-in users may share.
 */
@Controller('videos')
export class ShareController {
  constructor(private readonly shares: ShareService) {}

  @Get(':videoId/share')
  @UseGuards(OptionalJwtAuthGuard)
  payload(@Param('videoId', ParseUUIDPipe) videoId: string) {
    return this.shares.payload(videoId);
  }

  @Post(':videoId/share')
  @UseGuards(OptionalJwtAuthGuard)
  record(
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Req() req: OptionalAuthRequest,
    @Headers('x-device-id') deviceHeader: string | undefined,
    @Query('deviceId') deviceQuery: string | undefined,
    @Body() dto: ShareVideoDto,
  ) {
    return this.shares.record(videoId, {
      user: req.user,
      deviceId: dto?.deviceId || deviceQuery || deviceHeader,
    });
  }
}

/** Web fallback for shared links: `/video/:videoId`. */
@Controller('video')
export class SharePageController {
  constructor(private readonly shares: ShareService) {}

  @Get(':videoId')
  @Header('Content-Type', 'text/html; charset=utf-8')
  page(@Param('videoId', ParseUUIDPipe) videoId: string) {
    return this.shares.pageHtml(videoId);
  }
}
