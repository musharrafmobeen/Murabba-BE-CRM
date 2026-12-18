import type { VideoDocument } from './video-document.js';

export const VIDEO_INDEX = Symbol('VIDEO_INDEX');

export type VideoSort = 'newest' | 'liked' | 'viewed';
export type TagMode = 'ANY' | 'ALL';

export type VideoSearchQuery = {
  cityId?: string;
  propertyType?: string;
  /** RENT | BUY — maps to post.adType */
  purpose?: 'RENT' | 'BUY';
  q?: string;
  /** Normalized tag slugs. */
  tags?: string[];
  tagMode?: TagMode;
  minPrice?: number;
  maxPrice?: number;
  minAreaSqm?: number;
  maxAreaSqm?: number;
  sort?: VideoSort;
  limit: number;
  offset: number;
};

/** Write side; reads go through SearchService (OpenSearch ids or Postgres). */
export interface VideoIndex {
  upsert(doc: VideoDocument): Promise<void>;
  remove(videoId: string): Promise<void>;
}
