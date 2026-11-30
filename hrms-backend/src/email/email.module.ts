import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { SmtpService } from './smtp.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [EmailService, SmtpService],
  exports: [EmailService, SmtpService], // Export so AuthService / other services can use it
})
export class EmailModule {}
