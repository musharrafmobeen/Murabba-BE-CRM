import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { AuthUser } from '../auth/auth-user.entity.js';
import { Post } from '../posts/post.entity.js';
import { DealClick } from './deal-click.entity.js';
import { DealController } from './deal.controller.js';
import { DealService } from './deal.service.js';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([Post, AuthUser, DealClick]),
  ],
  controllers: [DealController],
  providers: [DealService],
})
export class DealModule {}
