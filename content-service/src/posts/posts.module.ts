import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { CitiesModule } from '../cities/cities.module.js';
import { SearchModule } from '../search/search.module.js';
import { AdminModule } from '../admin/admin.module.js';
import { TagsModule } from '../tags/tags.module.js';
import { LocalMediaStore } from './local-media.store.js';
import { PostFile } from './post-file.entity.js';
import { PostMedia } from './post-media.entity.js';
import { Post } from './post.entity.js';
import { AdminPostsController } from './admin-posts.controller.js';
import { PostsController } from './posts.controller.js';
import { PostsService } from './posts.service.js';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    CitiesModule,
    SearchModule,
    TagsModule,
    TypeOrmModule.forFeature([Post, PostMedia, PostFile]),
  ],
  controllers: [PostsController, AdminPostsController],
  providers: [PostsService, LocalMediaStore],
})
export class PostsModule {}
