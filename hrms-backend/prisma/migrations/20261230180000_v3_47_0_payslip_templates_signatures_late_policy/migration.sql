-- v3.47.0: 10+ Global & Branch-wise Salary Slip PDF templates, dual HQ/Branch
-- address mode, document signature blocks (name, designation, image), and
-- automated late-coming penalty policy.

ALTER TABLE "CompanySettings"
  ADD COLUMN IF NOT EXISTS "payslipTemplate" TEXT NOT NULL DEFAULT 'classic-bank',
  ADD COLUMN IF NOT EXISTS "payslipAddressMode" TEXT NOT NULL DEFAULT 'BRANCH',
  ADD COLUMN IF NOT EXISTS "payslipShowBankDetails" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "payslipShowSignature" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "payslipSignatoryName" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSignatoryDesignation" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSignatureUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSecondarySignatoryName" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSecondarySignatoryDesignation" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSecondarySignatureUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "latePenaltyEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "latePenaltyMode" TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "latePenaltyThreshold" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "latePenaltyRate" DOUBLE PRECISION NOT NULL DEFAULT 0;

ALTER TABLE "Branch"
  ADD COLUMN IF NOT EXISTS "payslipTemplate" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipAddressMode" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSignatoryName" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSignatoryDesignation" TEXT,
  ADD COLUMN IF NOT EXISTS "payslipSignatureUrl" TEXT;
