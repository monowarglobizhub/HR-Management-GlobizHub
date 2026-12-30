-- v3.48.0: High-value composite indexes for branch scoping, auto clock-out sweeps,
-- payroll status filtering, leave inbox, and notification dedupe speed.

CREATE INDEX IF NOT EXISTS "Employee_companyId_branchId_idx" ON "Employee"("companyId", "branchId");
CREATE INDEX IF NOT EXISTS "Employee_companyId_departmentId_idx" ON "Employee"("companyId", "departmentId");
CREATE INDEX IF NOT EXISTS "Employee_companyId_designationId_idx" ON "Employee"("companyId", "designationId");
CREATE INDEX IF NOT EXISTS "Employee_reportingManagerId_idx" ON "Employee"("reportingManagerId");

CREATE INDEX IF NOT EXISTS "Attendance_companyId_checkOutTime_checkInTime_idx" ON "Attendance"("companyId", "checkOutTime", "checkInTime");
CREATE INDEX IF NOT EXISTS "Attendance_companyId_branchId_date_idx" ON "Attendance"("companyId", "branchId", "date");
CREATE INDEX IF NOT EXISTS "Attendance_companyId_status_date_idx" ON "Attendance"("companyId", "status", "date");
CREATE INDEX IF NOT EXISTS "Attendance_companyId_isLate_date_idx" ON "Attendance"("companyId", "isLate", "date");

CREATE INDEX IF NOT EXISTS "PayrollRecord_companyId_month_year_status_idx" ON "PayrollRecord"("companyId", "month", "year", "status");

CREATE INDEX IF NOT EXISTS "Notification_userId_title_createdAt_idx" ON "Notification"("userId", "title", "createdAt");

CREATE INDEX IF NOT EXISTS "LeaveRequest_managerId_status_idx" ON "LeaveRequest"("managerId", "status");
CREATE INDEX IF NOT EXISTS "LeaveRequest_employeeId_createdAt_idx" ON "LeaveRequest"("employeeId", "createdAt");
