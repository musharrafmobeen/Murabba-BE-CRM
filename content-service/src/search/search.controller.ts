import { Controller, Get, Param, Query } from '@nestjs/common';
import { SearchService } from './search.service.js';

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  /** Unified username + city search (guest + logged-in). */
  @Get()
  unified(
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.search.unified(q ?? '', limit, offset);
  }

  /** City autocomplete from standardized catalog. */
  @Get('cities')
  cities(@Query('q') q?: string, @Query('limit') limit?: string) {
    return this.search.citiesAutocomplete(q ?? '', limit);
  }

  /** Tag typeahead suggestions (EN/AR/slug). */
  @Get('tags')
  tags(@Query('q') q?: string, @Query('limit') limit?: string) {
    return this.search.tagsSuggest(q ?? '', limit);
  }

  /**
   * Listing feeds:
   * - q / cityId / purpose / tags / type / price / area / sort → filter search
   * - cityId may be used without purpose
   * - advertiserId only → keyed Scylla/Postgres
   */
  @Get('videos')
  videos(
    @Query('q') q?: string,
    @Query('cityId') cityId?: string,
    @Query('advertiserId') advertiserId?: string,
    @Query('type') type?: string,
    @Query('purpose') purpose?: string,
    @Query('tags') tags?: string,
    @Query('tagMode') tagMode?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('minArea') minArea?: string,
    @Query('maxArea') maxArea?: string,
    @Query('areaUnit') areaUnit?: string,
    @Query('sort') sort?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const tagList = (tags ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const wantsFilter =
      tagList.length > 0 ||
      Boolean(q?.trim()) ||
      Boolean(purpose?.trim()) ||
      Boolean(type?.trim()) ||
      Boolean(cityId?.trim()) ||
      Boolean(minPrice?.trim()) ||
      Boolean(maxPrice?.trim()) ||
      Boolean(minArea?.trim()) ||
      Boolean(maxArea?.trim()) ||
      Boolean(sort?.trim() && sort.trim().toLowerCase() !== 'newest');

    if (wantsFilter) {
      return this.search.videosFiltered({
        q,
        tags: tagList,
        tagMode,
        cityId,
        type,
        purpose,
        minPrice,
        maxPrice,
        minArea,
        maxArea,
        areaUnit,
        sort,
        limit,
        offset,
      });
    }

    if (advertiserId?.trim()) {
      return this.search.videosByAdvertiser(advertiserId, type, limit, offset);
    }
    return this.search.videosByCity('', type, limit, offset);
  }

  /** Single post/listing by id → Scylla/Postgres directly. */
  @Get('videos/:id')
  videoById(@Param('id') id: string) {
    return this.search.videoById(id);
  }
}
