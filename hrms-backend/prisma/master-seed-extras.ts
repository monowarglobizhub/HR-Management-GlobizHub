// ============================================================================
// GlobizHR — MASTER DEMO SEED EXTRAS (prisma/master-seed-extras.ts)
// v3.20.0 — full-system demo data layered on top of master-seed.ts:
//   statutory compliance chain (configuration, rate rules, per-employee
//     contributions, ECR returns, submissions, challans, payments,
//     reconciliation), deep recruitment pipeline (manpower requisitions,
//     rounds, scorecards, interviews, offers, conversion), appraisal
//     goals/feedback/outcomes, asset fleet + maintenance, training extras,
//     insurance, helpdesk, surveys, messaging, schedules + shift swaps +
//     corrections, leave transactions, tax declarations, salary revisions,
//     resignation case, onboarding template, email templates, notifications,
//     profile extras (contacts/skills/history), devices, audit log, marquees.
//
// IDEMPOTENT: every write is an upsert or a guarded find-first-then-create.
// Run via: npm run seed:all -- --with-demo (master-seed.ts calls seedExtras).
// ============================================================================
import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import type {
  ApplicationStatus,
  AppraisalGoalStatus,
  CandidateActivityType,
  DeviceStatus,
  HiringReason,
  InterviewMode,
  InterviewRoundType,
  InterviewerRole,
  InterviewStatus,
  JobRequisitionStatus,
  OfferStatus,
  PerformanceCycleStatus,
  PerformanceEmployeeStatus,
  PerformanceTargetStatus,
  RequisitionApprovalAction,
  RequisitionStatus,
  ScorecardRecommendation,
  SurveyQuestionType,
  SurveyStatus,
} from '../generated/prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

export interface ExtrasContext {
  companyId: string;
  companyName: string;
  employeeIds: Record<string, string>;
  branchIds: Record<string, string>;
  deptIds: Record<string, string>;
  designationIds: Record<string, string>;
  shiftIds: Record<string, string>;
  establishmentId: string;
  payrollMonths: Array<{
    year: number;
    month: number;
    recordIdByEmployeeId: Map<string, string>;
  }>;
}

const DAY_MS = 86_400_000;

// ── 1. STATUTORY COMPLIANCE CHAIN ───────────────────────────────────────────
async function seedStatutoryChain(ctx: ExtrasContext): Promise<void> {
  const { companyId, establishmentId } = ctx;
  const establishment = await prisma.statutoryEstablishment.findUnique({
    where: { id: establishmentId },
  });
  if (!establishment) throw new Error('Statutory establishment missing — run the base seed first');

  // Configuration (1:1 with the establishment)
  await prisma.statutoryConfiguration.upsert({
    where: { establishmentId },
    create: { establishmentId, registrationType: 'REGULAR' },
    update: { registrationType: 'REGULAR' },
  });

  // Rate rules (PF/EPS/EDLI/Admin + ESI both sides), effective 1 May 2019
  const RULES = [
    { category: 'PF', rate: 0.12 },
    { category: 'EPS', rate: 0.0833 },
    { category: 'EDLI', rate: 0.005 },
    { category: 'Administrative', rate: 0.005 },
    { category: 'ESI Employee', rate: 0.0075 },
    { category: 'ESI Employer', rate: 0.0325 },
  ];
  for (const r of RULES) {
    const effectiveFrom = new Date(Date.UTC(2019, 4, 1));
    await prisma.statutoryRule.upsert({
      where: { establishmentId_category_effectiveFrom: { establishmentId, category: r.category, effectiveFrom } },
      create: { establishmentId, category: r.category, rate: r.rate, effectiveFrom },
      update: { rate: r.rate },
    });
  }
  console.log('  Statutory rules ...... ensured (6: PF 12% · EPS 8.33% · EDLI 0.5% · Admin 0.5% · ESI 0.75%/3.25%, effective 2019-05-01)');

  // Per-employee monthly contributions (from the payroll snapshot columns) +
  // returns / submissions / challans / payments / reconciliation per month.
  const monthIndex = (pm: ExtrasContext['payrollMonths'][number]): number =>
    ctx.payrollMonths.findIndex((x) => x.year === pm.year && x.month === pm.month);

  for (const pm of ctx.payrollMonths) {
    const idx = monthIndex(pm);
    const mode = idx === 0 ? 'history' : idx === ctx.payrollMonths.length - 1 ? 'running' : 'completed';
    const monthDate = new Date(Date.UTC(pm.year, pm.month - 1, 1));
    const fileTag = `${pm.year}${String(pm.month).padStart(2, '0')}`;
    let pfTotal = 0;
    let esiTotal = 0;

    for (const [employeeId, recordId] of pm.recordIdByEmployeeId) {
      const rec = await prisma.payrollRecord.findUnique({ where: { id: recordId } });
      if (!rec || rec.employeePf <= 0) continue;
      const eps = Math.round(rec.pfWages * 0.0833);
      const rows = [
        { category: 'PF', employeeAmount: rec.employeePf, employerAmount: rec.employerPf },
        { category: 'EPS', employeeAmount: 0, employerAmount: eps },
      ];
      if (rec.employeeEsi > 0) {
        rows.push({ category: 'ESI Employee', employeeAmount: rec.employeeEsi, employerAmount: 0 });
        rows.push({ category: 'ESI Employer', employeeAmount: 0, employerAmount: rec.employerEsi });
      }
      for (const c of rows) {
        await prisma.statutoryContribution.upsert({
          where: {
            companyId_payrollRunId_employeeId_category_month_version: {
              companyId, payrollRunId: recordId, employeeId, category: c.category, month: monthDate, version: 1,
            },
          },
          create: {
            companyId, payrollRunId: recordId, employeeId, establishmentId,
            category: c.category, employeeAmount: c.employeeAmount, employerAmount: c.employerAmount,
            month: monthDate, version: 1,
          },
          update: { employeeAmount: c.employeeAmount, employerAmount: c.employerAmount },
        });
      }
      pfTotal += rec.employeePf + rec.employerPf + eps;
      esiTotal += rec.employeeEsi + rec.employerEsi;
    }

    // ECR returns for both statutory bodies
    for (const t of ['PF', 'ESI'] as const) {
      const amount = t === 'PF' ? pfTotal : esiTotal;
      const status = mode === 'history' ? 'portal_accepted' : mode === 'completed' ? 'uploaded' : 'draft';
      const filePath = `/uploads/statutory/${t.toLowerCase()}-ecr-${fileTag}.txt`;
      const existingReturn = await prisma.statutoryReturn.findFirst({
        where: { companyId, establishmentId, month: monthDate, type: t },
      });
      const statReturn = existingReturn
        ? await prisma.statutoryReturn.update({ where: { id: existingReturn.id }, data: { status, version: 1, filePath } })
        : await prisma.statutoryReturn.create({
            data: {
              companyId, establishmentId, month: monthDate, type: t,
              version: 1, filePath, status, generatedAt: new Date(Date.UTC(pm.year, pm.month - 1, 25, 5, 30)),
            },
          });

      if (mode === 'running') continue; // open month: return only, nothing filed yet

      // Portal submission with acknowledgement number
      const hasSubmission = await prisma.statutorySubmission.findFirst({ where: { returnId: statReturn.id } });
      if (!hasSubmission) {
        await prisma.statutorySubmission.create({
          data: {
            returnId: statReturn.id,
            portalReference: `${t}-${fileTag}-ACK-${100000 + idx * 7 + (t === 'PF' ? 1 : 2)}`,
            documentPath: filePath,
            status: mode === 'history' ? 'accepted' : 'pending',
            submittedAt: new Date(Date.UTC(pm.year, pm.month - 1, 26, 6, 0)),
          },
        });
      }

      // Challan + payment for the filed months
      const dueDate = new Date(Date.UTC(pm.year, pm.month, 15)); // 15th of the following month
      const hasChallan = await prisma.statutoryChallan.findFirst({ where: { returnId: statReturn.id } });
      if (!hasChallan) {
        await prisma.statutoryChallan.create({
          data: {
            returnId: statReturn.id,
            challanNumber: `${t}-CHN-${fileTag}`,
            amount,
            dueDate,
            trrn: mode === 'history' ? `TRRN${fileTag}${t}9988${idx + 1}` : null,
            status: mode === 'history' ? 'paid' : 'awaiting_payment',
            receiptPath: mode === 'history' ? `/uploads/statutory/${t.toLowerCase()}-chn-${fileTag}-receipt.pdf` : null,
          },
        });
      }
      if (mode === 'history') {
        const challan = await prisma.statutoryChallan.findFirst({ where: { returnId: statReturn.id } });
        if (challan) {
          const hasPayment = await prisma.statutoryPayment.findFirst({ where: { challanId: challan.id } });
          if (!hasPayment) {
            await prisma.statutoryPayment.create({
              data: {
                challanId: challan.id,
                paymentReference: `NB-${fileTag}-${t}-${410000 + idx * 3}`,
                amount: challan.amount,
                paymentDate: new Date(dueDate.getTime() - 2 * DAY_MS),
                method: 'NET_BANKING',
                currency: 'INR',
                status: 'verified',
              },
            });
          }
        }
      }

      // Reconciliation
      const hasRecon = await prisma.statutoryReconciliation.findFirst({ where: { returnId: statReturn.id } });
      if (!hasRecon) {
        await prisma.statutoryReconciliation.create({
          data: {
            returnId: statReturn.id,
            status: mode === 'history' ? 'MATCHED' : 'PENDING',
            notes:
              mode === 'history'
                ? 'Contribution ledger matches the paid challan — auto-reconciled.'
                : 'Awaiting portal acknowledgement to reconcile the challan against the ledger.',
          },
        });
      }
    }
  }
  console.log(
    `  Statutory chain ...... ensured (configuration, contributions per employee per month, ` +
      `${ctx.payrollMonths.length * 2} ECR returns — history portal_accepted + paid challans + MATCHED recon, ` +
      `completed month uploaded + awaiting_payment, current month draft)`,
  );
}

