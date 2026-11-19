import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import {
  OptionalJwtAuthGuard,
  type OptionalAuthRequest,
} from '../auth/optional-jwt-auth.guard.js';
import { LikesService } from './likes.service.js';

@Controller('videos')
export class LikesController {
  constructor(private readonly likes: LikesService) {}

  /** Profile: liked videos for the current user. */
  @Get('liked')
  @UseGuards(JwtAuthGuard)
  listMine(
    @CurrentUser() user: AuthUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.likes.listMine(user, { limit, offset });
  }

  /** Public count; optional JWT fills `liked`. */
  @Get(':videoId/likes')
  @UseGuards(OptionalJwtAuthGuard)
  status(
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Req() req: OptionalAuthRequest,
  ) {
    return this.likes.status(videoId, req.user?.id);
  }

  @Post(':videoId/likes')
  @UseGuards(JwtAuthGuard)
  like(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
  ) {
    return this.likes.like(user, videoId);
  }

  @Delete(':videoId/likes')
  @UseGuards(JwtAuthGuard)
  unlike(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
  ) {
    return this.likes.unlike(user, videoId);
  }

  @Put(':videoId/likes/toggle')
  @UseGuards(JwtAuthGuard)
  toggle(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
  ) {
    return this.likes.toggle(user, videoId);
  }
}
