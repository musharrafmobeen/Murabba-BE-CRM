import type { VideoDocument } from './video-document.js';

export const VIDEO_STORE = Symbol('VIDEO_STORE');

export interface VideoStore {
  upsert(doc: VideoDocument): Promise<void>;
  remove(videoId: string): Promise<void>;
  getByIds(ids: string[]): Promise<VideoDocument[]>;
  listByCity(
    cityId: string,
    opts: { propertyType?: string; limit: number; offset: number },
  ): Promise<{ items: VideoDocument[]; total: number }>;
}
