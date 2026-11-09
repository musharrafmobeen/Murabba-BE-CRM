import type { VideoDocument } from './video-document.js';

export const VIDEO_INDEX = Symbol('VIDEO_INDEX');

export type VideoSearchQuery = {
  cityId?: string;
  propertyType?: string;
  q?: string;
  limit: number;
  offset: number;
};

export interface VideoIndex {
  upsert(doc: VideoDocument): Promise<void>;
  remove(videoId: string): Promise<void>;
  search(query: VideoSearchQuery): Promise<{ items: VideoDocument[]; total: number }>;
}
