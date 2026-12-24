import { Controller, Get, Query } from '@nestjs/common';
import { MapService } from './map.service.js';

/**
 * Map-based video browsing: heat/clusters for the viewport + hotspot feed.
 * Guest OK — only public (PUBLISHED) listings with coordinates.
 */
@Controller('map')
export class MapController {
  constructor(private readonly map: MapService) {}

  /** Filter / copy metadata for the map UI. */
  @Get('filters')
  filters() {
    return this.map.filtersMeta();
  }

  /**
   * Live heat map of videos published in the past 24 hours.
   * Guest OK. No browse filters. Older videos drop off automatically.
   */
  @Get('activity')
  activity(
    @Query('minLat') minLat?: string,
    @Query('maxLat') maxLat?: string,
    @Query('minLng') minLng?: string,
    @Query('maxLng') maxLng?: string,
    @Query('precision') precision?: string,
  ) {
    return this.map.activity({
      minLat,
      maxLat,
      minLng,
      maxLng,
      precision,
    });
  }

  /**
   * GeoJSON FeatureCollection of hotspots in the visible bbox.
   * Duplicate pins at the same cluster cell are grouped; heatIndex is relative.
   * Cap: 500 hotspots.
   */
  @Get('hotspots')
  hotspots(
    @Query('minLat') minLat?: string,
    @Query('maxLat') maxLat?: string,
    @Query('minLng') minLng?: string,
    @Query('maxLng') maxLng?: string,
    @Query('purpose') purpose?: string,
    @Query('type') type?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('postedAfter') postedAfter?: string,
    @Query('postedBefore') postedBefore?: string,
    @Query('precision') precision?: string,
  ) {
    return this.map.hotspots({
      minLat,
      maxLat,
      minLng,
      maxLng,
      purpose,
      type,
      minPrice,
      maxPrice,
      postedAfter,
      postedBefore,
      precision,
    });
  }

  /**
   * Scrollable video feed for a hotspot (lat+lng) or a bbox.
   * Prefer lat+lng after tapping a hotspot; bbox for “videos in view”.
   */
  @Get('videos')
  videos(
    @Query('minLat') minLat?: string,
    @Query('maxLat') maxLat?: string,
    @Query('minLng') minLng?: string,
    @Query('maxLng') maxLng?: string,
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
    @Query('purpose') purpose?: string,
    @Query('type') type?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('postedAfter') postedAfter?: string,
    @Query('postedBefore') postedBefore?: string,
    @Query('precision') precision?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.map.videos({
      minLat,
      maxLat,
      minLng,
      maxLng,
      lat,
      lng,
      purpose,
      type,
      minPrice,
      maxPrice,
      postedAfter,
      postedBefore,
      precision,
      limit,
      offset,
    });
  }
}
