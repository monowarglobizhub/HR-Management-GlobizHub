import { Module } from '@nestjs/common';
import { MarqueeController } from './marquee.controller';
import { MarqueeAdminController } from './marquee-admin.controller';
import { MarqueePlatformController } from './marquee-platform.controller';
import { MarqueeService } from './marquee.service';

@Module({
  controllers: [
    MarqueeController,
    MarqueeAdminController,
    MarqueePlatformController,
  ],
  providers: [MarqueeService],
  exports: [MarqueeService],
})
export class MarqueeModule {}
