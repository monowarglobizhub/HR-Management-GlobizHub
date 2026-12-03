// src/outsource/outsource.module.ts
import { Module } from '@nestjs/common';
import { OutsourceController } from './outsource.controller';
import { OutsourceService } from './outsource.service';

@Module({
  controllers: [OutsourceController],
  providers: [OutsourceService],
})
export class OutsourceModule {}
