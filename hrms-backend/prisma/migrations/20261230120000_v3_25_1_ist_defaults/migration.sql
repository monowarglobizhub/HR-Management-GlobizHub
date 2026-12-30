-- v3.25.1 — India-first timezone defaults.
-- New tenants (CompanySettings) and training sessions default to
-- Asia/Kolkata instead of UTC. Existing rows are repaired here so every
-- tenant on this deployment runs IST.

ALTER TABLE "CompanySettings" ALTER COLUMN "timeZone" SET DEFAULT 'Asia/Kolkata';
ALTER TABLE "TrainingSession" ALTER COLUMN "timeZone" SET DEFAULT 'Asia/Kolkata';

-- One-time repair: any tenant still stuck on the old UTC default is moved
-- to IST so clock/shift/holiday math matches the India rollout.
UPDATE "CompanySettings" SET "timeZone" = 'Asia/Kolkata' WHERE "timeZone" = 'UTC';
UPDATE "TrainingSession" SET "timeZone" = 'Asia/Kolkata' WHERE "timeZone" = 'UTC';