// ── 2. RECRUITMENT DEEP PIPELINE ────────────────────────────────────────────
async function seedRecruitmentDeep(ctx: ExtrasContext): Promise<void> {
  const { companyId, employeeIds, deptIds, designationIds } = ctx;
  const ownerId = employeeIds['ZN-001'];
  const hrHeadId = employeeIds['ZN-003'];
  const maaHeadId = employeeIds['ZN-002'];

  // Manpower requisitions with an approval trail
  const MRS = [
    { number: 'ZN-MR-2026-001', dept: 'Production', desig: 'Machine Operator', positions: 2, minExp: 1, maxExp: 3, min: 15000, max: 22000, status: 'APPROVED' as const, loc: 'AMBUR', reason: 'EXPANSION' as const },
    { number: 'ZN-MR-2026-002', dept: 'Quality', desig: 'QA Inspector', positions: 1, minExp: 2, maxExp: 4, min: 20000, max: 28000, status: 'SUBMITTED' as const, loc: 'MAA — Chennai', reason: 'REPLACEMENT' as const },
  ];
  for (const mr of MRS) {
    const existing = await prisma.manpowerRequisition.findFirst({
      where: { companyId, requisitionNumber: mr.number },
    });
    if (existing) continue;
    const req = await prisma.manpowerRequisition.create({
      data: {
        companyId,
        requisitionNumber: mr.number,
        departmentId: deptIds[mr.dept],
        designationId: designationIds[mr.desig],
        requestedById: maaHeadId,
        positionsCount: mr.positions,
        employmentType: 'FULL_TIME',
        location: mr.loc,
        hiringReason: mr.reason as HiringReason,
        requiredSkills: ['Shift operations', 'Safety compliance', 'Teamwork'],
        minExperienceYears: mr.minExp,
        maxExperienceYears: mr.maxExp,
        minSalary: mr.min,
        maxSalary: mr.max,
        justification: `${mr.desig} capacity plan for ${mr.loc} — master demo seed requisition.`,
        status: mr.status as RequisitionStatus,
      },
    });
    const trail: Array<{ action: RequisitionApprovalAction; by: string; comment: string }> =
      mr.status === 'APPROVED'
        ? [
            { action: 'SUBMITTED', by: maaHeadId, comment: 'Requisition submitted for HR review.' },
            { action: 'UNDER_REVIEW', by: hrHeadId, comment: 'Budget verified against the FY plan.' },
            { action: 'APPROVED', by: ownerId, comment: 'Approved — open the job requisition.' },
          ]
        : [{ action: 'SUBMITTED', by: maaHeadId, comment: 'Requisition submitted for HR review.' }];
    for (const t of trail) {
      await prisma.requisitionApproval.create({
        data: {
          companyId, requisitionId: req.id, action: t.action, performedById: t.by,
          comments: t.comment, budgetAmount: mr.max * mr.positions,
        },
      });
    }
  }
  console.log('  Manpower reqs ........ ensured (2 — 1 APPROVED with 3-step trail, 1 SUBMITTED)');

  // Interview rounds + scorecard criteria for the two existing jobs
  const jobCodes = ['ZN-JOB-001', 'ZN-JOB-002'];
  for (const jobCode of jobCodes) {
    const job = await prisma.jobRequisition.findFirst({ where: { companyId, jobCode } });
    if (!job) continue;
    const ROUNDS = [
      { name: 'HR Screening', type: 'HR' as const, seq: 1, mins: 30, criteria: ['Communication', 'Culture fit', 'Stability'] },
      { name: 'Trade Test', type: 'ASSESSMENT' as const, seq: 2, mins: 60, criteria: ['Technical knowledge', 'Safety awareness', 'Practical skill'] },
      { name: 'Manager Round', type: 'MANAGER' as const, seq: 3, mins: 45, criteria: ['Problem solving', 'Team alignment'] },
    ];
    for (const r of ROUNDS) {
      const existing = await prisma.interviewRound.findFirst({
        where: { jobRequisitionId: job.id, name: r.name },
      });
      const round = existing
        ? await prisma.interviewRound.update({ where: { id: existing.id }, data: { type: r.type, sequence: r.seq, durationMinutes: r.mins } })
        : await prisma.interviewRound.create({
            data: {
              companyId, jobRequisitionId: job.id, name: r.name, type: r.type,
              sequence: r.seq, durationMinutes: r.mins, isRequired: true, isActive: true,
            },
          });
      for (let ci = 0; ci < r.criteria.length; ci++) {
        const existingCrit = await prisma.scorecardCriterion.findFirst({
          where: { interviewRoundId: round.id, name: r.criteria[ci] },
        });
        if (!existingCrit) {
          await prisma.scorecardCriterion.create({
            data: { interviewRoundId: round.id, name: r.criteria[ci], weight: 1, maxRating: 5, sequence: ci + 1 },
          });
        }
      }
    }
  }
  console.log('  Interview rounds ..... ensured (3 rounds × 2 jobs with scorecard criteria)');

  // 12 more candidates + applications across every pipeline stage
  const CANDIDATES = [
    ['Arun', 'Mohan', 'arun.mohan.demo@example.test', 'MS Rubber', 'Operator', 2.0, 'Ambur'],
    ['Divya', 'Sri', 'divya.sri.demo@example.test', 'Alpha Polymers', 'QC Trainee', 1.0, 'Chennai'],
    ['Farhan', 'Ali', 'farhan.ali.demo@example.test', 'Metro Freight', 'Supervisor', 3.5, 'Vaniyambadi'],
    ['Gayathri', 'R', 'gayathri.r.demo@example.test', 'Delta QA Labs', 'QA Analyst', 2.2, 'Chennai'],
    ['Harish', 'K', 'harish.k.demo@example.test', 'Sun Motors', 'Field Exec', 1.8, 'Chennai'],
    ['Indira', 'Devi', 'indira.devi.demo@example.test', 'Nova Textiles', 'Merchandiser', 2.7, 'Chennai'],
    ['Jagan', 'M', 'jagan.m.demo@example.test', 'TVS Rubber', 'Operator', 1.5, 'Ambur'],
    ['Kavya', 'S', 'kavya.s.demo@example.test', 'Freshworks BPO', 'Associate', 0.8, 'Chennai'],
    ['Lokesh', 'V', 'lokesh.v.demo@example.test', 'Ambur Leather Works', 'Operator', 2.9, 'Ambur'],
    ['Meera', 'N', 'meera.n.demo@example.test', 'Zoho HR Intern', 'Intern', 0.5, 'Chennai'],
    ['Nandhu', 'R', 'nandhu.r.demo@example.test', 'Sea Port Logistics', 'Coordinator', 2.4, 'Meenambakkam'],
    ['Oviya', 'P', 'oviya.p.demo@example.test', 'Chennai Polymers', 'QC Inspector', 3.1, 'Chennai'],
  ] as const;
  const candidateIds: Record<string, string> = {};
  for (const [first, last, email, company, title, exp, loc] of CANDIDATES) {
    const candidate = await prisma.candidate.upsert({
      where: { companyId_email: { companyId, email } },
      create: {
        companyId, firstName: first, lastName: last, email,
        phone: '+91 96001 11111',
        currentCompany: company, currentTitle: title,
        totalExperienceYears: exp, currentLocation: loc,
      },
      update: {},
    });
    candidateIds[email] = candidate.id;
  }

  const jobByCode: Record<string, string> = {};
  for (const jc of jobCodes) {
    const job = await prisma.jobRequisition.findFirst({ where: { companyId, jobCode: jc } });
    if (job) jobByCode[jc] = job.id;
  }
  const job3 = await prisma.jobRequisition.findFirst({ where: { companyId, jobCode: 'ZN-JOB-003' } });
  const job4 = await prisma.jobRequisition.findFirst({ where: { companyId, jobCode: 'ZN-JOB-004' } });
  if (job3) jobByCode['ZN-JOB-003'] = job3.id;
  if (job4) jobByCode['ZN-JOB-004'] = job4.id;

  // Two extra published jobs (sales + field) so the pipeline has 4 openings
  const EXTRA_JOBS = [
    { jobCode: 'ZN-JOB-003', title: 'Sales Executive — Chennai', dept: 'Sales', desig: 'Sales Executive', loc: 'MAA — Chennai', openings: 1, min: 21000, max: 32000, skills: ['Field sales', 'Distributor management', 'Negotiation'] },
    { jobCode: 'ZN-JOB-004', title: 'Field Officer — Airport Cargo', dept: 'Production', desig: 'Field Officer', loc: 'AIR — Airport', openings: 1, min: 17000, max: 24000, skills: ['Site reporting', 'GPS clock-in', 'Safety SOPs'] },
  ];
  for (const j of EXTRA_JOBS) {
    const existing = await prisma.jobRequisition.findFirst({ where: { companyId, jobCode: j.jobCode } });
    if (existing) continue;
    const deptId = deptIds[j.dept];
    const designationId = designationIds[j.desig];
    if (!deptId || !designationId) {
      console.warn(`  ! Skipping requisition ${j.jobCode} — department "${j.dept}" or designation "${j.desig}" not found`);
      continue;
    }
    await prisma.jobRequisition.create({
      data: {
        companyId, jobCode: j.jobCode, title: j.title,
        departmentId: deptId, designationId: designationId,
        location: j.loc, workplaceType: 'ON_SITE', employmentType: 'FULL_TIME',
        openings: j.openings,
        description: `${j.title} — ZN Synergies Pvt Ltd. Field-facing role with weekly targets.`,
        responsibilities: 'Own the assigned territory, report daily visits, follow SOPs.',
        requirements: 'Any degree, 1-3 years field experience, two-wheeler licence.',
        skills: j.skills, salaryMin: j.min, salaryMax: j.max,
        status: 'PUBLISHED' as JobRequisitionStatus,
        createdById: ownerId, publishedAt: new Date(),
      },
    });
  }

  // Applications across every stage; one HIRED (converted into ZN-025)
  const hiredEmail = CANDIDATES[6][2]; // Jagan M — hired for ZN-JOB-001
  const APPS: Array<{ job: string; email: string; number: string; status: ApplicationStatus; employeeId?: string }> = [
    { job: 'ZN-JOB-001', email: 'arun.mohan.demo@example.test', number: 'ZN-APP-0004', status: 'APPLIED' },
    { job: 'ZN-JOB-001', email: 'lokesh.v.demo@example.test', number: 'ZN-APP-0005', status: 'SCREENING' },
    { job: 'ZN-JOB-001', email: hiredEmail, number: 'ZN-APP-0006', status: 'HIRED' },
    { job: 'ZN-JOB-002', email: 'divya.sri.demo@example.test', number: 'ZN-APP-0007', status: 'OFFER' },
    { job: 'ZN-JOB-002', email: 'gayathri.r.demo@example.test', number: 'ZN-APP-0008', status: 'INTERVIEW' },
    { job: 'ZN-JOB-002', email: 'oviya.p.demo@example.test', number: 'ZN-APP-0009', status: 'REJECTED' },
    { job: 'ZN-JOB-003', email: 'harish.k.demo@example.test', number: 'ZN-APP-0010', status: 'SHORTLISTED' },
    { job: 'ZN-JOB-003', email: 'indira.devi.demo@example.test', number: 'ZN-APP-0011', status: 'OFFER_ACCEPTED' },
    { job: 'ZN-JOB-003', email: 'kavya.s.demo@example.test', number: 'ZN-APP-0012', status: 'WITHDRAWN' },
    { job: 'ZN-JOB-004', email: 'meera.n.demo@example.test', number: 'ZN-APP-0013', status: 'ON_HOLD' },
    { job: 'ZN-JOB-004', email: 'nandhu.r.demo@example.test', number: 'ZN-APP-0014', status: 'SELECTED' },
    { job: 'ZN-JOB-004', email: 'farhan.ali.demo@example.test', number: 'ZN-APP-0015', status: 'APPLIED' },
  ];
  const appIdByNumber: Record<string, string> = {};
  for (const a of APPS) {
    const existing = await prisma.application.findFirst({
      where: { companyId, applicationNumber: a.number },
    });
    if (existing) {
      appIdByNumber[a.number] = existing.id;
      continue;
    }
    const requisitionId = jobByCode[a.job];
    const candidateId = candidateIds[a.email];
    if (!requisitionId || !candidateId) {
      console.warn(
        `  ! Skipping application ${a.number} — requisition ${a.job} or candidate ${a.email} not found`,
      );
      continue;
    }
    try {
      const app = await prisma.application.create({
        data: {
          // Relation-connect form — accepted by every schema variant. Passing
          // the raw companyId/candidateId/jobRequisitionId scalars breaks on
          // deployments whose generated client predates the Application scalar
          // FKs (PrismaClientValidationError: "Argument `company` is missing").
          company: { connect: { id: companyId } },
          jobRequisition: { connect: { id: requisitionId } },
          candidate: { connect: { id: candidateId } },
          applicationNumber: a.number,
          status: a.status,
          // Omitted relation = null FK (the HIRED application links to ZN-025)
          ...(a.status === 'HIRED' && employeeIds['ZN-025']
            ? { employee: { connect: { id: employeeIds['ZN-025'] } } }
            : {}),
          coverLetter: 'Master demo seed application.',
        },
      });
      appIdByNumber[a.number] = app.id;
      await prisma.candidateActivity.create({
        data: {
          companyId, applicationId: app.id,
          type: 'APPLICATION_CREATED' as CandidateActivityType,
          title: 'Application received',
          performedById: null,
          metadata: { source: 'GLOBIZHUB_CAREERS', seed: 'master-seed-extras' },
        },
      });
    } catch (err) {
      console.warn(
        `  ! Application ${a.number} not seeded: ${(err as Error).message.split('\n')[0]}`,
      );
    }
  }
  console.log(`  Applications ......... ensured (${APPS.length} more across all stages incl. 1 HIRED → ZN-025)`);

  // Interviews: completed (with scorecards + evaluations) and upcoming
  const interviewPlan: Array<{ number: string; round: 1 | 2 | 3; status: InterviewStatus; daysFromNow: number }> = [
    { number: 'ZN-APP-0006', round: 2, status: 'COMPLETED', daysFromNow: -9 },
    { number: 'ZN-APP-0008', round: 2, status: 'COMPLETED', daysFromNow: -4 },
    { number: 'ZN-APP-0007', round: 3, status: 'SCHEDULED', daysFromNow: 2 },
    { number: 'ZN-APP-0010', round: 1, status: 'SCHEDULED', daysFromNow: 3 },
  ];
  for (const plan of interviewPlan) {
    const applicationId = appIdByPlan(plan.number, appIdByNumber);
    if (!applicationId) continue;
    const app = await prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) continue;
    const round = await prisma.interviewRound.findFirst({
      where: { jobRequisitionId: app.jobRequisitionId, sequence: plan.round },
    });
    if (!round) continue;
    const existingInterview = await prisma.interview.findFirst({
      where: { applicationId, interviewRoundId: round.id },
    });
    if (existingInterview) continue;
    const scheduledAt = new Date(Date.now() + plan.daysFromNow * DAY_MS);
    scheduledAt.setUTCHours(4, 30, 0, 0); // 10:00 IST
    const interview = await prisma.interview.create({
      data: {
        companyId, applicationId, interviewRoundId: round.id,
        scheduledAt, durationMinutes: round.durationMinutes,
        timezone: 'Asia/Kolkata',
        mode: 'GOOGLE_MEET' as InterviewMode,
        meetingLink: plan.status === 'SCHEDULED' ? 'https://meet.example.test/zn-demo-round' : null,
        status: plan.status,
        notes: plan.status === 'COMPLETED' ? 'Candidate performed well on the trade test.' : null,
      },
    });
    const interviewerId = plan.round === 1 ? hrHeadId : maaHeadId;
    await prisma.interviewInterviewer.upsert({
      where: { interviewId_employeeId: { interviewId: interview.id, employeeId: interviewerId } },
      create: { interviewId: interview.id, employeeId: interviewerId, role: 'PRIMARY' as InterviewerRole },
      update: {},
    });
    if (plan.status === 'COMPLETED') {
      const criteria = await prisma.scorecardCriterion.findMany({ where: { interviewRoundId: round.id }, orderBy: { sequence: 'asc' } });
      const hasScorecard = await prisma.interviewScorecard.findFirst({ where: { interviewId: interview.id } });
      if (!hasScorecard) {
        const scorecard = await prisma.interviewScorecard.create({
          data: {
            companyId, interviewId: interview.id, interviewerId,
            overallRating: 4.2, recommendation: 'YES' as ScorecardRecommendation,
            strengths: 'Hands-on with machines; clear on safety SOPs.',
            concerns: 'Needs shift-adaptability coaching.',
            sharedFeedback: 'Positive panel feedback — proceed to the next round.',
            isSubmitted: true, submittedAt: new Date(scheduledAt.getTime() + 3 * 3600_000),
          },
        });
        for (let ci = 0; ci < criteria.length; ci++) {
          await prisma.scorecardEvaluation.upsert({
            where: { scorecardId_criterionId: { scorecardId: scorecard.id, criterionId: criteria[ci].id } },
            create: { scorecardId: scorecard.id, criterionId: criteria[ci].id, rating: 3.5 + ((ci + plan.daysFromNow + 10) % 3) * 0.5, comment: null },
            update: {},
          });
        }
        await prisma.candidateActivity.create({
          data: {
            companyId, applicationId,
            type: 'INTERVIEW_COMPLETED' as CandidateActivityType,
            title: `${round.name} completed — scored 4.2/5`,
            performedById: interviewerId,
          },
        });
      }
    }
  }
  console.log('  Interviews ........... ensured (4 — 2 COMPLETED with submitted scorecards, 2 SCHEDULED)');

  // Offers: one ACCEPTED (hired), one SENT
  const OFFERS = [
    { number: 'ZN-APP-0006', offerCode: 'ZN-OFFER-2026-001', status: 'ACCEPTED' as OfferStatus, employeeCodeTarget: 'ZN-025' },
    { number: 'ZN-APP-0011', offerCode: 'ZN-OFFER-2026-002', status: 'SENT' as OfferStatus, employeeCodeTarget: null },
  ];
  for (const o of OFFERS) {
    const applicationId = appIdByPlan(o.number, appIdByNumber);
    if (!applicationId) continue;
    const app = await prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) continue;
    const existingOffer = await prisma.jobOffer.findUnique({ where: { applicationId } });
    if (existingOffer) continue;
    const gross = 21000;
    const basic = Math.round(gross * 0.4);
    const hra = Math.round(gross * 0.2);
    const offer = await prisma.jobOffer.create({
      data: {
        companyId, applicationId, candidateId: app.candidateId,
        jobRequisitionId: app.jobRequisitionId,
        offerCode: o.offerCode, currentVersion: 1,
        status: o.status, createdById: hrHeadId,
        approvedById: o.status === 'ACCEPTED' ? ownerId : null,
        approvedAt: o.status === 'ACCEPTED' ? new Date(Date.now() - 6 * DAY_MS) : null,
        sentAt: new Date(Date.now() - 5 * DAY_MS),
        respondedAt: o.status === 'ACCEPTED' ? new Date(Date.now() - 2 * DAY_MS) : null,
      },
    });
    await prisma.jobOfferVersion.create({
      data: {
        jobOfferId: offer.id, version: 1, status: o.status,
        basicSalary: basic, hra,
        conveyanceAllowance: 1600, medicalAllowance: 1250,
        specialAllowance: Math.max(0, gross - basic - hra - 1600 - 1250),
        grossMonthly: gross,
        pfContribution: Math.round(Math.min(basic, 25000) * 0.12),
        professionalTax: 200,
        netMonthly: gross - Math.round(Math.min(basic, 25000) * 0.12) - 200,
        annualBaseSalary: basic * 12,
        annualGross: gross * 12,
        totalCtc: gross * 12,
        joiningDate: new Date(Date.now() + 10 * DAY_MS),
        expiryDate: new Date(Date.now() + 17 * DAY_MS),
        departmentId: deptIds.Production,
        designationId: designationIds['Machine Operator'],
        probationDurationMonths: 3, noticePeriodDays: 30,
        reportingManagerId: maaHeadId,
        workplaceType: 'ON_SITE',
        termsAndConditions: 'Standard ZN Synergies offer terms — see the employee handbook.',
      },
    });
    await prisma.candidateActivity.create({
      data: {
        companyId, applicationId,
        type: o.status === 'ACCEPTED' ? 'OFFER_ACCEPTED' as CandidateActivityType : 'OFFER_SENT' as CandidateActivityType,
        title: o.status === 'ACCEPTED' ? 'Offer accepted by candidate' : 'Offer sent to candidate',
        performedById: hrHeadId,
      },
    });
  }
  console.log('  Offers ............... ensured (2 with salary versions — 1 ACCEPTED, 1 SENT)');

  // Employee conversion: the hired candidate is now ZN-025
  const hiredAppId = appIdByPlan('ZN-APP-0006', appIdByNumber);
  if (hiredAppId) {
    const app = await prisma.application.findUnique({ where: { id: hiredAppId } });
    if (app) {
      const existingConversion = await prisma.employeeConversion.findUnique({ where: { applicationId: app.id } });
      if (!existingConversion) {
        await prisma.employeeConversion.create({
          data: {
            companyId, applicationId: app.id, candidateId: app.candidateId,
            employeeId: employeeIds['ZN-025'], convertedById: hrHeadId,
          },
        });
        await prisma.candidateActivity.create({
          data: {
            companyId, applicationId: app.id,
            type: 'EMPLOYEE_CREATED' as CandidateActivityType,
            title: 'Candidate converted — employee ZN-025 created and activated',
            performedById: hrHeadId,
          },
        });
      }
    }
  }
  console.log('  Conversion ........... ensured (ZN-JOB-001 hire → ZN-025 linked via EmployeeConversion)');
}

