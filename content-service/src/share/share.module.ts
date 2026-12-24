import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { ShareController, SharePageController } from './share.controller.js';
import { ShareService } from './share.service.js';
import { VideoShare } from './video-share.entity.js';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([Post, PostMedia, VideoShare]),
  ],
  controllers: [ShareController, SharePageController],
  providers: [ShareService],
})
export class ShareModule {}
