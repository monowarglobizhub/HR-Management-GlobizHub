import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class TrainingDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboardStats(companyId: string, user: any) {
    const isEmployeeOnly = user.role === 'EMPLOYEE';
    const isManager = user.role === 'MANAGER';

    // Base filter
    const planWhere: any = { companyId };
    if (isEmployeeOnly) {
      planWhere.OR = [
        { requestingEmployeeId: user.sub || user.id },
        { enrollments: { some: { employeeId: user.sub || user.id } } },
      ];
    }

    // Counts
    const [
      totalPlans,
      draftPlans,
      pendingApprovalPlans,
      approvedPlans,
      scheduledPlans,
      inProgressPlans,
      completedPlans,
      totalPrograms,
      totalCompetencies,
      totalCertificates,
    ] = await Promise.all([
      this.prisma.trainingPlan.count({ where: planWhere }),
      this.prisma.trainingPlan.count({
        where: { ...planWhere, status: 'DRAFT' },
      }),
      this.prisma.trainingPlan.count({
        where: { ...planWhere, status: 'PENDING_APPROVAL' },
      }),
      this.prisma.trainingPlan.count({
        where: { ...planWhere, status: 'APPROVED' },
      }),
      this.prisma.trainingPlan.count({
        where: { ...planWhere, status: 'SCHEDULED' },
      }),
      this.prisma.trainingPlan.count({
        where: { ...planWhere, status: 'IN_PROGRESS' },
      }),
      this.prisma.trainingPlan.count({
        where: { ...planWhere, status: 'COMPLETED' },
      }),
      this.prisma.trainingProgram.count({ where: { companyId } }),
      this.prisma.competency.count({ where: { companyId } }),
      this.prisma.trainingCertificate.count({ where: { companyId } }),
    ]);

    // Enrollments & Completion rates
    const enrollmentsWhere: any = { companyId };
    if (isEmployeeOnly) {
      enrollmentsWhere.employeeId = user.sub || user.id;
    }

    const [totalEnrollments, completedEnrollments, inProgressEnrollments] =
      await Promise.all([
        this.prisma.trainingEnrollment.count({ where: enrollmentsWhere }),
        this.prisma.trainingEnrollment.count({
          where: { ...enrollmentsWhere, status: 'COMPLETED' },
        }),
        this.prisma.trainingEnrollment.count({
          where: { ...enrollmentsWhere, status: 'IN_PROGRESS' },
        }),
      ]);

    const completionRate =
      totalEnrollments > 0
        ? Math.round((completedEnrollments / totalEnrollments) * 100)
        : 0;

    // Budget & Expenditure
    const expenses = await this.prisma.trainingExpense.aggregate({
      where: { companyId },
      _sum: { amount: true },
    });
    const actualExpenditure = expenses._sum.amount || 0;

    const plansBudget = await this.prisma.trainingPlan.aggregate({
      where: { companyId },
      _sum: { totalBudget: true },
    });
    const totalPlannedBudget = plansBudget._sum.totalBudget || 0;
    const budgetUtilization =
      totalPlannedBudget > 0
        ? Math.round((actualExpenditure / totalPlannedBudget) * 100)
        : 0;

    // Pending assessments & evaluations
    const pendingAssessments = await this.prisma.trainingAssessment.count({
      where: { companyId, result: 'PENDING' },
    });

    const pendingEvaluations = await this.prisma.trainingEvaluation.count({
      where: { companyId, actionStatus: 'PENDING_REVIEW' },
    });

    // Upcoming expiring certificates (within next 60 days)
    const now = new Date();
    const expiryThreshold = new Date();
    expiryThreshold.setDate(expiryThreshold.getDate() + 60);

    const expiringCertificatesCount =
      await this.prisma.trainingCertificate.count({
        where: {
          companyId,
          expiryDate: {
            gte: now,
            lte: expiryThreshold,
          },
        },
      });

    // Pending position changes
    const pendingPositionChanges =
      await this.prisma.employeePositionChange.count({
        where: { companyId, status: 'PENDING_APPROVAL' },
      });

    // Recent plans
    const recentPlans = await this.prisma.trainingPlan.findMany({
      where: planWhere,
      include: {
        category: true,
        program: true,
        _count: {
          select: { enrollments: true, sessions: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
    });

    // Upcoming sessions
    const upcomingSessions = await this.prisma.trainingSession.findMany({
      where: {
        companyId,
        startTime: { gte: now },
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
      },
      include: {
        plan: { select: { id: true, title: true, planNumber: true } },
        trainerEmployee: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { startTime: 'asc' },
      take: 5,
    });

    return {
      kpis: {
        totalPlans,
        draftPlans,
        pendingApprovalPlans,
        approvedPlans,
        scheduledPlans,
        inProgressPlans,
        completedPlans,
        totalPrograms,
        totalCompetencies,
        totalCertificates,
        totalEnrollments,
        completedEnrollments,
        inProgressEnrollments,
        completionRate,
        totalPlannedBudget,
        actualExpenditure,
        budgetUtilization,
        pendingAssessments,
        pendingEvaluations,
        expiringCertificatesCount,
        pendingPositionChanges,
      },
      recentPlans,
      upcomingSessions,
    };
  }

  // ── Visual analytics for the Overview-first training experience ─────────────
  // Additive endpoint (GET /training/analytics): aggregates chart-ready data.
  // No schema changes — computed purely from existing models.
  async getAnalytics(companyId: string) {
    const now = new Date();
    const in30 = new Date(now);
    in30.setDate(in30.getDate() + 30);
    const yearStart = new Date(now.getFullYear(), 0, 1);
    const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);

    const LEVEL_RANK: Record<string, number> = {
      NONE: 0,
      BEGINNER: 1,
      INTERMEDIATE: 2,
      ADVANCED: 3,
      EXPERT: 4,
    };

    const [
      activePrograms,
      upcomingSessions30d,
      totalEnrollments,
      completedEnrollments,
      scoredAssessments,
      spendYtdAgg,
      allSessions,
      enrByPlan,
      enrCompletedByPlan,
      categories,
      plansMeta,
      recentSessions,
      enrollmentsWithDept,
      competencies,
      employeeCompetencies,
      upcomingSessionsDetailed,
    ] = await Promise.all([
      this.prisma.trainingProgram.count({
        where: { companyId, status: 'PUBLISHED' },
      }),
      this.prisma.trainingSession.count({
        where: {
          companyId,
          startTime: { gte: now, lte: in30 },
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        },
      }),
      this.prisma.trainingEnrollment.count({ where: { companyId } }),
      this.prisma.trainingEnrollment.count({
        where: { companyId, status: 'COMPLETED' },
      }),
      this.prisma.trainingAssessment.findMany({
        where: { companyId, scoreAchieved: { not: null } },
        select: { scoreAchieved: true, maxScore: true },
      }),
      this.prisma.trainingExpense.aggregate({
        where: { companyId, date: { gte: yearStart } },
        _sum: { amount: true },
      }),
      this.prisma.trainingSession.findMany({
        where: { companyId, status: { not: 'CANCELLED' } },
        select: { capacity: true, planId: true },
      }),
      this.prisma.trainingEnrollment.groupBy({
        by: ['planId'],
        where: { companyId },
        _count: { _all: true },
      }),
      this.prisma.trainingEnrollment.groupBy({
        by: ['planId'],
        where: { companyId, status: 'COMPLETED' },
        _count: { _all: true },
      }),
      this.prisma.trainingCategory.findMany({
        where: { companyId, isActive: true },
        select: { id: true, name: true, color: true },
      }),
      this.prisma.trainingPlan.findMany({
        where: { companyId },
        select: { id: true, title: true, categoryId: true },
      }),
      this.prisma.trainingSession.findMany({
        where: { companyId, startTime: { gte: twelveMonthsAgo } },
        select: { startTime: true },
      }),
      this.prisma.trainingEnrollment.findMany({
        where: { companyId },
        select: {
          employee: { select: { department: { select: { name: true } } } },
        },
      }),
      this.prisma.competency.findMany({
        where: { companyId, isActive: true },
        select: { id: true, name: true, code: true, category: true },
        orderBy: { name: 'asc' },
        take: 14,
      }),
      this.prisma.employeeCompetency.findMany({
        where: { companyId },
        select: {
          employeeId: true,
          competencyId: true,
          currentLevel: true,
          assessmentDate: true,
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeCode: true,
              designation: { select: { name: true } },
            },
          },
        },
        orderBy: { assessmentDate: 'desc' },
      }),
      this.prisma.trainingSession.findMany({
        where: {
          companyId,
          startTime: { gte: now },
          status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        },
        include: {
          plan: { select: { id: true, title: true, planNumber: true } },
          trainerEmployee: {
            select: { id: true, firstName: true, lastName: true },
          },
          _count: { select: { attendances: true } },
        },
        orderBy: { startTime: 'asc' },
        take: 10,
      }),
    ]);

    // Enrollment rate = seats filled across non-cancelled sessions.
    const enrCountByPlan = new Map<string, number>(
      enrByPlan.map((r) => [r.planId, r._count._all]),
    );
    let totalCapacity = 0;
    let seatsFilled = 0;
    for (const s of allSessions) {
      const cap = s.capacity || 0;
      if (cap <= 0) continue;
      totalCapacity += cap;
      seatsFilled += Math.min(enrCountByPlan.get(s.planId) || 0, cap);
    }
    const enrollmentRate =
      totalCapacity > 0
        ? Math.round((seatsFilled / totalCapacity) * 100)
        : 0;

    const completionRate =
      totalEnrollments > 0
        ? Math.round((completedEnrollments / totalEnrollments) * 100)
        : 0;

    const avgAssessmentScore =
      scoredAssessments.length > 0
        ? Math.round(
            (scoredAssessments.reduce(
              (sum, a) =>
                sum +
                ((a.scoreAchieved || 0) / (a.maxScore || 100)) * 100,
              0,
            ) /
              scoredAssessments.length) *
              10,
          ) / 10
        : null;

    // Enrollment by program / plan (top 8)
    const titleByPlan = new Map(plansMeta.map((p) => [p.id, p.title]));
    const enrollmentByProgram = enrByPlan
      .map((r) => ({
        label: titleByPlan.get(r.planId) || 'Training Plan',
        value: r._count._all,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    // Training by category (sessions per category; donut center = total sessions)
    const categoryByPlan = new Map(
      plansMeta.map((p) => [p.id, p.categoryId]),
    );
    const categoryNameById = new Map(categories.map((c) => [c.id, c]));
    const sessionCountByPlan = new Map<string, number>();
    for (const s of allSessions) {
      sessionCountByPlan.set(
        s.planId,
        (sessionCountByPlan.get(s.planId) || 0) + 1,
      );
    }
    const categoryMap = new Map<string, { label: string; value: number; color?: string }>();
    let uncategorizedSessions = 0;
    for (const [planId, count] of sessionCountByPlan) {
      const catId = categoryByPlan.get(planId);
      const cat = catId ? categoryNameById.get(catId) : undefined;
      if (cat) {
        const entry = categoryMap.get(cat.id) || {
          label: cat.name,
          value: 0,
          color: cat.color,
        };
        entry.value += count;
        categoryMap.set(cat.id, entry);
      } else {
        uncategorizedSessions += count;
      }
    }
    const categoryBreakdown = Array.from(categoryMap.values()).sort(
      (a, b) => b.value - a.value,
    );
    if (uncategorizedSessions > 0) {
      categoryBreakdown.push({
        label: 'General',
        value: uncategorizedSessions,
      });
    }
    const totalSessions = allSessions.length;

    // Top programs by completion % (plans with at least 1 enrollment)
    const completedByPlan = new Map(
      enrCompletedByPlan.map((r) => [r.planId, r._count._all]),
    );
    const topProgramsCompletion = enrByPlan
      .map((r) => {
        const enrolled = r._count._all;
        const completed = completedByPlan.get(r.planId) || 0;
        return {
          label: titleByPlan.get(r.planId) || 'Training Plan',
          value: Math.round((completed / enrolled) * 100),
          enrolled,
          completed,
        };
      })
      .sort((a, b) => b.value - a.value || b.enrolled - a.enrolled)
      .slice(0, 8);

    // Monthly training sessions (last 12 months)
    const MONTH_LABELS = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const monthBuckets: Array<{ label: string; value: number }> = [];
    const bucketKeyToDate = new Map<string, { label: string; value: number }>();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const bucket = {
        label: MONTH_LABELS[d.getMonth()],
        value: 0,
      };
      monthBuckets.push(bucket);
      bucketKeyToDate.set(key, bucket);
    }
    for (const s of recentSessions) {
      const key = `${s.startTime.getFullYear()}-${s.startTime.getMonth()}`;
      const bucket = bucketKeyToDate.get(key);
      if (bucket) bucket.value += 1;
    }
    const monthlySessions = monthBuckets;

    // Department-wise participation (enrollments per department)
    const deptCount = new Map<string, number>();
    for (const enr of enrollmentsWithDept) {
      const deptName = enr.employee?.department?.name || 'General / Operations';
      deptCount.set(deptName, (deptCount.get(deptName) || 0) + 1);
    }
    const deptParticipation = Array.from(deptCount.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    // Skill matrix + gap summary (proficiency 1-4: BEGINNER→EXPERT)
    const competencyIds = new Set(competencies.map((c) => c.id));
    const empMap = new Map<
      string,
      {
        id: string;
        name: string;
        code: string;
        designation: string;
        levels: Record<string, number>;
      }
    >();
    const skillSum = new Map<string, { sum: number; count: number }>();
    for (const ec of employeeCompetencies) {
      const rank = LEVEL_RANK[ec.currentLevel] || 0;
      const emp = empMap.get(ec.employeeId);
      if (emp) {
        emp.levels[ec.competencyId] = rank;
      } else {
        empMap.set(ec.employeeId, {
          id: ec.employeeId,
          name: `${ec.employee.firstName} ${ec.employee.lastName}`,
          code: ec.employee.employeeCode || '',
          designation: ec.employee.designation?.name || 'Unassigned',
          levels: { [ec.competencyId]: rank },
        });
      }
      if (competencyIds.has(ec.competencyId)) {
        const agg = skillSum.get(ec.competencyId) || { sum: 0, count: 0 };
        agg.sum += rank;
        agg.count += 1;
        skillSum.set(ec.competencyId, agg);
      }
    }
    const skillAverages = competencies.map((c) => {
      const agg = skillSum.get(c.id);
      const avgLevel =
        agg && agg.count > 0 ? Math.round((agg.sum / agg.count) * 10) / 10 : null;
      return {
        competencyId: c.id,
        name: c.name,
        code: c.code,
        category: c.category,
        avgLevel,
        assessedCount: agg ? agg.count : 0,
        needsTraining: avgLevel !== null && avgLevel < 3,
      };
    });
    const needsTrainingSkills = skillAverages.filter((s) => s.needsTraining);

    const upcomingSessions = upcomingSessionsDetailed.map((s) => ({
      id: s.id,
      title: s.title,
      startTime: s.startTime,
      endTime: s.endTime,
      status: s.status,
      deliveryMethod: s.deliveryMethod,
      venueOrLink: s.venueOrLink,
      trainerName: s.trainerName,
      trainerEmployee: s.trainerEmployee,
      capacity: s.capacity,
      seatsFilled: s._count.attendances,
      plan: s.plan,
    }));

    return {
      stats: {
        activePrograms,
        upcomingSessions30d,
        enrollmentRate,
        seatsFilled,
        totalCapacity,
        completionRate,
        totalEnrollments,
        completedEnrollments,
        avgAssessmentScore,
        assessedCount: scoredAssessments.length,
        spendYtd: spendYtdAgg._sum.amount || 0,
        totalSessions,
        skillsAssessed: empMap.size,
        needsTrainingCount: needsTrainingSkills.length,
      },
      enrollmentByProgram,
      categoryBreakdown,
      topProgramsCompletion,
      monthlySessions,
      deptParticipation,
      skillAverages,
      skillMatrix: {
        competencies: competencies.map((c) => ({
          id: c.id,
          name: c.name,
          code: c.code,
        })),
        employees: Array.from(empMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      },
      upcomingSessions,
    };
  }

  // Reports and Analytics
  async getReports(
    companyId: string,
    filters: {
      type:
        | 'PARTICIPATION_BY_DEPARTMENT'
        | 'BUDGET_VS_ACTUAL'
        | 'COMPETENCY_ACHIEVEMENT'
        | 'CAREER_PROGRESSION'
        | 'EXPIRING_QUALIFICATIONS'
        | 'SKILL_GAPS';
      departmentId?: string;
      startDate?: string;
      endDate?: string;
    },
  ) {
    if (filters.type === 'PARTICIPATION_BY_DEPARTMENT') {
      const departments = await this.prisma.department.findMany({
        where: { companyId },
        include: {
          employees: {
            include: {
              trainingEnrollments: {
                include: { plan: true },
              },
            },
          },
        },
      });

      return departments.map((d) => {
        let totalEnrolled = 0;
        let totalCompleted = 0;
        let totalHours = 0;

        for (const emp of d.employees) {
          totalEnrolled += emp.trainingEnrollments.length;
          totalCompleted += emp.trainingEnrollments.filter(
            (e) => e.status === 'COMPLETED',
          ).length;
          totalHours += emp.trainingEnrollments.reduce(
            (sum, e) => sum + (e.actualHoursSpent || 0),
            0,
          );
        }

        return {
          departmentId: d.id,
          departmentName: d.name,
          employeeCount: d.employees.length,
          totalEnrolled,
          totalCompleted,
          completionRate:
            totalEnrolled > 0
              ? Math.round((totalCompleted / totalEnrolled) * 100)
              : 0,
          totalHoursSpent: Math.round(totalHours * 10) / 10,
        };
      });
    }

    if (filters.type === 'BUDGET_VS_ACTUAL') {
      const plans = await this.prisma.trainingPlan.findMany({
        where: { companyId },
        include: {
          category: true,
          expenses: true,
          _count: { select: { enrollments: true } },
        },
      });

      return plans.map((p) => {
        const actual = p.expenses.reduce((sum, e) => sum + e.amount, 0);
        const enrolledCount = p._count.enrollments || 1;
        return {
          planId: p.id,
          planNumber: p.planNumber,
          title: p.title,
          category: p.category?.name || 'General',
          plannedBudget: p.totalBudget,
          actualExpenditure: actual,
          variance: p.totalBudget - actual,
          enrolledCount: p._count.enrollments,
          costPerEmployee: Math.round((actual / enrolledCount) * 100) / 100,
          status: p.status,
        };
      });
    }

    if (filters.type === 'CAREER_PROGRESSION') {
      const changes = await this.prisma.employeePositionChange.findMany({
        where: { companyId },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeCode: true,
            },
          },
          currentDesignation: true,
          proposedDesignation: true,
          currentDepartment: true,
          proposedDepartment: true,
          trainingPlan: {
            select: { id: true, planNumber: true, title: true },
          },
          evaluation: true,
        },
        orderBy: { proposedEffectiveDate: 'desc' },
      });

      return changes.map((c) => ({
        changeNumber: c.changeNumber,
        employee: `${c.employee.firstName} ${c.employee.lastName} (${c.employee.employeeCode})`,
        changeType: c.changeType,
        fromDesignation: c.currentDesignation?.name || 'Unassigned',
        toDesignation: c.proposedDesignation?.name || 'Unassigned',
        fromDepartment: c.currentDepartment?.name || 'Unassigned',
        toDepartment: c.proposedDepartment?.name || 'Unassigned',
        associatedTrainingPlan: c.trainingPlan?.title || 'Direct Career Review',
        effectiveDate: c.proposedEffectiveDate,
        status: c.status,
        appliedAt: c.appliedAt,
      }));
    }

    if (filters.type === 'EXPIRING_QUALIFICATIONS') {
      const certificates = await this.prisma.trainingCertificate.findMany({
        where: { companyId, expiryDate: { not: null } },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeCode: true,
              department: true,
            },
          },
          plan: { select: { title: true } },
        },
        orderBy: { expiryDate: 'asc' },
      });

      return certificates.map((c) => ({
        id: c.id,
        title: c.title,
        certificateNumber: c.certificateNumber || 'N/A',
        issuingOrganization: c.issuingOrganization,
        employee: `${c.employee.firstName} ${c.employee.lastName}`,
        department: c.employee.department?.name || 'Unassigned',
        issueDate: c.issueDate,
        expiryDate: c.expiryDate,
        verificationStatus: c.verificationStatus,
        isExpired: c.expiryDate ? new Date(c.expiryDate) < new Date() : false,
      }));
    }

    return [];
  }
}
