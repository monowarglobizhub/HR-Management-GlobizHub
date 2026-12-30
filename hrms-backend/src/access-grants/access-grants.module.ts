import { Global, Module } from '@nestjs/common';
import { AccessGrantsController } from './access-grants.controller';
import { AccessGrantsService } from './access-grants.service';

/**
 * v3.30.0 — flexible module grants beyond the designation matrix:
 * admin can grant any module to a user, department, role or designation.
 */
@Global()
@Module({
  providers: [AccessGrantsService],
  controllers: [AccessGrantsController],
  exports: [AccessGrantsService],
})
export class AccessGrantsModule {}
