import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const SURVEY_QUESTION_TYPES = [
  'SINGLE',
  'MULTI',
  'RATING',
  'TEXT',
  'YESNO',
] as const;
export type SurveyQuestionTypeValue = (typeof SURVEY_QUESTION_TYPES)[number];

export const SURVEY_STATUSES = ['DRAFT', 'PUBLISHED', 'CLOSED'] as const;

/**
 * Audience targeting. `null`/omitted or empty arrays mean "everyone".
 */
export class SurveyAudienceDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  branchIds?: string[] | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  departmentIds?: string[] | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleNames?: string[] | null;
}

export class SurveyQuestionInputDto {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  text: string;

  @IsIn(SURVEY_QUESTION_TYPES as unknown as string[])
  type: SurveyQuestionTypeValue;

  // Only for SINGLE / MULTI (at least 2 options). Ignored for the rest.
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @IsBoolean()
  required?: boolean;
}

export class CreateSurveyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  anonymous?: boolean;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => SurveyAudienceDto)
  audience?: SurveyAudienceDto;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SurveyQuestionInputDto)
  questions: SurveyQuestionInputDto[];
}

export class UpdateSurveyDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  anonymous?: boolean;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  // Status transitions (DRAFT | PUBLISHED | CLOSED)
  @IsOptional()
  @IsIn(SURVEY_STATUSES as unknown as string[])
  status?: (typeof SURVEY_STATUSES)[number];

  @IsOptional()
  @ValidateNested()
  @Type(() => SurveyAudienceDto)
  audience?: SurveyAudienceDto;

  // Only replaceable while the survey is in DRAFT
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SurveyQuestionInputDto)
  questions?: SurveyQuestionInputDto[];
}

export class SubmitSurveyAnswerDto {
  @IsString()
  questionId: string;

  @IsString()
  value: string;
}

export class SubmitSurveyDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SubmitSurveyAnswerDto)
  answers: SubmitSurveyAnswerDto[];
}
