import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { SetPostTagsDto } from '../tags/tags.dto.js';
import { UpdatePostDto, ValidateLicenseDto } from './posts.dto.js';
import { PostsService } from './posts.service.js';
import { FILE_MAX_BYTES, VIDEO_MAX_BYTES } from './posts.constants.js';

@Controller('posts')
@UseGuards(JwtAuthGuard)
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser) {
    return this.posts.create(user);
  }

  @Get('me')
  listMine(@CurrentUser() user: AuthUser) {
    return this.posts.listMine(user);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.posts.get(user, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePostDto,
  ) {
    return this.posts.update(user, id, dto);
  }

  /** Replace tags on a draft post (typeahead labels or slugs). */
  @Patch(':id/tags')
  setTags(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetPostTagsDto,
  ) {
    return this.posts.setTags(user, id, dto.tags ?? []);
  }

  @Post(':id/license/validate')
  validateLicense(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ValidateLicenseDto,
  ) {
    return this.posts.validateLicense(user, id, dto);
  }

  @Post(':id/media')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: VIDEO_MAX_BYTES },
    }),
  )
  addMedia(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.posts.addMedia(user, id, file);
  }

  @Delete(':id/media/:mediaId')
  removeMedia(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('mediaId', ParseUUIDPipe) mediaId: string,
  ) {
    return this.posts.removeMedia(user, id, mediaId);
  }

  @Post(':id/files')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: FILE_MAX_BYTES },
    }),
  )
  addFile(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.posts.addFile(user, id, file);
  }

  @Delete(':id/files/:fileId')
  removeFile(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.posts.removeFile(user, id, fileId);
  }

  @Post(':id/publish')
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.posts.publish(user, id);
  }
}
