import {
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { ExpenseCategory } from '../../../generated/prisma/client';

export class CreateExpenseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsEnum(ExpenseCategory)
  category: ExpenseCategory;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsISO8601()
  expenseDate: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  billUrl?: string;
}

/** Optional comment for approve / reimburse actions */
export class ExpenseCommentDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

/** Rejection requires a reason */
export class ExpenseRejectDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  comment: string;
}
