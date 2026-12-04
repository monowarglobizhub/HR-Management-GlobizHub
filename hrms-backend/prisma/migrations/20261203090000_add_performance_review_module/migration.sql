-- Migration: Monthly Target Assignment & Performance Review module
-- Adds cycles with per-operation date windows, targets/KPIs, employee
-- self-assessments, officer reviews, open (template-driven) approval
-- chains, employee queries/disputes, and Accounts handoff state.

-- 1. Enums (idempotent)
DO $$ BEGIN
    CREATE TYPE "PerformanceCycleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'CLOSED', 'CANCELLED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PerformanceTargetStatus" AS ENUM ('ASSIGNED', 'ACKNOWLEDGED', 'SELF_ASSESSED', 'REVIEWED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PerformanceEmployeeStatus" AS ENUM ('PENDING_ACKNOWLEDGEMENT', 'SELF_ASSESSMENT_PENDING', 'SELF_ASSESSED', 'UNDER_REVIEW', 'REVIEWED', 'APPROVED', 'LOCKED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PerformanceApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PerformanceQueryStatus" AS ENUM ('OPEN', 'RESOLVED', 'ESCALATED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Tables
CREATE TABLE IF NOT EXISTS "PerformanceCycle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "PerformanceCycleStatus" NOT NULL DEFAULT 'DRAFT',
    "assignmentStart" TIMESTAMP(3) NOT NULL,
    "assignmentDeadline" TIMESTAMP(3) NOT NULL,
    "acknowledgementDeadline" TIMESTAMP(3) NOT NULL,
    "selfAssessmentStart" TIMESTAMP(3) NOT NULL,
    "selfAssessmentDeadline" TIMESTAMP(3) NOT NULL,
    "officerReviewDeadline" TIMESTAMP(3) NOT NULL,
    "queryWindowStart" TIMESTAMP(3) NOT NULL,
    "queryWindowEnd" TIMESTAMP(3) NOT NULL,
    "approvalDeadline" TIMESTAMP(3) NOT NULL,
    "closureDate" TIMESTAMP(3) NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "forwardedToAccountsAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceCycle_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceCycle_companyId_month_year_key" UNIQUE ("companyId", "month", "year")
);

CREATE TABLE IF NOT EXISTS "PerformanceEmployeeCycle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cycleId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "status" "PerformanceEmployeeStatus" NOT NULL DEFAULT 'PENDING_ACKNOWLEDGEMENT',
    "acknowledgementDeadlineOverride" TIMESTAMP(3),
    "selfAssessmentDeadlineOverride" TIMESTAMP(3),
    "officerReviewDeadlineOverride" TIMESTAMP(3),
    "reportingOfficerId" TEXT,
    "finalScore" DOUBLE PRECISION,
    "finalRating" TEXT,
    "officerRemarks" TEXT,
    "salaryInputs" JSONB,
    "selfSubmittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceEmployeeCycle_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "PerformanceCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceEmployeeCycle_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceEmployeeCycle_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceEmployeeCycle_reportingOfficerId_fkey" FOREIGN KEY ("reportingOfficerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PerformanceEmployeeCycle_cycleId_employeeId_key" UNIQUE ("cycleId", "employeeId")
);

CREATE TABLE IF NOT EXISTS "PerformanceTarget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cycleId" TEXT NOT NULL,
    "employeeCycleId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "deliverable" TEXT,
    "expectedOutcome" TEXT,
    "weight" INTEGER NOT NULL DEFAULT 20,
    "dueDate" TIMESTAMP(3),
    "assignedById" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "PerformanceTargetStatus" NOT NULL DEFAULT 'ASSIGNED',
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgementNote" TEXT,
    "selfStatus" TEXT,
    "selfAchievementPct" DOUBLE PRECISION,
    "selfRemarks" TEXT,
    "selfEvidenceUrl" TEXT,
    "selfSubmittedAt" TIMESTAMP(3),
    "reviewScore" DOUBLE PRECISION,
    "reviewComments" TEXT,
    "adjustmentNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceTarget_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "PerformanceCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceTarget_employeeCycleId_fkey" FOREIGN KEY ("employeeCycleId") REFERENCES "PerformanceEmployeeCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceTarget_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceTarget_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceTarget_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PerformanceTarget_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PerformanceApprovalTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "appliesToRole" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceApprovalTemplate_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceApprovalTemplate_companyId_name_key" UNIQUE ("companyId", "name")
);

CREATE TABLE IF NOT EXISTS "PerformanceApprovalTemplateStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "templateId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "approverType" TEXT NOT NULL,
    "approverEmployeeId" TEXT,
    "isFinal" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "PerformanceApprovalTemplateStep_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "PerformanceApprovalTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceApprovalTemplateStep_approverEmployeeId_fkey" FOREIGN KEY ("approverEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PerformanceApprovalTemplateStep_templateId_level_key" UNIQUE ("templateId", "level")
);

CREATE TABLE IF NOT EXISTS "PerformanceApprovalStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeCycleId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "status" "PerformanceApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "actedAt" TIMESTAMP(3),
    "isFinal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceApprovalStep_employeeCycleId_fkey" FOREIGN KEY ("employeeCycleId") REFERENCES "PerformanceEmployeeCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceApprovalStep_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceApprovalStep_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceApprovalStep_employeeCycleId_level_key" UNIQUE ("employeeCycleId", "level")
);

CREATE TABLE IF NOT EXISTS "PerformanceQuery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cycleId" TEXT NOT NULL,
    "employeeCycleId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "targetId" TEXT,
    "raisedById" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" "PerformanceQueryStatus" NOT NULL DEFAULT 'OPEN',
    "response" TEXT,
    "respondedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "escalatedToId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceQuery_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "PerformanceCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceQuery_employeeCycleId_fkey" FOREIGN KEY ("employeeCycleId") REFERENCES "PerformanceEmployeeCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceQuery_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceQuery_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "PerformanceTarget"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PerformanceQuery_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PerformanceQuery_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PerformanceQuery_escalatedToId_fkey" FOREIGN KEY ("escalatedToId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- 3. Indexes
CREATE INDEX IF NOT EXISTS "PerformanceCycle_companyId_status_idx" ON "PerformanceCycle"("companyId", "status");
CREATE INDEX IF NOT EXISTS "PerformanceEmployeeCycle_companyId_status_idx" ON "PerformanceEmployeeCycle"("companyId", "status");
CREATE INDEX IF NOT EXISTS "PerformanceTarget_cycleId_employeeId_idx" ON "PerformanceTarget"("cycleId", "employeeId");
CREATE INDEX IF NOT EXISTS "PerformanceTarget_employeeCycleId_idx" ON "PerformanceTarget"("employeeCycleId");
CREATE INDEX IF NOT EXISTS "PerformanceApprovalStep_companyId_status_idx" ON "PerformanceApprovalStep"("companyId", "status");
CREATE INDEX IF NOT EXISTS "PerformanceQuery_cycleId_status_idx" ON "PerformanceQuery"("cycleId", "status");
CREATE INDEX IF NOT EXISTS "PerformanceQuery_employeeCycleId_idx" ON "PerformanceQuery"("employeeCycleId");
