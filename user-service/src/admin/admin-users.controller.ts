import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { UsersService } from '../users/users.service.js';
import { AdminGuard } from './admin.guard.js';

class RestoreUserDto {
  @IsOptional()
  @IsString()
  username?: string;
}

@Controller('admin/users')
@UseGuards(AdminGuard)
export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  @Post(':id/restore')
  async restore(@Param('id') id: string, @Body() body: RestoreUserDto) {
    const user = await this.users.restore(id, { username: body.username });
    return {
      ok: true,
      status: user.status,
      user: this.users.toPublic(user),
    };
  }
}
