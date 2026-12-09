import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export const MARQUEE_TONES = ['info', 'success', 'warning'] as const;

/**
 * Audience targeting for ORG marquee rows. `null`/omitted or empty arrays
 * mean "everyone in the organization".
 */
export class CreateMarqueeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  text: string;

  @IsOptional()
  @IsIn(MARQUEE_TONES as unknown as string[])
  tone?: (typeof MARQUEE_TONES)[number] | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  branchIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  departmentIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleNames?: string[];

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateMarqueeDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  text?: string;

  @IsOptional()
  @IsIn(MARQUEE_TONES as unknown as string[])
  tone?: (typeof MARQUEE_TONES)[number] | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  branchIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  departmentIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleNames?: string[];

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

/** Super-admin platform ticker — no audience fields (targets every org). */
export class CreatePlatformMarqueeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  text: string;

  @IsOptional()
  @IsIn(MARQUEE_TONES as unknown as string[])
  tone?: (typeof MARQUEE_TONES)[number] | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdatePlatformMarqueeDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  text?: string;

  @IsOptional()
  @IsIn(MARQUEE_TONES as unknown as string[])
  tone?: (typeof MARQUEE_TONES)[number] | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
