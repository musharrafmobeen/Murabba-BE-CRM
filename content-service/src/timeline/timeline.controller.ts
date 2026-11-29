import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import {
  OptionalJwtAuthGuard,
  type OptionalAuthRequest,
} from '../auth/optional-jwt-auth.guard.js';
import { TimelineService } from './timeline.service.js';

/**
 * TikTok-style vertical timeline + Rent/Buy filters.
 * FE: autoplay / swipe / filter modal; BE: Public + Following batches.
 */
@Controller('timeline')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  /** Filter modal options (purpose, property types) — guest OK. */
  @Get('filters')
  filters() {
    return this.timeline.filtersMeta();
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  feed(
    @Req() req: OptionalAuthRequest,
    @Query('tab') tab?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('cityId') cityId?: string,
    @Query('q') q?: string,
    @Query('exclude') exclude?: string,
    @Query('showAll') showAll?: string,
    @Query('purpose') purpose?: string,
    @Query('type') type?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
  ) {
    return this.timeline.feed(req.user, {
      tab,
      limit,
      offset,
      cityId,
      q,
      exclude,
      showAll,
      purpose,
      type,
      minPrice,
      maxPrice,
    });
  }

  @Get('public')
  @UseGuards(OptionalJwtAuthGuard)
  publicFeed(
    @Req() req: OptionalAuthRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('cityId') cityId?: string,
    @Query('q') q?: string,
    @Query('exclude') exclude?: string,
    @Query('showAll') showAll?: string,
    @Query('purpose') purpose?: string,
    @Query('type') type?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
  ) {
    return this.timeline.feed(req.user, {
      tab: 'public',
      limit,
      offset,
      cityId,
      q,
      exclude,
      showAll,
      purpose,
      type,
      minPrice,
      maxPrice,
    });
  }

  @Get('following')
  @UseGuards(OptionalJwtAuthGuard)
  followingFeed(
    @Req() req: OptionalAuthRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('exclude') exclude?: string,
    @Query('showAll') showAll?: string,
    @Query('purpose') purpose?: string,
    @Query('type') type?: string,
    @Query('cityId') cityId?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
  ) {
    return this.timeline.feed(req.user, {
      tab: 'following',
      limit,
      offset,
      exclude,
      showAll,
      purpose,
      type,
      cityId,
      minPrice,
      maxPrice,
    });
  }
}
