import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class ShiftReminderDto {
  /**
   * Minutes before the assigned shift starts at which the employee wants an
   * in-app reminder. 5..120; defaults to 15 when omitted.
   */
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(120)
  reminderMinutes?: number;
}
