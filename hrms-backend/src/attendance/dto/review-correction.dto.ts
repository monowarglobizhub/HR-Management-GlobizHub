import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class ReviewCorrectionDto {
  @IsNotEmpty()
  @IsIn(['APPROVED', 'REJECTED'])
  status: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  reviewerNote?: string;

  @IsOptional()
  @IsString()
  reviewNote?: string;

  // v3.42.5 — optional admin-corrected times (e.g. fixing a request stored
  // before the timezone fix). Offset-less values are parsed as IST.
  @IsOptional()
  @IsDateString()
  approvedCheckIn?: string;

  @IsOptional()
  @IsDateString()
  approvedCheckOut?: string;
}
