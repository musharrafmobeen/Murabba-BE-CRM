import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesModule } from '../cities/cities.module.js';
import { City } from '../cities/city.entity.js';
import { VideoComment } from '../comments/comment.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { PostTag } from '../tags/post-tag.entity.js';
import { TagsModule } from '../tags/tags.module.js';
import { CompositeVideoIndex } from './composite-video-index.js';
import { CompositeVideoStore } from './composite-video-store.js';
import { ElasticsearchVideoIndex } from './elasticsearch-video-index.js';
import { PostgresVideoIndex } from './postgres-video-index.js';
import { PostgresVideoStore } from './postgres-video-store.js';
import { EngagementSyncService } from './engagement-sync.service.js';
import { PublishSyncService } from './publish-sync.service.js';
import { ScyllaVideoStore } from './scylla-video-store.js';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';
import { VIDEO_INDEX } from './video-index.js';
import { VIDEO_STORE } from './video-store.js';

@Module({
  imports: [
    CitiesModule,
    TagsModule,
    TypeOrmModule.forFeature([
      Post,
      PostMedia,
      City,
      AuthUser,
      VideoLike,
      VideoComment,
      PostTag,
    ]),
  ],
  controllers: [SearchController],
  providers: [
    SearchService,
    PublishSyncService,
    EngagementSyncService,
    PostgresVideoIndex,
    ElasticsearchVideoIndex,
    PostgresVideoStore,
    ScyllaVideoStore,
    CompositeVideoIndex,
    CompositeVideoStore,
    { provide: VIDEO_INDEX, useExisting: CompositeVideoIndex },
    { provide: VIDEO_STORE, useExisting: CompositeVideoStore },
  ],
  exports: [
    PublishSyncService,
    EngagementSyncService,
    ScyllaVideoStore,
    VIDEO_INDEX,
    VIDEO_STORE,
  ],
})
export class SearchModule {}
