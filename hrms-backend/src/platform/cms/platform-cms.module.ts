import { Module } from '@nestjs/common';
import { PlatformCmsService } from './platform-cms.service';
import { PlatformCmsController } from './platform-cms.controller';
import { CmsPublicController } from './cms-public.controller';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [PlatformCmsController, CmsPublicController],
  providers: [PlatformCmsService],
  exports: [PlatformCmsService],
})
export class PlatformCmsModule {}
