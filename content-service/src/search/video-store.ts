import type { VideoDocument } from './video-document.js';

export const VIDEO_STORE = Symbol('VIDEO_STORE');

export type StoreListOpts = {
  propertyType?: string;
  limit: number;
  offset: number;
};

export interface VideoStore {
  upsert(doc: VideoDocument): Promise<void>;
  remove(videoId: string): Promise<void>;
  getByIds(ids: string[]): Promise<VideoDocument[]>;
  listByCity(
    cityId: string,
    opts: StoreListOpts,
  ): Promise<{ items: VideoDocument[]; total: number }>;
  listByAdvertiser(
    advertiserId: string,
    opts: StoreListOpts,
  ): Promise<{ items: VideoDocument[]; total: number }>;
  listByPropertyType(
    propertyType: string,
    opts: { limit: number; offset: number },
  ): Promise<{ items: VideoDocument[]; total: number }>;
}
