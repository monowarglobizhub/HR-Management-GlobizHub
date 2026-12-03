# GlobizHR v3.9.1 — Fix & Feature Summary

## 1. Dev OTP shown in production (FIXED)
- Backend `auth.service.ts`: the OTP is NEVER returned by the API unless the server is explicitly started with NODE_ENV=development (an unset NODE_ENV is now treated as production). Production logs no longer print the code.
- OTP verification is now ALWAYS required for registration unless NODE_ENV=development (previously deployments without NODE_ENV bypassed it).
- Frontend `Step1CompanyInfo.tsx`: all "Dev OTP" badges removed.

## 2. TypeError: e.amount.toFixed is not a function (FIXED)
- Root cause: Prisma Decimal (Payment.amount) serializes as a string; the platform invoice endpoint didn't convert it.
- `platform-billing.service.ts` now converts payments[].amount to Number; `InvoiceReceiptModal.tsx` also coerces with Number().

## 3. Super-admin invoice download (FIXED)
- The download button only opened a JSON view; the real PDF endpoint (GET /platform/billing/invoices/:id/pdf) was never called. The button now downloads the PDF blob, with a separate View button for the printable receipt.

## 4. Gpilot "Cannot read properties of undefined (reading 'split')" (FIXED)
- `CopilotWidget.tsx` formatMessageText is guarded; API route now always returns a string reply even when the LLM response is malformed.

## 5. Offboarding / user deactivation (FIXED — soft delete)
- Finalizing offboarding (and the direct-exit endpoint) now deactivates the unified login user (User.isActive=false).
- AuthGuard rejects offboarded (RESIGNED/TERMINATED) tokens; login is blocked.
- Admin employee list hides offboarded employees by default (soft-deleted from admin view).
- Super admin org inspector now shows an "Offboarded Users (Soft-Deleted)" table with exit details.

## 6. Leave application "again not working" (FIXED)
- Timezone bug: "YYYY-MM-DD" dates parsed as UTC midnight made same-day leave fail ("start date in the past") and Dec-31 leaves fail allocation matching. All leave dates are now local midnights.
- Holiday comparison normalized to local midnight.
- Allocation window now covers the full Dec-31 day.
- Companies with no leave policies get sensible defaults auto-seeded (Casual 12 / Medical 10 / Earned 15) so leave works out of the box.
- Working-day names accept any casing/short codes (MON, Monday, mon…).

## 7. Branch-wise attendance location (NEW)
- Branch model gains latitude/longitude/allowedRadiusMeters/isHeadquarters/headEmployeeId; Attendance records which branch + raw GPS was used for clock-in/out.
- Clock-in/out verify against the BRANCH geofence when set (falls back to company office); AttendanceWidget lets employees pick the branch; branch geofence/head editable in Settings → Organization (with "use my location").

## 8. Branch Head / Reporting-manager approvals + Management notice (NEW)
- Leave requests are routed to the reporting manager, else the Branch Head.
- Branch Heads (even EMPLOYEE-role) can act on the approvals desk.
- Every approval/rejection by a manager/branch head is automatically brought to Management (OWNER/SUPER_ADMIN/HR_HEAD — the Management cadre among employees).

## 9. Two-phase registration & onboarding gate (NEW)
- Register page now creates the account first: email OTP + basic details (company name, admin name/phone, password) via POST /auth/register-basic.
- The 10-step org onboarding wizard then runs authenticated and completes via POST /auth/onboarding/complete.
- Companies that have not completed onboarding are sent to the wizard on EVERY login (backend targetUrl + workspace shell guard); other employees cannot log in until setup is finished.
- Wizard state persists in localStorage so users resume where they left off.
- Existing/platform-created orgs are unaffected (onboardingCompleted defaults true).

## 10. Organization name visibility (NEW)
- Org name now shows as a highlighted chip in the top navbar and on the employee dashboard greeting card ("You are working at <Org>").

## 11. Tasks page light-theme contrast (FIXED)
- Status pills get explicit white text; Start Work / Mark Complete buttons use readable darker text, stronger borders and tinted backgrounds in light + dark themes; Assign Task buttons use theme tokens.

## 12. Outsource module (NEW)
- An HR agency can manage client companies and outsource (place) its own employees to them: clients CRUD, placements (role at client, start/end dates, billing rate/type), end-placement flow, dashboard stats, all under /workspace/outsource (admin-only, freemium-enabled module 'outsource').

## 13. Super-admin billing details (already supported, verified)
- Seller identity on invoices (legal name, address, GSTIN, state, SAC, notes) is editable at Platform Admin → Settings (stored in SystemConfig) and is used by both the PDF renderer (live overlay) and future invoices (snapshot).

## Verification
- Backend: `npx tsc --noEmit` → 0 errors. Prisma client regenerated; `start.sh db push` applies the schema changes on first boot.
- Frontend: `npx tsc --noEmit` → 0 errors (full `next build` not run in this environment — run it before deploying).
