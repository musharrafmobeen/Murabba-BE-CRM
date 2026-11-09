import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesModule } from '../cities/cities.module.js';
import { City } from '../cities/city.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { CompositeVideoIndex } from './composite-video-index.js';
import { CompositeVideoStore } from './composite-video-store.js';
import { ElasticsearchVideoIndex } from './elasticsearch-video-index.js';
import { PostgresVideoIndex } from './postgres-video-index.js';
import { PostgresVideoStore } from './postgres-video-store.js';
import { PublishSyncService } from './publish-sync.service.js';
import { ScyllaVideoStore } from './scylla-video-store.js';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';
import { VIDEO_INDEX } from './video-index.js';
import { VIDEO_STORE } from './video-store.js';

@Module({
  imports: [
    CitiesModule,
    TypeOrmModule.forFeature([Post, PostMedia, City, AuthUser]),
  ],
  controllers: [SearchController],
  providers: [
    SearchService,
    PublishSyncService,
    PostgresVideoIndex,
    ElasticsearchVideoIndex,
    PostgresVideoStore,
    ScyllaVideoStore,
    CompositeVideoIndex,
    CompositeVideoStore,
    { provide: VIDEO_INDEX, useExisting: CompositeVideoIndex },
    { provide: VIDEO_STORE, useExisting: CompositeVideoStore },
  ],
  exports: [PublishSyncService, VIDEO_INDEX, VIDEO_STORE],
})
export class SearchModule {}
