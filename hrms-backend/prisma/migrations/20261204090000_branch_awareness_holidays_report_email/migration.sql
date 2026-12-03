-- Migration: branch awareness + branch-wise holidays + per-user branch
-- access + report auto-email settings.

-- 1. Holidays become branch-aware (null = org-wide / HQ default)
ALTER TABLE "Holiday" ADD COLUMN IF NOT EXISTS "branchId" TEXT;
-- widen the type enum comment-level only; NATIONAL/REGIONAL/COMPANY stay,
-- RESTRICTED and CUSTOM are accepted as string values (column is TEXT).
DROP INDEX IF EXISTS "Holiday_companyId_date_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Holiday_companyId_date_branchId_key"
  ON "Holiday"("companyId", "date", "branchId");
CREATE INDEX IF NOT EXISTS "Holiday_companyId_branchId_idx"
  ON "Holiday"("companyId", "branchId");
DO $$ BEGIN
    ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Per-user branch access: [] = unrestricted, otherwise allowed branch ids
ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "branchAccess" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 3. Report auto-email settings (uses the tenant SMTP configuration)
ALTER TABLE "CompanySettings" ADD COLUMN IF NOT EXISTS "reportEmailEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CompanySettings" ADD COLUMN IF NOT EXISTS "reportEmailFrequency" TEXT NOT NULL DEFAULT 'WEEKLY';
ALTER TABLE "CompanySettings" ADD COLUMN IF NOT EXISTS "reportEmailRecipients" TEXT;
ALTER TABLE "CompanySettings" ADD COLUMN IF NOT EXISTS "reportEmailBranchId" TEXT;
ALTER TABLE "CompanySettings" ADD COLUMN IF NOT EXISTS "reportEmailLastSentAt" TIMESTAMP(3);
