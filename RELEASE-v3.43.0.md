# GlobizHR v3.43.0 — Employee Bank Account Details (Salary Disbursement)

## Where to add employee bank account details (the question this release answers)

There are now **three** supported places, all writing to the same encrypted
fields (`bankName`, `accountNumber`, `ifscCode`, `panNumber`, `nationalId`,
`pfAccountNumber`, `uanNumber`):

1. **Employees → open an employee → Edit Details → "Bank Details (Salary
   Disbursement)" card.** This is the main HR/owner entry point (NEW UI in
   this release). Fields: Bank Name, Account Number, IFSC Code, PAN Number,
   Aadhaar / National ID, PF Account Number. A header badge shows
   `BankName ••last4` once saved.
2. **Bulk Excel import** — Employees → Bulk Import. The template now carries
   `Bank Name`, `Bank A/C`, `IFSC`, `PAN` columns (aliases auto-map; values
   are encrypted on the server, closing a plaintext-write gap).
3. **Self-service** — the employee's own My Profile page (existing since the
   S-01 security fix; unchanged).

Bank details print on payslips / are used for salary transfer through the
existing payroll pipeline.

## What changed under the hood

### Backend
- `UpdateEmployeeDto` / `CreateEmployeeDto` / `BulkImportEmployeeRowDto`
  accept the bank fields (validated, MaxLength-capped).
- `employee.service.ts`:
  - Admin update path encrypts every bank field (AES-256-GCM via
    `encryptPayload`), normalizes `'' → null` (clearing works), uppercases
    IFSC / PAN to the canonical RBI / ITD format.
  - **Write gate**: bank / statutory fields are only accepted from
    `SUPER_ADMIN`, `OWNER`, `HR_HEAD`, `ACCOUNTANT` actors (primary role or
    `extraRoles`). Everyone else gets `403 Forbidden`.
  - **Viewer masking on GET /employees/:id**: account number, Aadhaar, PAN
    and PF number are masked (`••last4`) unless the viewer is the employee
    themself or a bank-privileged role. Previously ANY authenticated user
    could read every colleague's decrypted bank data.
  - **Bulk-import encryption fix**: imported UAN / PF / bank values were
    stored in PLAINTEXT — which the fail-closed GCM decrypt turned into
    `null` on first read (silent data loss). All import columns are now
    encrypted like every other write path.
  - Invite / direct-create accepts optional bank fields (encrypted).

### Frontend
- Employee detail page: new **Bank Details (Salary Disbursement)** card
  (3-column grid, monospace inputs, IFSC/PAN auto-uppercase) with
  role-gated rendering — non-privileged viewers see a privacy note instead
  of the inputs.
- Header badges now include the bank badge (`HDFC Bank ••7890` style).
- Bank fields are only sent in the PATCH payload when the viewer may edit
  them AND a value actually changed — masked placeholders can never
  round-trip over real encrypted values.
- Bulk-import parser + modal pass the 4 bank columns end-to-end; the
  downloadable sample template includes them (rows are now header-aligned).

## Verified (E2E, against the live API + UI)
- Owner PATCH with bank fields → 200, row encrypted at rest in Postgres.
- Owner GET → full values, IFSC/PAN uppercased.
- Plain EMPLOYEE GET → masked (`••7890`, `••F`).
- Plain EMPLOYEE PATCH with bank fields → **403 Forbidden**.
- Clearing a field with `''` → `null` in DB.
- `npm run build` passes on both backend (nest) and frontend (next).
- UI verified in browser: card renders with saved values, header badge
  shows `HDFC Bank ••7890`.

## Permissions model
| Action | Who |
| --- | --- |
| View full bank details | OWNER, SUPER_ADMIN, HR_HEAD, ACCOUNTANT, the employee themself |
| Edit bank details | OWNER, SUPER_ADMIN, HR_HEAD, ACCOUNTANT |
| Everyone else | masked view (`••last4`), writes rejected |
