-- v3.49.0: Custom / cloned drag-and-drop Salary Slip PDF templates
ALTER TABLE "CompanySettings"
  ADD COLUMN IF NOT EXISTS "payslipCustomTemplates" JSONB;
