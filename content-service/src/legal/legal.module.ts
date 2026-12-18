import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminLegalController } from './admin-legal.controller.js';
import { LegalController } from './legal.controller.js';
import { LegalPage } from './legal-page.entity.js';
import { LegalService } from './legal.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([LegalPage])],
  controllers: [LegalController, AdminLegalController],
  providers: [LegalService],
})
export class LegalModule {}
