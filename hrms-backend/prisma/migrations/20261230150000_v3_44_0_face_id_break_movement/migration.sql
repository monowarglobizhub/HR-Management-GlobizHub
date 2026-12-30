-- v3.44.0 — Break movement geofence + Face ID attendance
-- 1) AttendanceBreak: GPS + geofence metadata for break start/end
ALTER TABLE "AttendanceBreak" ADD COLUMN "breakType" TEXT NOT NULL DEFAULT 'OTHER';
ALTER TABLE "AttendanceBreak" ADD COLUMN "startLatitude" DOUBLE PRECISION;
ALTER TABLE "AttendanceBreak" ADD COLUMN "startLongitude" DOUBLE PRECISION;
ALTER TABLE "AttendanceBreak" ADD COLUMN "startDistanceMeters" DOUBLE PRECISION;
ALTER TABLE "AttendanceBreak" ADD COLUMN "endLatitude" DOUBLE PRECISION;
ALTER TABLE "AttendanceBreak" ADD COLUMN "endLongitude" DOUBLE PRECISION;
ALTER TABLE "AttendanceBreak" ADD COLUMN "endDistanceMeters" DOUBLE PRECISION;
ALTER TABLE "AttendanceBreak" ADD COLUMN "outsideGeofence" BOOLEAN NOT NULL DEFAULT false;

-- 2) Attendance: Face ID punch provenance
ALTER TABLE "Attendance" ADD COLUMN "faceMatchConfidence" DOUBLE PRECISION;

-- 3) CompanySettings: break movement policy + Face ID policy
ALTER TABLE "CompanySettings" ADD COLUMN "breakMovementEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CompanySettings" ADD COLUMN "breakMovementRadiusMeters" INTEGER NOT NULL DEFAULT 50;
ALTER TABLE "CompanySettings" ADD COLUMN "faceIdEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CompanySettings" ADD COLUMN "faceIdMaxDistance" DOUBLE PRECISION NOT NULL DEFAULT 0.55;

-- 4) FaceEnrollment: enrolled face descriptors (one per employee)
CREATE TABLE "FaceEnrollment" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "descriptors" JSONB NOT NULL,
    "photoUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "enrolledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FaceEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FaceEnrollment_employeeId_key" ON "FaceEnrollment"("employeeId");
CREATE INDEX "FaceEnrollment_companyId_idx" ON "FaceEnrollment"("companyId");

ALTER TABLE "FaceEnrollment" ADD CONSTRAINT "FaceEnrollment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FaceEnrollment" ADD CONSTRAINT "FaceEnrollment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
