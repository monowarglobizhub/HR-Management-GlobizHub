-- v3.46.0: JWT sessionVersion, rich billing Payment fields, PlatformPlan.maxBranches,
-- PayrollRecord float presentDays/unpaidLeaves + late-coming + payment recording fields,
-- PayrollAdjustment.lateDeductionOverride.

ALTER TABLE "Employee"
  ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "PlatformPlan"
  ADD COLUMN IF NOT EXISTS "maxBranches" INTEGER;

ALTER TABLE "Payment"
  ADD COLUMN IF NOT EXISTS "paymentMode" TEXT,
  ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "bankName" TEXT,
  ADD COLUMN IF NOT EXISTS "utrNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "notes" TEXT,
  ADD COLUMN IF NOT EXISTS "recordedBy" TEXT;

ALTER TABLE "PayrollRecord"
  ALTER COLUMN "presentDays" TYPE DOUBLE PRECISION USING "presentDays"::DOUBLE PRECISION,
  ALTER COLUMN "unpaidLeaves" TYPE DOUBLE PRECISION USING "unpaidLeaves"::DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "lateCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lateMinutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lateDeduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "paymentMode" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentRef" TEXT,
  ADD COLUMN IF NOT EXISTS "paidDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paymentBankName" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentBankAccount" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentRemarks" TEXT,
  ADD COLUMN IF NOT EXISTS "paidById" TEXT;

ALTER TABLE "PayrollAdjustment"
  ADD COLUMN IF NOT EXISTS "lateDeductionOverride" DOUBLE PRECISION;
