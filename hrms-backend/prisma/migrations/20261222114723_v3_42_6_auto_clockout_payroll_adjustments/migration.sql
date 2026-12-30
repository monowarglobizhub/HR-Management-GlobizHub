◇ injected env (0) from .env // tip: ⌘ suppress logs { quiet: true }
-- AlterTable
ALTER TABLE "CompanySettings" ADD COLUMN     "autoClockOutEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "autoClockOutGraceMinutes" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "PayrollAdjustment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "lopDaysOverride" DOUBLE PRECISION,
    "extraEarnings" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "extraDeductions" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollAdjustment_companyId_month_year_idx" ON "PayrollAdjustment"("companyId", "month", "year");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollAdjustment_employeeId_month_year_key" ON "PayrollAdjustment"("employeeId", "month", "year");

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
