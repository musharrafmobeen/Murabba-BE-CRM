import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesModule } from '../cities/cities.module.js';
import { VideoComment } from '../comments/comment.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { FollowLink } from './follow-link.entity.js';
import { TimelineViewerContext } from './timeline-viewer-context.entity.js';
import { TimelineController } from './timeline.controller.js';
import { TimelineService } from './timeline.service.js';

@Module({
  imports: [
    AuthModule,
    CitiesModule,
    TypeOrmModule.forFeature([
      Post,
      PostMedia,
      FollowLink,
      TimelineViewerContext,
      VideoLike,
      VideoComment,
      AuthUser,
    ]),
  ],
  controllers: [TimelineController],
  providers: [TimelineService],
})
export class TimelineModule {}
