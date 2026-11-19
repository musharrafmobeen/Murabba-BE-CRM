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

  /**
   * Listing feeds by keyed Scylla/Postgres lookup (no OpenSearch):
   * - cityId → posts_by_city
   * - advertiserId → posts_by_advertiser
   * - type only → posts_by_property_type
   */
  @Get('videos')
  videos(
    @Query('cityId') cityId?: string,
    @Query('advertiserId') advertiserId?: string,
    @Query('type') type?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    if (cityId?.trim()) {
      return this.search.videosByCity(cityId, type, limit, offset);
    }
    if (advertiserId?.trim()) {
      return this.search.videosByAdvertiser(advertiserId, type, limit, offset);
    }
    if (type?.trim()) {
      return this.search.videosByPropertyType(type, limit, offset);
    }
    return this.search.videosByCity('', type, limit, offset);
  }

  /** Single post/listing by id → Scylla/Postgres directly. */
  @Get('videos/:id')
  videoById(@Param('id') id: string) {
    return this.search.videoById(id);
  }
}