/** appIdByPlan helper — resolves an application number to its id. */
function appIdByPlan(number: string, appIdByNumber: Record<string, string>): string | null {
  return appIdByNumber[number] ?? null;
}

// ── 3. APPRAISAL DEPTH (goals, 360° feedback, outcomes) ─────────────────────
async function seedAppraisalDepth(ctx: ExtrasContext): Promise<void> {
  const { companyId, employeeIds } = ctx;
  const hrHeadId = employeeIds['ZN-003'];
  const activeCycle = await prisma.appraisalCycle.findFirst({
    where: { companyId, name: 'H2 Appraisal — Oct 2026 to Mar 2027' },
  });
  if (activeCycle) {
    const GOAL_TEMPLATES: Array<[string, string, string, string]> = [
      ['Reduce machine downtime', 'Production Efficiency', 'Downtime below 4% of shift hours', 'Increase preventive-maintenance compliance'],
      ['Zero safety incidents in zone', 'Safety & Compliance', '0 reportable incidents', 'Complete weekly toolbox talks'],
      ['First-pass QA yield ≥ 97%', 'Quality', 'FPY ≥ 97% on assigned line', 'Cut rework hours per batch'],
      ['Distributor coverage 100%', 'Sales', 'All assigned distributors visited weekly', 'Grow repeat orders by 10%'],
      ['Payroll inputs on time', 'HR Operations', 'Inputs before the 24th cut-off', 'Zero escalations from Finance'],
      ['Books closed by day 5', 'Finance', 'Month-end books closed within 5 days', 'Zero audit queries on entries'],
    ];
    const codes = Object.keys(employeeIds).slice(0, 24);
    let goalCount = 0;
    for (const code of codes) {
      const employeeId = employeeIds[code];
      const idx = Number(code.slice(-3));
      for (let g = 0; g < 2; g++) {
        const t = GOAL_TEMPLATES[(idx + g) % GOAL_TEMPLATES.length];
        const title = t[0];
        const existing = await prisma.appraisalGoal.findFirst({
          where: { cycleId: activeCycle.id, employeeId, title },
        });
        if (existing) continue;
        await prisma.appraisalGoal.create({
          data: {
            cycleId: activeCycle.id, companyId, employeeId,
            title, kra: t[1], description: t[3], target: t[2],
            weight: g === 0 ? 40 : 30,
            progress: 20 + ((idx * 7 + g * 13) % 60),
            status: 'ACTIVE' as AppraisalGoalStatus,
            dueDate: activeCycle.periodEnd,
            approvedAt: new Date(activeCycle.periodStart.getTime() + 5 * DAY_MS),
          },
        });
        goalCount++;
      }
    }
    console.log(`  Appraisal goals ...... ensured (${goalCount} ACTIVE goals × 24 employees in the H2 cycle)`);

    // 360° feedback
    const FEEDBACK = [
      { about: 'ZN-013', from: 'ZN-020', rating: 4.6, strengths: 'Extremely thorough inspection checklists.', improvements: 'Could delegate more on audit days.' },
      { about: 'ZN-013', from: 'ZN-010', rating: 4.2, strengths: 'Patient trainer during line audits.', improvements: 'Faster sign-off on borderline batches.' },
      { about: 'ZN-006', from: 'ZN-017', rating: 4.4, strengths: 'Very responsive to employee queries.', improvements: 'Weekly update mails would help.' },
    ];
    for (const f of FEEDBACK) {
      await prisma.appraisalFeedback.upsert({
        where: {
          cycleId_aboutEmployeeId_fromEmployeeId: {
            cycleId: activeCycle.id, aboutEmployeeId: employeeIds[f.about], fromEmployeeId: employeeIds[f.from],
          },
        },
        create: {
          cycleId: activeCycle.id, companyId,
          aboutEmployeeId: employeeIds[f.about], fromEmployeeId: employeeIds[f.from],
          rating: f.rating, strengths: f.strengths, improvements: f.improvements,
          anonymous: false,
        },
        update: { rating: f.rating },
      });
    }
    console.log('  Appraisal feedback ... ensured (3 peer reviews — 360° feedback rows)');
  }

  // Outcomes on acknowledged reviews of the completed H1 cycle
  const h1 = await prisma.appraisalCycle.findFirst({
    where: { companyId, name: 'H1 Appraisal — Apr to Sep 2026' },
  });
  if (h1) {
    const OUTCOMES = [
      { code: 'ZN-013', type: 'SALARY_REVISION' as const, percent: 8, description: 'Merit increase for QA leadership.', bonus: null as number | null },
      { code: 'ZN-010', type: 'BONUS' as const, percent: null, description: 'Performance bonus for supervision rating.', bonus: 15000 },
    ];
    for (const o of OUTCOMES) {
      const review = await prisma.appraisalReview.findFirst({
        where: { cycleId: h1.id, employeeId: employeeIds[o.code], status: 'ACKNOWLEDGED' },
      });
      if (!review) continue;
      const existing = await prisma.appraisalOutcome.findFirst({ where: { reviewId: review.id } });
      if (existing) continue;
      await prisma.appraisalOutcome.create({
        data: {
          reviewId: review.id, companyId, type: o.type, status: 'APPROVED',
          description: o.description, revisionPercent: o.percent,
          bonusAmount: o.bonus,
          effectiveDate: new Date(h1.periodEnd.getTime() + 30 * DAY_MS),
          recordedBy: employeeIds['ZN-001'],
        },
      });
    }
    console.log('  Appraisal outcomes ... ensured (SALARY_REVISION 8% + BONUS ₹15,000 — APPROVED)');
  }
}

