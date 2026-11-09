import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AdminGuard } from './admin.guard.js';
import { AdminUsersController } from './admin-users.controller.js';

@Module({
  imports: [UsersModule],
  controllers: [AdminUsersController],
  providers: [AdminGuard],
})
export class AdminModule {}
