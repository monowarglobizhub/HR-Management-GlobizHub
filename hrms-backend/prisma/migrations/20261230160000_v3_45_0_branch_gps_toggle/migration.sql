-- v3.45.0: Per-branch every-minute GPS tracking override + Face ID coming-soon default
ALTER TABLE "Branch"
  ADD COLUMN IF NOT EXISTS "breakMovementEnabled" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "breakMovementRadiusMeters" INTEGER;

ALTER TABLE "CompanySettings"
  ALTER COLUMN "faceIdEnabled" SET DEFAULT false;
