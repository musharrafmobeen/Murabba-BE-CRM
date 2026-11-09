import { Controller, Param, Post, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../admin/admin.guard.js';
import { PostsService } from './posts.service.js';

@Controller('admin/posts')
@UseGuards(AdminGuard)
export class AdminPostsController {
  constructor(private readonly posts: PostsService) {}

  @Post('advertisers/:advertiserId/deactivate')
  deactivateAdvertiser(@Param('advertiserId') advertiserId: string) {
    return this.posts.deactivateByAdvertiser(advertiserId);
  }
}
