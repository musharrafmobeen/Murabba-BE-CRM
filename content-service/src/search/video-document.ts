export type VideoDocument = {
  videoId: string;
  postId: string;
  cityId: string;
  cityNameEn: string;
  cityNameAr: string;
  district: string | null;
  propertyType: string | null;
  title: string;
  price: number | null;
  thumbnailUrl: string | null;
  advertiserId: string;
  advertiserUsername: string;
  status: 'PUBLISHED' | 'INACTIVE';
  publishedAt: string;
};
