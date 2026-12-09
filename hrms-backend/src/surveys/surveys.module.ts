import { Module } from '@nestjs/common';
import { SurveysAdminController } from './surveys-admin.controller';
import { SurveysEmployeeController } from './surveys-employee.controller';
import { SurveysService } from './surveys.service';

@Module({
  controllers: [SurveysAdminController, SurveysEmployeeController],
  providers: [SurveysService],
  exports: [SurveysService],
})
export class SurveysModule {}
