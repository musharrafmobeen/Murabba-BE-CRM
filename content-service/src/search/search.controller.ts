import { Controller, Get, Query } from '@nestjs/common';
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

  /** Videos for a property cityId (+ optional property type filter). */
  @Get('videos')
  videos(
    @Query('cityId') cityId?: string,
    @Query('type') type?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.search.videosByCity(cityId ?? '', type, limit, offset);
  }
}
