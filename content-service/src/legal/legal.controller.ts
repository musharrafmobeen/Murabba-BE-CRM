import { Controller, Get } from '@nestjs/common';
import { LegalService } from './legal.service.js';

/** Guest-accessible Terms & Privacy (Settings → About & Support). */
@Controller()
export class LegalController {
  constructor(private readonly legal: LegalService) {}

  @Get('terms')
  terms() {
    return this.legal.getTerms();
  }

  @Get('privacy')
  privacy() {
    return this.legal.getPrivacy();
  }
}
