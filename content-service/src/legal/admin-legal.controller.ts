import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../admin/admin.guard.js';
import { CreateLegalDto, UpdateLegalDto } from './legal.dto.js';
import { LegalService } from './legal.service.js';

@Controller('admin/legal')
@UseGuards(AdminGuard)
export class AdminLegalController {
  constructor(private readonly legal: LegalService) {}

  @Get()
  list() {
    return this.legal.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.legal.getById(id);
  }

  @Post()
  create(@Body() dto: CreateLegalDto) {
    return this.legal.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLegalDto,
  ) {
    return this.legal.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.legal.remove(id);
  }
}
