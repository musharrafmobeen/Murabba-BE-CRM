import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { Post } from '../posts/post.entity.js';
import { SearchModule } from '../search/search.module.js';
import { LikesController } from './likes.controller.js';
import { LikesService } from './likes.service.js';
import { VideoLike } from './video-like.entity.js';

@Module({
  imports: [
    AuthModule,
    SearchModule,
    TypeOrmModule.forFeature([VideoLike, Post]),
  ],
  controllers: [LikesController],
  providers: [LikesService],
  exports: [LikesService],
})
export class LikesModule {}