// ── 4. ENGAGEMENT EXTRAS ────────────────────────────────────────────────────
async function seedEngagementExtras(ctx: ExtrasContext): Promise<void> {
  const { companyId, employeeIds, branchIds, shiftIds } = ctx;
  const ownerId = employeeIds['ZN-001'];
  const hrHeadId = employeeIds['ZN-003'];
  const maaHeadId = employeeIds['ZN-002'];
  const financeId = employeeIds['ZN-007'];
  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYear = now.getFullYear();

  // ---- Assets fleet + maintenance logs ----
  const catFurniture = await prisma.assetCategory.upsert({
    where: { companyId_name: { companyId, name: 'Furniture' } },
    create: { companyId, name: 'Furniture', description: 'Office and factory furniture' },
    update: {},
  });
  const catVehicle = await prisma.assetCategory.upsert({
    where: { companyId_name: { companyId, name: 'Vehicle' } },
    create: { companyId, name: 'Vehicle', description: 'Two-wheelers and site vehicles' },
    update: {},
  });
  void catFurniture;
  const EXTRA_ASSETS: Array<{ tag: string; name: string; cat: string; brand: string; model: string; cost: number; status: string; assignee?: string; overdue?: boolean }> = [
    { tag: 'ZN-AST-007', name: 'Godrej Ergonomic Chair', cat: 'Furniture', brand: 'Godrej', model: 'Interio Glider', cost: 12500, status: 'AVAILABLE' },
    { tag: 'ZN-AST-008', name: 'Honda Activa 6G', cat: 'Vehicle', brand: 'Honda', model: 'Activa 6G', cost: 88000, status: 'ASSIGNED', assignee: 'ZN-009' },
    { tag: 'ZN-AST-009', name: 'Bajaj Pulsar 125', cat: 'Vehicle', brand: 'Bajaj', model: 'Pulsar 125', cost: 82000, status: 'ASSIGNED', assignee: 'ZN-018' },
    { tag: 'ZN-AST-010', name: 'Dell 24" Monitor', cat: 'IT Equipment', brand: 'Dell', model: 'SE2422H', cost: 10500, status: 'ASSIGNED', assignee: 'ZN-006' },
    { tag: 'ZN-AST-011', name: 'Safety Goggles (Box of 10)', cat: 'Safety Equipment', brand: 'Karam', model: 'ES009', cost: 1400, status: 'AVAILABLE' },
    { tag: 'ZN-AST-012', name: 'Fire Extinguisher 6kg ABC', cat: 'Safety Equipment', brand: 'Safex', model: 'ABC-6', cost: 3200, status: 'ASSIGNED', assignee: 'ZN-024' },
    { tag: 'ZN-AST-013', name: 'Workshop Bench + Vise', cat: 'Furniture', brand: 'Local', model: 'WB-6FT', cost: 18500, status: 'AVAILABLE' },
    { tag: 'ZN-AST-014', name: 'TVS Sport Bike', cat: 'Vehicle', brand: 'TVS', model: 'Sport 110', cost: 74000, status: 'ASSIGNED', assignee: 'ZN-019', overdue: true },
    { tag: 'ZN-AST-015', name: 'Honda Shine', cat: 'Vehicle', brand: 'Honda', model: 'Shine 125', cost: 79000, status: 'ASSIGNED', assignee: 'ZN-021' },
    { tag: 'ZN-AST-016', name: 'Lenovo ThinkPad E14', cat: 'IT Equipment', brand: 'Lenovo', model: 'E14 Gen5', cost: 66000, status: 'ASSIGNED', assignee: 'ZN-007' },
    { tag: 'ZN-AST-017', name: 'Epson Projector EB-X51', cat: 'IT Equipment', brand: 'Epson', model: 'EB-X51', cost: 58000, status: 'ASSIGNED', assignee: 'ZN-002' },
    { tag: 'ZN-AST-018', name: 'Old Deep Freezer (Retired)', cat: 'Furniture', brand: 'Voltas', model: 'DF-300', cost: 42000, status: 'RETIRED' },
  ];
  let newAssets = 0;
  for (const a of EXTRA_ASSETS) {
    const existing = await prisma.asset.findUnique({
      where: { companyId_assetTag: { companyId, assetTag: a.tag } },
    });
    if (existing) continue;
    const catId =
      a.cat === 'Furniture' ? catFurniture.id
        : a.cat === 'Vehicle' ? catVehicle.id
          : (await prisma.assetCategory.findFirst({ where: { companyId, name: a.cat } }))?.id ?? null;
    const asset = await prisma.asset.create({
      data: {
        companyId, assetTag: a.tag, name: a.name, categoryId: catId,
        brand: a.brand, model: a.model, serialNumber: `SN-${a.tag}`,
        purchaseDate: new Date(now.getTime() - 120 * DAY_MS),
        purchaseCost: a.cost, status: a.status as never, condition: a.status === 'RETIRED' ? 'DAMAGED' : 'GOOD',
        location: 'MAA — Chennai',
        currentAssigneeId: a.assignee ? employeeIds[a.assignee] : null,
      },
    });
    newAssets++;
    if (a.assignee) {
      await prisma.assetAssignment.create({
        data: {
          companyId, assetId: asset.id, employeeId: employeeIds[a.assignee],
          assignedAt: new Date(now.getTime() - 150 * DAY_MS),
          dueReturnDate: a.overdue ? new Date(now.getTime() - 20 * DAY_MS) : new Date(now.getTime() + 200 * DAY_MS),
          status: a.overdue ? 'OVERDUE' : 'ASSIGNED',
          notes: a.overdue ? 'Return pending — employee on long leave.' : null,
        },
      });
    }
  }
  const boltService = await prisma.asset.findUnique({ where: { companyId_assetTag: { companyId, assetTag: 'ZN-AST-005' } } });
  if (boltService) {
    const hasLog = await prisma.assetMaintenanceLog.findFirst({ where: { assetId: boltService.id } });
    if (!hasLog) {
      await prisma.assetMaintenanceLog.create({
        data: { assetId: boltService.id, type: 'REPAIR', description: 'Chuck replaced after bearing failure.', vendor: 'Bosch Service Center Chennai', cost: 2400, scheduledDate: new Date(now.getTime() - 10 * DAY_MS), status: 'IN_PROGRESS' },
      });
    }
  }
  const activa = await prisma.asset.findUnique({ where: { companyId_assetTag: { companyId, assetTag: 'ZN-AST-008' } } });
  if (activa) {
    const hasLog = await prisma.assetMaintenanceLog.findFirst({ where: { assetId: activa.id } });
    if (!hasLog) {
      await prisma.assetMaintenanceLog.create({
        data: { assetId: activa.id, type: 'SERVICE', description: 'Periodic service — oil and brake check.', vendor: 'Honda Service Guindy', cost: 1800, scheduledDate: new Date(now.getTime() - 25 * DAY_MS), completedDate: new Date(now.getTime() - 24 * DAY_MS), status: 'COMPLETED' },
      });
    }
  }
  console.log(`  Assets ............... ensured (+${newAssets} vehicles/furniture/IT — fleet of 18, 1 OVERDUE return, maintenance logs)`);

  // ---- Training extras (materials, certificates, evaluation, expense, approval) ----
  const plan = await prisma.trainingPlan.findFirst({ where: { companyId, planNumber: 'ZN-PLAN-2026-SAFETY' } });
  const posh = await prisma.trainingProgram.findFirst({ where: { companyId, programCode: 'ZN-TP-POSH' } });
  if (plan && posh) {
    const MATERIALS = [
      { title: 'POSH Policy Deck 2026', url: '/uploads/training/posh-deck-2026.pdf', type: 'pdf', size: 1_800_000 },
      { title: 'QA Inspection Checklist', url: '/uploads/training/qa-checklist.xlsx', type: 'xlsx', size: 90_000 },
      { title: 'Factory Safety Induction Video', url: '/uploads/training/safety-induction.mp4', type: 'mp4', size: 48_000_000 },
    ];
    for (const m of MATERIALS) {
      const has = await prisma.trainingMaterial.findFirst({ where: { programId: posh.id, title: m.title } });
      if (!has) {
        await prisma.trainingMaterial.create({
          data: { companyId, programId: posh.id, title: m.title, fileUrl: m.url, fileType: m.type, fileSize: m.size, description: 'Master demo seed training material.' },
        });
      }
    }
    const CERTS = [
      { code: 'ZN-010', num: 'TRN-CERT-2026-0001', title: 'POSH Awareness — Certificate of Completion' },
      { code: 'ZN-013', num: 'TRN-CERT-2026-0002', title: 'POSH Awareness — Certificate of Completion' },
    ];
    for (const c of CERTS) {
      const has = await prisma.trainingCertificate.findFirst({ where: { companyId, certificateNumber: c.num } });
      if (!has) {
        await prisma.trainingCertificate.create({
          data: {
            companyId, employeeId: employeeIds[c.code], planId: plan.id,
            title: c.title, certificateNumber: c.num,
            issuingOrganization: 'ZN Synergies Pvt Ltd (internal)',
            issueDate: plan.endDate ?? new Date(now.getTime() - 30 * DAY_MS),
            verificationStatus: 'VERIFIED', verifiedById: hrHeadId, verifiedAt: new Date(now.getTime() - 20 * DAY_MS),
          },
        });
      }
    }
    const evalEnrollment = await prisma.trainingEnrollment.findFirst({ where: { planId: plan.id, employeeId: employeeIds['ZN-010'] } });
    if (evalEnrollment) {
      const hasEval = await prisma.trainingEvaluation.findFirst({ where: { planId: plan.id, employeeId: employeeIds['ZN-010'] } });
      if (!hasEval) {
        await prisma.trainingEvaluation.create({
          data: {
            companyId, planId: plan.id, enrollmentId: evalEnrollment.id,
            employeeId: employeeIds['ZN-010'], evaluatorId: hrHeadId,
            competenciesAchieved: ['Factory Safety Compliance'],
            trainingEffectivenessRating: 4,
            businessImpact: 'Near-miss reporting improved on the AMBUR morning shift.',
            remainingGaps: 'Confined-space SOP still needs a refresher.',
            managerEvaluationNotes: 'Applied the training on the floor immediately; recommend the Level-2 QA program next quarter.',
            employeeFeedbackSummary: 'Sessions were practical; liked the incident role-play.',
            recommendedOutcome: 'CONTINUE_CURRENT_ROLE', actionStatus: 'CLOSED',
          },
        });
      }
    }
    const hasExpense = await prisma.trainingExpense.findFirst({ where: { planId: plan.id, expenseCategory: 'MATERIALS' } });
    if (!hasExpense) {
      await prisma.trainingExpense.create({
        data: { companyId, planId: plan.id, expenseCategory: 'MATERIALS', amount: 4500, description: 'Printed handouts and safety posters for the drive.' },
      });
    }
    const hasApproval = await prisma.trainingApproval.findFirst({ where: { planId: plan.id } });
    if (!hasApproval) {
      await prisma.trainingApproval.create({
        data: { companyId, planId: plan.id, approverId: ownerId, approvalType: 'PLAN_SUBMISSION', status: 'APPROVED', comments: 'Approved — compliance-mandatory drive.', actionDate: new Date(now.getTime() - 40 * DAY_MS) },
      });
    }
  }
  console.log('  Training extras ...... ensured (3 materials, 2 certificates, 1 evaluation, 1 expense, 1 approval)');

  // ---- Insurance schemes + enrollments ----
  const SCHEMES = [
    { name: 'Star Group Health — ZN', type: 'HEALTH', provider: 'Star Health', taxSection: '80D', premium: 1500 },
    { name: 'ZN Term Life Cover', type: 'LIC', provider: 'LIC India', taxSection: '80C', premium: 1200 },
  ];
  const schemeIds: Record<string, string> = {};
  for (const s of SCHEMES) {
    const existing = await prisma.insuranceScheme.findFirst({ where: { companyId, name: s.name } });
    const scheme = existing
      ? await prisma.insuranceScheme.update({ where: { id: existing.id }, data: { schemeType: s.type as never, provider: s.provider, taxSection: s.taxSection, defaultPremium: s.premium, active: true } })
      : await prisma.insuranceScheme.create({
          data: { companyId, name: s.name, schemeType: s.type as never, provider: s.provider, taxSection: s.taxSection, defaultPremium: s.premium, description: 'Master demo seed insurance scheme.', active: true },
        });
    schemeIds[s.name] = scheme.id;
  }
  const enrollees = Object.keys(employeeIds).slice(0, 10);
  for (let i = 0; i < enrollees.length; i++) {
    const code = enrollees[i];
    const schemeName = i % 2 === 0 ? SCHEMES[0].name : SCHEMES[1].name;
    const schemeId = schemeIds[schemeName];
    const policyNumber = `ZN-POL-${code}`;
    await prisma.employeeInsurance.upsert({
      where: { employeeId_schemeId_policyNumber: { employeeId: employeeIds[code], schemeId, policyNumber } },
      create: {
        companyId, employeeId: employeeIds[code], schemeId, policyNumber,
        monthlyPremium: SCHEMES.find((s) => s.name === schemeName)!.premium,
        startDate: new Date(curYear - 1, 3, 1),
        status: 'ACTIVE',
      },
      update: {},
    });
  }
  console.log('  Insurance ............ ensured (2 schemes, 10 ACTIVE enrollments)');

  // ---- Helpdesk tickets + messages ----
  const platformUser = await prisma.platformUser.findFirst();
  const TICKETS = [
    { num: 'TCK-1001', code: 'ZN-003', subject: 'Payslip PDF shows old designation', category: 'PAYROLL', priority: 'HIGH', status: 'IN_PROGRESS' },
    { num: 'TCK-1002', code: 'ZN-007', subject: 'Bulk ECR export times out for 60 employees', category: 'PAYROLL', priority: 'URGENT', status: 'OPEN' },
    { num: 'TCK-1003', code: 'ZN-009', subject: 'GPS clock-in drifts at Ambur site', category: 'ATTENDANCE', priority: 'MEDIUM', status: 'WAITING_FOR_CUSTOMER' },
    { num: 'TCK-1004', code: 'ZN-006', subject: 'Add NIC leave type to policies', category: 'GENERAL', priority: 'LOW', status: 'RESOLVED' },
    { num: 'TCK-1005', code: 'ZN-001', subject: 'Invoice GSTIN mismatch on November bill', category: 'BILLING', priority: 'HIGH', status: 'CLOSED' },
    { num: 'TCK-1006', code: 'ZN-013', subject: 'Face-recognition clock-in rejects glasses', category: 'ATTENDANCE', priority: 'MEDIUM', status: 'OPEN' },
  ];
  for (const t of TICKETS) {
    const existing = await prisma.supportTicket.findUnique({ where: { ticketNumber: t.num } });
    if (existing) continue;
    const ticket = await prisma.supportTicket.create({
      data: {
        ticketNumber: t.num, companyId, creatorId: employeeIds[t.code],
        subject: t.subject, category: t.category,
        priority: t.priority as never, status: t.status as never,
      },
    });
    await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id, senderType: 'EMPLOYEE', senderId: employeeIds[t.code],
        senderName: t.code, message: `${t.subject} — reported from the master demo seed. Steps and screenshots attached in the ticket thread.`,
      },
    });
    if ((t.status === 'RESOLVED' || t.status === 'CLOSED') && platformUser) {
      await prisma.ticketMessage.create({
        data: {
          ticketId: ticket.id, senderType: 'PLATFORM_USER', senderId: platformUser.id,
          senderName: 'GlobizHR Support', message: 'Fixed in v3.19.2 — please verify from your side and reopen if needed. Thank you!',
        },
      });
    }
  }
  console.log(`  Helpdesk ............. ensured (6 tickets TCK-1001..1006 with message threads)`);

  // ---- Surveys with responses ----
  const survey1 = await prisma.survey.findFirst({ where: { companyId, title: 'Q4 2026 Engagement Pulse' } });
  let s1 = survey1;
  if (!s1) {
    s1 = await prisma.survey.create({
      data: {
        companyId, title: 'Q4 2026 Engagement Pulse',
        description: '3 questions · anonymous · takes 2 minutes. Results go to the HR Head and the Director.',
        status: 'PUBLISHED' as SurveyStatus, anonymous: true,
        dueDate: new Date(now.getTime() + 12 * DAY_MS),
      },
    });
    const qDefs = [
      { order: 1, text: 'How likely are you to recommend ZN Synergies as a workplace?', type: 'RATING' as SurveyQuestionType, options: ['1', '2', '3', '4', '5'] },
      { order: 2, text: 'Do you have the tools and equipment to do your job well?', type: 'YESNO' as SurveyQuestionType, options: [] },
      { order: 3, text: 'What is one thing we should improve next quarter?', type: 'TEXT' as SurveyQuestionType, options: [] },
    ];
    const questionIds: string[] = [];
    for (const q of qDefs) {
      const question = await prisma.surveyQuestion.create({ data: { surveyId: s1.id, order: q.order, text: q.text, type: q.type, options: q.options, required: true } });
      questionIds.push(question.id);
    }
    const respondents = Object.keys(employeeIds).slice(0, 25);
    const IMPROVEMENTS = [
      'Night-shift canteen timings could start earlier.',
      'More frequent safety-drill communication.',
      'Faster expense reimbursements.',
    ];
    for (let i = 0; i < respondents.length; i++) {
      const employeeId = employeeIds[respondents[i]];
      const response = await prisma.surveyResponse.upsert({
        where: { surveyId_employeeId: { surveyId: s1.id, employeeId } },
        create: { surveyId: s1.id, employeeId, submittedAt: new Date(now.getTime() - (i % 5) * DAY_MS) },
        update: {},
      });
      const rating = String(3 + (i % 3));
      await prisma.surveyAnswer.upsert({ where: { responseId_questionId: { responseId: response.id, questionId: questionIds[0] } }, create: { responseId: response.id, questionId: questionIds[0], value: rating }, update: {} });
      await prisma.surveyAnswer.upsert({ where: { responseId_questionId: { responseId: response.id, questionId: questionIds[1] } }, create: { responseId: response.id, questionId: questionIds[1], value: i % 4 === 0 ? 'No' : 'Yes' }, update: {} });
      await prisma.surveyAnswer.upsert({ where: { responseId_questionId: { responseId: response.id, questionId: questionIds[2] } }, create: { responseId: response.id, questionId: questionIds[2], value: IMPROVEMENTS[i % 3] }, update: {} });
    }
  }
  console.log('  Surveys .............. ensured (Q4 Engagement Pulse PUBLISHED with 25 anonymous responses)');

  // ---- Messaging: 1 direct + 1 group conversation ----
  const directExists = await prisma.conversation.findFirst({
    where: { companyId, type: 'DIRECT', participants: { some: { employeeId: employeeIds['ZN-006'] } } },
  });
  if (!directExists) {
    const direct = await prisma.conversation.create({ data: { companyId, type: 'DIRECT', createdBy: employeeIds['ZN-006'] } });
    await prisma.conversationParticipant.create({ data: { conversationId: direct.id, employeeId: employeeIds['ZN-006'], isAdmin: true } });
    await prisma.conversationParticipant.create({ data: { conversationId: direct.id, employeeId: employeeIds['ZN-003'] } });
    const DIRECT_MSGS = [
      ['ZN-006', 'Hi ma\'am — ZN-014\'s earned-leave request for 3 days is pending with you.'],
      ['ZN-003', 'Thanks for flagging. Approving it now — village festival visit.'],
      ['ZN-006', 'Also, ZN-059 and ZN-060 joined this month — their UANs are generated.'],
      ['ZN-003', 'Great. Please link them to the TN establishment profile.'],
      ['ZN-006', 'Done. Their ESIC IPs are pending — gross is under ₹21,000.'],
    ];
    for (let i = 0; i < DIRECT_MSGS.length; i++) {
      await prisma.message.create({ data: { conversationId: direct.id, senderId: employeeIds[DIRECT_MSGS[i][0]], body: DIRECT_MSGS[i][1], createdAt: new Date(now.getTime() - (DIRECT_MSGS.length - i) * 3_600_000) } });
    }
  }
  const groupExists = await prisma.conversation.findFirst({
    where: { companyId, type: 'GROUP', title: 'MAA — Chennai Staff' },
  });
  if (!groupExists) {
    const group = await prisma.conversation.create({ data: { companyId, type: 'GROUP', title: 'MAA — Chennai Staff', createdBy: employeeIds['ZN-002'] } });
    const GROUP_MEMBERS = ['ZN-001', 'ZN-002', 'ZN-003', 'ZN-006', 'ZN-007', 'ZN-008', 'ZN-013', 'ZN-020'];
    for (const m of GROUP_MEMBERS) {
      await prisma.conversationParticipant.create({ data: { conversationId: group.id, employeeId: employeeIds[m], isAdmin: m === 'ZN-002' } });
    }
    const GROUP_MSGS = [
      ['ZN-002', 'Team — December production plan is up 8%. Morning shift starts 06:00 sharp from Monday.'],
      ['ZN-013', 'QA rota updated for the new line. ZN-020 covers Tue/Thu.'],
      ['ZN-008', 'Reimbursement cut-off reminder: claims before 20th please.'],
      ['ZN-003', 'Safety drill this Friday 15:00 — attendance will be marked OD.'],
      ['ZN-001', 'Good momentum team. Keep the ECR filings on schedule.'],
    ];
    for (let i = 0; i < GROUP_MSGS.length; i++) {
      await prisma.message.create({ data: { conversationId: group.id, senderId: employeeIds[GROUP_MSGS[i][0]], body: GROUP_MSGS[i][1], createdAt: new Date(now.getTime() - (GROUP_MSGS.length - i) * 7_200_000) } });
    }
  }
  console.log('  Messaging ............ ensured (1 DIRECT thread HR↔exec, 1 GROUP "MAA — Chennai Staff" with 10 messages)');

  // ---- Schedules for the next 14 days + shift swaps + corrections ----
  const employees = await prisma.employee.findMany({
    where: { companyId },
    select: { id: true, branchId: true },
  });
  const branchKeyById = new Map(Object.entries(branchIds).map(([k, v]) => [v, k]));
  // Build the schedule: every employee × next 14 days, Sundays off, shift by branch
  let scheduleCount = 0;
  for (let dOffset = 0; dOffset < 14; dOffset++) {
    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + dOffset));
    const isSundayDate = date.getUTCDay() === 0;
    for (let i = 0; i < employees.length; i++) {
      const emp = employees[i];
      const branchKey = branchKeyById.get(emp.branchId ?? '') ?? 'MAA';
      const shiftName = branchKey === 'AMBUR' ? 'Morning' : branchKey === 'AIR' ? (i % 2 === 0 ? 'Night' : 'General') : 'General';
      await prisma.schedule.upsert({
        where: { employeeId_date: { employeeId: emp.id, date } },
        create: { employeeId: emp.id, companyId, date, shiftId: isSundayDate ? null : shiftIds[shiftName], isDayOff: isSundayDate },
        update: {},
      });
      scheduleCount++;
    }
  }
  console.log(`  Schedules ............ ensured (${scheduleCount} rows — next 14 days per employee, Sundays off, branch shifts)`);

  // Shift swap requests
  const swapDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 5));
  const swap1Exists = await prisma.shiftSwapRequest.findFirst({
    where: { companyId, requesterEmployeeId: employeeIds['ZN-014'], date: swapDate },
  });
  if (!swap1Exists && shiftIds['Morning'] && shiftIds['Night']) {
    await prisma.shiftSwapRequest.create({
      data: {
        companyId,
        requesterEmployeeId: employeeIds['ZN-014'], targetEmployeeId: employeeIds['ZN-011'],
        date: swapDate,
        targetShiftId: shiftIds['Morning'],
        originalShiftId: shiftIds['Night'], originalShiftName: 'Night', originalShiftStart: '22:00', originalShiftEnd: '06:00',
        reason: 'Family function in the evening — exchanging with ZN-011.',
        status: 'APPROVED', targetEmployeeResponse: 'ACCEPTED',
        managerId: maaHeadId, managerResponse: 'APPROVED', approvedAt: new Date(now.getTime() - DAY_MS),
      },
    });
  }
  const swap2Date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 8));
  const swap2Exists = await prisma.shiftSwapRequest.findFirst({
    where: { companyId, requesterEmployeeId: employeeIds['ZN-016'], date: swap2Date },
  });
  if (!swap2Exists && shiftIds['General'] && shiftIds['Night']) {
    await prisma.shiftSwapRequest.create({
      data: {
        companyId,
        requesterEmployeeId: employeeIds['ZN-016'], targetEmployeeId: employeeIds['ZN-031'],
        date: swap2Date,
        targetShiftId: shiftIds['Night'],
        originalShiftId: shiftIds['General'], originalShiftName: 'General', originalShiftStart: '09:00', originalShiftEnd: '18:00',
        reason: 'Doctor appointment in the morning slot.',
        status: 'PENDING_EMPLOYEE',
      },
    });
  }
  const CORRECTIONS = [
    { code: 'ZN-012', daysAgo: 3, reason: 'Forgot to clock out — shift ended normally at 14:00.', status: 'PENDING' },
    { code: 'ZN-021', daysAgo: 6, reason: 'GPS punch failed inside the Ambur godown (no network).', status: 'APPROVED' },
    { code: 'ZN-025', daysAgo: 2, reason: 'Requested checkout change to 18:10 but system shows 17:45.', status: 'REJECTED' },
  ];
  for (const c of CORRECTIONS) {
    const date = new Date(now.getTime() - c.daysAgo * DAY_MS);
    const dateMid = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const existing = await prisma.attendanceCorrection.findFirst({
      where: { employeeId: employeeIds[c.code], date: dateMid, reason: c.reason },
    });
    if (existing) continue;
    await prisma.attendanceCorrection.create({
      data: {
        employeeId: employeeIds[c.code], date: dateMid, reason: c.reason, status: c.status,
        requestedCheckIn: c.status === 'REJECTED' ? new Date(dateMid.getTime() + (9 * 60 + 30 - 330) * 60_000) : null,
        reviewedById: c.status === 'PENDING' ? null : employeeIds['ZN-002'],
        reviewerNote: c.status === 'APPROVED' ? 'Verified with the supervisor — approved.' : c.status === 'REJECTED' ? 'Punch data matches the device log.' : null,
      },
    });
  }
  console.log('  Shift ops ............ ensured (2 swap requests — 1 APPROVED / 1 PENDING_EMPLOYEE, 3 corrections)');

  // ---- Leave transactions (ledger for allocations + usage) ----
  const allocations = await prisma.leaveAllocation.findMany({ where: { companyId } });
  let txnCount = 0;
  for (const alloc of allocations) {
    const existing = await prisma.leaveTransaction.findFirst({
      where: { employeeId: alloc.employeeId, allocationId: alloc.id, type: 'ALLOCATION' },
    });
    if (!existing) {
      await prisma.leaveTransaction.create({
        data: { employeeId: alloc.employeeId, companyId, allocationId: alloc.id, type: 'ALLOCATION', amount: alloc.allocatedDays, description: 'Annual allocation — master demo seed.' },
      });
      txnCount++;
    }
  }
  const approvedRequests = await prisma.leaveRequest.findMany({ where: { companyId, status: 'APPROVED' } });
  for (const r of approvedRequests) {
    if (!r.allocationId) continue;
    const existing = await prisma.leaveTransaction.findFirst({
      where: { employeeId: r.employeeId, allocationId: r.allocationId, type: 'LEAVE_USED', amount: -r.totalDays },
    });
    if (!existing) {
      await prisma.leaveTransaction.create({
        data: { employeeId: r.employeeId, companyId, allocationId: r.allocationId, type: 'LEAVE_USED', amount: -r.totalDays, description: 'Approved leave — master demo seed.' },
      });
      txnCount++;
    }
  }
  console.log(`  Leave ledger ......... ensured (${txnCount} transactions — ALLOCATION + LEAVE_USED rows)`);

  // ---- Tax declarations (FY 2026-2027, first 15 employees) ----
  const declCodes = Object.keys(employeeIds).slice(0, 15);
  for (let i = 0; i < declCodes.length; i++) {
    const code = declCodes[i];
    const employeeId = employeeIds[code];
    const structure = await prisma.salaryStructure.findUnique({ where: { employeeId } });
    const annualEpf = structure ? structure.pfContribution * 12 : 0;
    const lic = 20000;
    const section80C = Math.min(150000, Math.round(annualEpf * 0.9) + lic);
    const rent = i % 2 === 0 ? 180000 : 0;
    const status = i < 5 ? 'APPROVED' : i < 12 ? 'SUBMITTED' : 'DRAFT';
    const data = {
      companyId, employeeId, financialYear: '2026-2027', regime: 'NEW',
      section80C,
      section80CDetails: { ppf: 5000, elss: 0, lic, epf: annualEpf, tuitionFees: 0, homeLoanPrincipal: 0, nsc: 0, others: 0 },
      section80D: 25000,
      section80DDetails: { selfAndFamily: 25000, parents: 0, parentsSeniorCitizen: 0, preventiveHealthCheckup: 5000 },
      section24b: 0, section80E: 0, section80G: 0, otherExemptions: 0,
      annualRentPaid: rent,
      landlordPan: rent ? 'AAJPS4444K' : null,
      landlordName: rent ? 'Sundari Ammal' : null,
      rentalAddress: rent ? 'Flat 3B, Venkatesa Nagar, Chennai 600032' : null,
      isMetro: true,
      status,
      verifiedById: status === 'APPROVED' ? hrHeadId : null,
      verifiedAt: status === 'APPROVED' ? new Date(now.getTime() - 10 * DAY_MS) : null,
      proofDocuments: [
        { title: 'LIC premium receipt', category: '80C', fileUrl: '/uploads/tax/lic-receipt.pdf', amount: lic, verified: status === 'APPROVED' },
        { title: 'Rent receipts H2', category: 'HRA', fileUrl: '/uploads/tax/rent-receipts.pdf', amount: rent / 2, verified: status === 'APPROVED' },
      ],
    };
    await prisma.employeeTaxDeclaration.upsert({
      where: { employeeId_financialYear: { employeeId, financialYear: '2026-2027' } },
      create: data,
      update: data,
    });
  }
  console.log('  Tax declarations ..... ensured (15 FY 2026-2027 rows — 5 APPROVED / 7 SUBMITTED / 3 DRAFT with proofs)');

  // ---- Salary revision history ----
  const REVISED = ['ZN-006', 'ZN-013', 'ZN-023'];
  for (const code of REVISED) {
    const employeeId = employeeIds[code];
    const structure = await prisma.salaryStructure.findUnique({ where: { employeeId } });
    if (!structure) continue;
    const existing = await prisma.salaryRevisionHistory.findFirst({
      where: { employeeId, reason: 'Annual increment — H1 2026 appraisal' },
    });
    if (existing) continue;
    const previousBasic = Math.round(structure.basicSalary * 0.92);
    await prisma.salaryRevisionHistory.create({
      data: {
        companyId, employeeId,
        previousBasicSalary: previousBasic, newBasicSalary: structure.basicSalary,
        previousCtc: Math.round(structure.basicSalary / 0.4) * 12 * 0.92,
        newCtc: Math.round(structure.basicSalary / 0.4) * 12,
        effectiveDate: new Date(Date.UTC(curYear, curMonth - 1, 1)),
        reason: 'Annual increment — H1 2026 appraisal',
        isSettled: true,
        createdById: ownerId,
      },
    });
  }
  console.log('  Salary revisions ..... ensured (3 increments with before/after CTC)');

  // ---- Resignation case (UNDER_REVIEW with clearance checklist default) ----
  const resigCode = 'ZN-021';
  const hasResig = await prisma.resignationRequest.findFirst({
    where: { employeeId: employeeIds[resigCode], status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED'] } },
  });
  if (!hasResig) {
    await prisma.resignationRequest.create({
      data: {
        companyId, employeeId: employeeIds[resigCode],
        requestedLastWorkingDay: new Date(now.getTime() + 45 * DAY_MS),
        noticePeriodDays: 30,
        reason: 'BETTER_OPPORTUNITY',
        reasonDetails: 'Selected for a territory-lead role closer to home (Vellore).',
        status: 'UNDER_REVIEW',
        managerId: employeeIds['ZN-002'],
      },
    });
    console.log('  Resignation .......... ensured (ZN-021 UNDER_REVIEW — clearance workflow testable)');
  }

  // ---- Onboarding template ----
  const templateExists = await prisma.onboardingTemplate.findFirst({
    where: { companyId, name: 'Standard Manufacturing Onboarding' },
  });
  if (!templateExists) {
    await prisma.onboardingTemplate.create({
      data: {
        companyId, name: 'Standard Manufacturing Onboarding',
        taskChecklist: [
          { title: 'ID card + uniform issue', dueDay: 1 },
          { title: 'Bank account verification', dueDay: 2 },
          { title: 'Factory safety induction', dueDay: 3 },
          { title: 'PF & ESIC form filing', dueDay: 5 },
          { title: 'Buddy assignment', dueDay: 1 },
        ],
        documentChecklist: [
          { title: 'Aadhaar card', mandatory: true },
          { title: 'PAN card', mandatory: true },
          { title: 'Degree / ITI certificate', mandatory: false },
          { title: 'Police verification (field staff)', mandatory: false },
        ],
      },
    });
    console.log('  Onboarding template . ensured (5 tasks + 4 document checks)');
  }

  // ---- Email templates ----
  const TEMPLATES = [
    { key: 'LEAVE_REQUEST_APPROVED', name: 'Leave Request Approved', subject: 'Your {{leaveType}} has been approved', body: '<p>Hi {{employeeName}},</p><p>Your {{leaveType}} from {{startDate}} to {{endDate}} has been approved by {{approverName}}.</p><p>— ZN Synergies HR</p>', vars: 'employeeName,leaveType,startDate,endDate,approverName' },
    { key: 'PAYROLL_PROCESSED', name: 'Payslip Ready', subject: 'Payslip for {{month}} {{year}} is ready', body: '<p>Hi {{employeeName}},</p><p>Your payslip for {{month}} {{year}} (net ₹{{netSalary}}) is available in My Payslips.</p>', vars: 'employeeName,month,year,netSalary' },
    { key: 'DOCUMENT_VERIFIED', name: 'Document Verified', subject: 'Your document "{{documentName}}" was verified', body: '<p>Hi {{employeeName}},</p><p>Your uploaded document "{{documentName}}" has been verified by HR.</p>', vars: 'employeeName,documentName' },
  ];
  for (const t of TEMPLATES) {
    await prisma.emailTemplate.upsert({
      where: { companyId_key: { companyId, key: t.key } },
      create: { companyId, key: t.key, name: t.name, subject: t.subject, bodyHtml: t.body, variables: t.vars, isSystem: true, description: 'Master demo seed email template.' },
      update: {},
    });
  }
  console.log('  Email templates ...... ensured (3: leave approved / payslip ready / document verified)');

  // ---- Notifications ----
  const NOTIFS = [
    { code: 'ZN-003', title: '2 leave requests pending approval', message: 'ZN-009 and ZN-014 are waiting for your decision.', type: 'LEAVE', link: '/workspace/leave/admin' },
    { code: 'ZN-001', title: 'Payroll ready for review', message: `Draft payroll for ${curYear}-${String(curMonth).padStart(2, '0')} has ${60} employees to review.`, type: 'PAYROLL', link: '/workspace/payroll/admin' },
    { code: 'ZN-006', title: 'Leave approved', message: 'Your casual leave (2 days) was approved by Priya Darshini.', type: 'LEAVE', link: '/workspace/leave' },
    { code: 'ZN-009', title: 'Expense reimbursed', message: '₹999 data recharge claim has been reimbursed to your HDFC account.', type: 'PAYROLL', link: '/workspace/expenses' },
    { code: 'ZN-011', title: 'Loan EMI deducted', message: '₹10,000 salary-advance EMI was deducted in the latest payroll.', type: 'PAYROLL', link: '/workspace/loans' },
    { code: 'ZN-007', title: 'Document verified', message: 'Your GST filing courier bill was marked VERIFIED by HR.', type: 'SYSTEM', link: '/workspace/documents' },
  ];
  for (const n of NOTIFS) {
    const existing = await prisma.notification.findFirst({
      where: { companyId, userId: employeeIds[n.code], title: n.title },
    });
    if (!existing) {
      await prisma.notification.create({
        data: { companyId, userId: employeeIds[n.code], title: n.title, message: n.message, type: n.type, link: n.link, isRead: false },
      });
    }
  }
  console.log('  Notifications ........ ensured (6 unread — leave, payroll, expense, loan)');

  // ---- Profile extras: contacts, skills, history, devices ----
  const CONTACTS = [
    { code: 'ZN-001', name: 'Meena Kumar', relationship: 'Spouse', phone: '+91 98410 11001' },
    { code: 'ZN-002', name: 'Latha Babu', relationship: 'Spouse', phone: '+91 98410 11002' },
    { code: 'ZN-003', name: 'Suresh Darshini', relationship: 'Parent', phone: '+91 98410 11003' },
    { code: 'ZN-006', name: 'Anand Priya', relationship: 'Spouse', phone: '+91 98410 11004' },
    { code: 'ZN-007', name: 'Radha Murthy', relationship: 'Parent', phone: '+91 98410 11005' },
    { code: 'ZN-009', name: 'Geetha Manoj', relationship: 'Spouse', phone: '+91 98410 11006' },
  ];
  for (const c of CONTACTS) {
    const existing = await prisma.emergencyContact.findFirst({
      where: { employeeId: employeeIds[c.code], name: c.name },
    });
    if (!existing) {
      await prisma.emergencyContact.create({
        data: { employeeId: employeeIds[c.code], name: c.name, relationship: c.relationship, phone: c.phone, isPrimary: true },
      });
    }
  }
  const SKILLS: Array<[string, string, string]> = [
    ['ZN-007', 'Tally ERP 9', 'ADVANCED'], ['ZN-007', 'GST Filing', 'EXPERT'],
    ['ZN-013', 'Quality Inspection', 'EXPERT'], ['ZN-013', 'ISO 9001 Audits', 'ADVANCED'],
    ['ZN-009', 'Distributor Management', 'ADVANCED'], ['ZN-009', 'Tamil-English Communication', 'INTERMEDIATE'],
    ['ZN-011', 'CNC Machine Operation', 'INTERMEDIATE'], ['ZN-002', 'Production Planning', 'EXPERT'],
  ];
  for (const [code, name, level] of SKILLS) {
    const existing = await prisma.employeeSkill.findFirst({ where: { employeeId: employeeIds[code], name } });
    if (!existing) {
      await prisma.employeeSkill.create({ data: { employeeId: employeeIds[code], name, proficiencyLevel: level } });
    }
  }
  const HISTORY: Array<[string, string, string, number, number]> = [
    ['ZN-001', 'Sri Krishna Fabrics', 'Production Manager', 2015, 2019],
    ['ZN-002', 'Ambur Exports', 'Shift Supervisor', 2016, 2019],
    ['ZN-003', 'Chennai HR Solutions', 'HR Executive', 2017, 2019],
    ['ZN-005', 'Airport Cargo Services', 'Site Supervisor', 2018, 2020],
    ['ZN-007', 'VAS & Associates', 'Accounts Assistant', 2019, 2021],
  ];
  for (const [code, company, title, from, to] of HISTORY) {
    const existing = await prisma.employmentHistory.findFirst({
      where: { employeeId: employeeIds[code], companyName: company },
    });
    if (!existing) {
      await prisma.employmentHistory.create({
        data: { employeeId: employeeIds[code], companyName: company, jobTitle: title, startDate: new Date(Date.UTC(from, 3, 1)), endDate: new Date(Date.UTC(to, 2, 31)), reasonForLeaving: 'Career growth' },
      });
    }
  }
  const DEVICES: Array<[string, string, string, DeviceStatus]> = [
    ['ZN-003', 'Windows 11 · Chrome 130', 'demo-zn-003-laptop', 'APPROVED'],
    ['ZN-007', 'Android · ZN Mobile App', 'demo-zn-007-mobile', 'APPROVED'],
    ['ZN-009', 'iPhone 15 · Safari', 'demo-zn-009-iphone', 'PENDING'],
  ];
  for (const [code, deviceName, identifier, status] of DEVICES) {
    await prisma.employeeDevice.upsert({
      where: { deviceIdentifier: identifier },
      create: { employeeId: employeeIds[code], deviceName, deviceIdentifier: identifier, status },
      update: { status },
    });
  }
  console.log('  Profile extras ....... ensured (6 emergency contacts, 8 skills, 5 employment histories, 3 devices)');

  // ---- Audit log ----
  const AUDIT: Array<[string, string, string]> = [
    ['LOGIN', 'Employee', 'ZN-001'], ['CREATE', 'LeaveRequest', 'ZN-006'],
    ['APPROVE', 'LeaveRequest', 'ZN-003'], ['UPDATE', 'CompanySettings', 'ZN-001'],
    ['PROCESS', 'PayrollRecord', 'ZN-001'], ['CREATE', 'JobRequisition', 'ZN-003'],
    ['EXPORT', 'Report', 'ZN-007'], ['UPDATE', 'Designation', 'ZN-001'],
  ];
  for (const [action, entity, code] of AUDIT) {
    const existing = await prisma.auditLog.findFirst({
      where: { companyId, action, entity },
    });
    if (!existing) {
      await prisma.auditLog.create({
        data: {
          companyId, action, entity, actorId: employeeIds[code],
          ipAddress: '127.0.0.1', userAgent: 'GlobizHR master demo seed',
          newValue: { source: 'master-seed-extras' },
        },
      });
    }
  }

  // ---- Marquees ----
  const MARQUEES = [
    { text: 'PF & ESI challans for the filed month are reconciled — next due on the 15th. Finance, please acknowledge in Statutory Compliance.', tone: 'warning' },
    { text: 'Payslips for the completed month are live in My Payslips. Tax declarations close on the 20th.', tone: 'success' },
  ];
  for (const m of MARQUEES) {
    const existing = await prisma.marquee.findFirst({ where: { companyId, text: m.text } });
    if (!existing) {
      await prisma.marquee.create({ data: { companyId, text: m.text, tone: m.tone, enabled: true, scope: 'ORG' } });
    }
  }
  console.log('  Audit + marquee ...... ensured (8 audit-log entries, 2 tickers)');

  // ---- Monthly performance cycle (current month) ----
  const pCycle = await prisma.performanceCycle.findFirst({
    where: { companyId, month: curMonth, year: curYear },
  });
  let pCycleRow = pCycle;
  if (!pCycleRow) {
    const monthStart = new Date(Date.UTC(curYear, curMonth - 1, 1));
    pCycleRow = await prisma.performanceCycle.create({
      data: {
        companyId, name: `Performance Targets — ${curYear}-${String(curMonth).padStart(2, '0')}`,
        month: curMonth, year: curYear, status: 'ACTIVE' as PerformanceCycleStatus,
        assignmentStart: monthStart,
        assignmentDeadline: new Date(monthStart.getTime() + 5 * DAY_MS),
        acknowledgementDeadline: new Date(monthStart.getTime() + 7 * DAY_MS),
        selfAssessmentStart: new Date(monthStart.getTime() + 8 * DAY_MS),
        selfAssessmentDeadline: new Date(monthStart.getTime() + 14 * DAY_MS),
        officerReviewDeadline: new Date(monthStart.getTime() + 18 * DAY_MS),
        queryWindowStart: new Date(monthStart.getTime() + 19 * DAY_MS),
        queryWindowEnd: new Date(monthStart.getTime() + 22 * DAY_MS),
        approvalDeadline: new Date(monthStart.getTime() + 25 * DAY_MS),
        closureDate: new Date(monthStart.getTime() + 27 * DAY_MS),
        createdBy: ownerId,
      },
    });
  }
  const PERF: Array<{ code: string; officer: string; status: PerformanceEmployeeStatus; targets: Array<[string, number]> }> = [
    { code: 'ZN-009', officer: 'ZN-002', status: 'REVIEWED', targets: [['Distributor coverage — Ambur zone', 50], ['New distributor onboarding', 30]] },
    { code: 'ZN-010', officer: 'ZN-002', status: 'SELF_ASSESSED', targets: [['Shift output plan adherence', 50], ['Safety toolbox compliance', 30]] },
    { code: 'ZN-011', officer: 'ZN-002', status: 'PENDING_ACKNOWLEDGEMENT', targets: [['Machine uptime', 50], ['Scrap reduction', 30]] },
    { code: 'ZN-013', officer: 'ZN-002', status: 'REVIEWED', targets: [['First-pass yield', 50], ['Audit closure rate', 30]] },
    { code: 'ZN-018', officer: 'ZN-005', status: 'SELF_ASSESSED', targets: [['Site visit reports on time', 50], ['OD documentation accuracy', 30]] },
    { code: 'ZN-021', officer: 'ZN-004', status: 'PENDING_ACKNOWLEDGEMENT', targets: [['Weekly sales calls', 50], ['Collection follow-ups', 30]] },
  ];
  for (const p of PERF) {
    const empCycle = await prisma.performanceEmployeeCycle.upsert({
      where: { cycleId_employeeId: { cycleId: pCycleRow.id, employeeId: employeeIds[p.code] } },
      create: {
        cycleId: pCycleRow.id, companyId, employeeId: employeeIds[p.code],
        status: p.status, reportingOfficerId: employeeIds[p.officer],
        finalScore: p.status === 'REVIEWED' ? 82 : null,
        finalRating: p.status === 'REVIEWED' ? 'B' : null,
        officerRemarks: p.status === 'REVIEWED' ? 'Consistent delivery against targets.' : null,
      },
      update: { status: p.status },
    });
    for (const [title, weight] of p.targets) {
      const existingTarget = await prisma.performanceTarget.findFirst({
        where: { employeeCycleId: empCycle.id, title },
      });
      if (!existingTarget) {
        await prisma.performanceTarget.create({
          data: {
            cycleId: pCycleRow.id, employeeCycleId: empCycle.id, companyId,
            employeeId: employeeIds[p.code], title,
            deliverable: `${title} — monthly deliverable tracked by the reporting officer.`,
            expectedOutcome: 'Target met with documented evidence.',
            weight, dueDate: new Date(Date.UTC(curYear, curMonth - 1, 25)),
            assignedById: employeeIds[p.officer],
            status: (p.status === 'REVIEWED' ? 'REVIEWED' : p.status === 'SELF_ASSESSED' ? 'SELF_ASSESSED' : 'ASSIGNED') as PerformanceTargetStatus,
          },
        });
      }
    }
    if (p.status === 'REVIEWED' && p.code === 'ZN-013') {
      const steps = [
        { level: 1, label: 'Reporting Officer Review', approverId: employeeIds['ZN-002'], status: 'APPROVED' },
        { level: 2, label: 'Accounts Verification', approverId: financeId, status: 'PENDING' },
      ];
      for (const s of steps) {
        await prisma.performanceApprovalStep.upsert({
          where: { employeeCycleId_level: { employeeCycleId: empCycle.id, level: s.level } },
          create: { employeeCycleId: empCycle.id, companyId, level: s.level, label: s.label, approverId: s.approverId, status: s.status as never, comments: s.status === 'APPROVED' ? 'Targets validated against evidence.' : null, actedAt: s.status === 'APPROVED' ? new Date(now.getTime() - 2 * DAY_MS) : null, isFinal: s.level === 2 },
          update: {},
        });
      }
    }
  }
  console.log('  Monthly performance .. ensured (current-month ACTIVE cycle — 6 employees, 12 targets, approval chain)');
}

export async function seedExtras(ctx: ExtrasContext): Promise<void> {
  console.log('\n── 12. Full-system extras — statutory chain, recruitment pipeline, engagement ──');
  await seedStatutoryChain(ctx);
  await seedRecruitmentDeep(ctx);
  await seedAppraisalDepth(ctx);
  await seedEngagementExtras(ctx);
  console.log('  Extras ............... complete');
}

export { seedStatutoryChain, seedRecruitmentDeep };
