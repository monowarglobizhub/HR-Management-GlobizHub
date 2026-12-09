import { IsArray, IsIn, IsString, ArrayMinSize, ArrayMaxSize } from 'class-validator';

// POST /payroll/bulk-status — bulk status transition for payroll records.
// Same allowed statuses as the single PUT /payroll/:id/status endpoint.
export class BulkStatusDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];

  @IsIn(['DRAFT', 'APPROVED', 'PAID', 'CANCELLED'])
  status!: string;
}
