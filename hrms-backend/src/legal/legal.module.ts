import { Module } from '@nestjs/common';
import { LegalController } from './legal.controller';
import { LegalPlatformController } from './legal-platform.controller';
import { LegalService } from './legal.service';

@Module({
  controllers: [LegalController, LegalPlatformController],
  providers: [LegalService],
  exports: [LegalService],
})
export class LegalModule {}
