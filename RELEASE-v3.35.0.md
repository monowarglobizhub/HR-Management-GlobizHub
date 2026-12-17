# GlobizHR — RELEASE v3.38.0 (2026-12-17)

## v3.38.0 — micro-level audit of ALL modules: security + correctness fixes

Four parallel deep audits (leave/schedule/org/employee, reports/finance/
documents/assets, notifications/performance/appraisal/insurance/messaging,
settings/platform/auth/security) produced ~100 verified findings. The
highest-impact fixes shipped below; deferred items are listed at the end.

### Security fixes (cross-tenant + authorization)
1. **Credentials module had the WRONG JWT guard** — the Passport JwtAuthGuard
   returns no `sub`/`role`, so `/credentials/my` leaked the WHOLE company's
   credential records to any employee (Prisma strips `undefined`), created
   credentials attached to arbitrary employees, and 403-locked every admin
   endpoint. Switched to the standard AuthGuard + fixed service guards.
2. **Employee lifecycle endpoints were cross-tenant** — emergency contacts,
   skills, employment history (read/write/DELETE) and the EXIT endpoint
   resolved rows by employeeId alone: any authenticated user of any tenant
   could read/write another company's data and even TERMINATE a foreign
   employee (status RESIGNED + login disabled). Now tenant-scoped with
   self-or-HR ownership checks; exit is HR/Admin-only.
3. **Role self-promotion blocked** — `PATCH /employees/:id` accepted `role`
   from any employee.edit holder (an HR user could make themselves OWNER);
   now owner-only, never on your own record. department/manager/designation
   references validated against the company.
4. **Device registration was a global upsert** — a known device identifier
   hijacked ANOTHER employee's device record; now scoped per employee.
5. **Stored XSS closed** — `.svg` removed from chat uploads (inline script
   execution on the app origin) and S3 upload extensions are now derived
   from a mimetype allowlist (`shell.html` as image/png no longer stored).
6. **Decryption fails closed** — on auth-tag failure the old code returned
   the raw ciphertext hex as if it were the real value.
7. **Company-policy documents were cross-tenant verifiable** —
   updateDocumentStatus skipped the tenancy check whenever employeeId was
   null (company documents); fixed.
8. **Department broadcasts reached ex-employees** — employmentStatus ACTIVE
   filter added to the notification fan-out.

### Money & workflow correctness
9. **Loan repayment replay** — the same Razorpay paymentId could be posted
   repeatedly, double-reducing the balance; duplicates now rejected, and an
   unverifiable amount REFUSES instead of silently charging the FULL
   remaining balance.
10. **Loan balances now track PRINCIPAL repaid** — admin edits and repayment
    deletions subtracted `totalPaid` (cash incl. interest) from the
    principal, prematurely marking interest-bearing loans PAID_OFF.
11. **Expense approval chains never matched** — the claimant query was
    missing departmentId/roleId/designationId/branchId, so DEPARTMENT/ROLE/
    DESIGNATION/BRANCH-scoped workflows silently fell back to the legacy
    4-level flow. The same own-branch fix applied to LEAVE chains.
12. **Leave double-spend race closed** — the creation transaction now runs
    SERIALIZABLE with a friendly retry on conflict, plus overlap detection
    against PENDING/APPROVED leaves, plus half-day requests must be a
    single day (a week-long "half day" previously deducted just 0.5 days).
13. **Withdrawal refund prorated** — withdrawing an approved, partially
    elapsed leave refunded only the REMAINING future working days (it used
    to hand back days already consumed). Status endpoint restricted to
    APPROVED/REJECTED (raw WITHDRAWN was a silent no-op).
14. **Report exports honor the branch filter** — all five CSV/Excel/PDF
    export paths now forward branchId (exports used to print ALL-branch
    data to branch-restricted viewers); money cells are CSV-quoted so
    Indian-grouped amounts no longer shift every subsequent column; leaves
    spanning the whole report window are now included.
15. **Designation permissions no longer wiped by partial PATCH** —
    omitting a field preserved the stored value instead of clearing it.
16. **Schedule engine** — shift templates resolved within the tenant; a
    foreign employeeId is rejected instead of silently scheduled; the
    "my schedule" window uses UTC midnight (today's row vanished on
    west-of-UTC servers).

### Appraisal / performance
17. **Goals locked after cycle close** — progress/rating/status were
    editable on COMPLETED/CANCELLED cycles.
18. **Weight of 0 no longer becomes 20** silently.
19. **Access grants now reach the UI** — PermissionContext merges the
    backend's `grants` payload, so granted modules/buttons actually appear.
20. **Documents admin "request note" no longer dropped** (field name
    mismatch note → requestMessage), and leave approve/reject failures now
    surface an error toast instead of silently re-enabling the button.

### Deferred (noted, not yet fixed — follow-up message can continue)
- Global search & reports branch-narrowing for branch-restricted viewers.
- Expense approve/reject optimistic-concurrency guard.
- survey→surveys permission-key normalization; LoginDto for login 400s;
  settings security-flag gating for MANAGER; sessionTimeoutHours wiring.
- Appraisal finalize/listFeedback/analytics authorization deepening
  (backend role checks), insurance premium clamping/proration, onboarding
  duplicate tasks, document ack rows after delete, asset RETIRED loophole.
- Frontend polish: dynamic documents metadata, file-input accept/size,
  reports currency symbol, loans/assets branch filter union.

**Apply:** patch on top of the v3.36/3.37 bundle (`patch -p1 < …`), rebuild
both apps. No DB migration needed. Services verified running after upgrade.
