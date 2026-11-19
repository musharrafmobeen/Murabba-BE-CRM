import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { AuthUser } from '../auth/auth-user.entity.js';
import { Post } from '../posts/post.entity.js';
import { SearchModule } from '../search/search.module.js';
import { CommentReaction } from './comment-reaction.entity.js';
import { VideoComment } from './comment.entity.js';
import { CommentsController } from './comments.controller.js';
import { CommentsService } from './comments.service.js';

@Module({
  imports: [
    AuthModule,
    SearchModule,
    TypeOrmModule.forFeature([VideoComment, CommentReaction, Post, AuthUser]),
  ],
  controllers: [CommentsController],
  providers: [CommentsService],
  exports: [CommentsService],
})
export class CommentsModule {}
