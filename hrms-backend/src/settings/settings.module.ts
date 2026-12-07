import { Module } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';
import { EmailSettingsController } from './email-settings.controller';
import { EmailModule } from '../email/email.module';
import { S3Module } from '../s3/s3.module';

@Module({
  imports: [EmailModule, S3Module],
  providers: [SettingsService],
  controllers: [SettingsController, EmailSettingsController],
})
export class SettingsModule {}
