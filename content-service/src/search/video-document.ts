export type VideoMediaItem = {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  url: string;
  sortOrder: number;
};

/** Feed/detail listing document (videoId === postId for Metr). */
export type VideoDocument = {
  videoId: string;
  postId: string;
  cityId: string;
  cityNameEn: string;
  cityNameAr: string;
  district: string | null;
  propertyType: string | null;
  title: string;
  description: string | null;
  price: number | null;
  areaSqm?: number | null;
  thumbnailUrl: string | null;
  advertiserId: string;
  advertiserUsername: string;
  status: 'PUBLISHED' | 'INACTIVE';
  publishedAt: string;
  media: VideoMediaItem[];
  /** Denormalized engagement (synced to Scylla posts_by_id). */
  likeCount?: number;
  commentCount?: number;
  viewCount?: number;
  /** Normalized tag slugs for search/filter. */
  tags?: string[];
};
