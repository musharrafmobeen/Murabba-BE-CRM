import {
  Body,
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
import { CreateCommentDto, SetReactionDto } from './comments.dto.js';
import { CommentsService } from './comments.service.js';

@Controller('videos')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  /** Public list; optional JWT fills `myReaction`. */
  @Get(':videoId/comments')
  @UseGuards(OptionalJwtAuthGuard)
  list(
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Req() req: OptionalAuthRequest,
  ) {
    return this.comments.list(videoId, {
      limit,
      offset,
      viewerId: req.user?.id,
    });
  }

  @Post(':videoId/comments')
  @UseGuards(JwtAuthGuard)
  create(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.comments.create(user, videoId, dto);
  }

  @Delete(':videoId/comments/:commentId')
  @UseGuards(JwtAuthGuard)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ) {
    return this.comments.remove(user, videoId, commentId);
  }

  @Put(':videoId/comments/:commentId/reactions')
  @UseGuards(JwtAuthGuard)
  setReaction(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() dto: SetReactionDto,
  ) {
    return this.comments.setReaction(user, videoId, commentId, dto);
  }

  @Delete(':videoId/comments/:commentId/reactions')
  @UseGuards(JwtAuthGuard)
  clearReaction(
    @CurrentUser() user: AuthUser,
    @Param('videoId', ParseUUIDPipe) videoId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ) {
    return this.comments.clearReaction(user, videoId, commentId);
  }
}
