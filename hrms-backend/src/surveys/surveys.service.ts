import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AudienceEmployeeContext,
  audienceMatchesEmployee,
  buildEmployeeAudienceWhere,
} from './audience.helper';
import {
  CreateSurveyDto,
  SubmitSurveyDto,
  SURVEY_QUESTION_TYPES,
  SurveyQuestionInputDto,
  UpdateSurveyDto,
} from './dto/survey.dto';

const MULTI_SEPARATOR = ', ';

/** Prisma include for the requesting employee's audience context. */
const EMPLOYEE_AUDIENCE_INCLUDE = {
  department: { select: { branchId: true } },
  customRole: { select: { name: true } },
  designation: { select: { name: true } },
} as const;

function toAudienceContext(employee: {
  branchId: string | null;
  departmentId: string | null;
  role: string;
  department?: { branchId: string | null } | null;
  customRole?: { name: string } | null;
  designation?: { name: string } | null;
}): AudienceEmployeeContext {
  return {
    branchId: employee.branchId,
    departmentId: employee.departmentId,
    role: employee.role,
    department: employee.department,
    customRole: employee.customRole,
    designation: employee.designation,
  };
}

@Injectable()
export class SurveysService {
  constructor(private prisma: PrismaService) {}

  // ─────────────────────────────────────────────────────────────
  // Admin surface
  // ─────────────────────────────────────────────────────────────

  async listAdmin(companyId: string) {
    const surveys = await this.prisma.survey.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { questions: true, responses: true } },
      },
    });

    return Promise.all(
      surveys.map(async (survey) => {
        const assignedCount = await this.prisma.employee.count({
          where: {
            companyId,
            employmentStatus: 'ACTIVE',
            ...buildEmployeeAudienceWhere(survey),
          },
        });

        return {
          id: survey.id,
          title: survey.title,
          description: survey.description,
          status: survey.status,
          anonymous: survey.anonymous,
          dueDate: survey.dueDate,
          branchIds: survey.branchIds,
          departmentIds: survey.departmentIds,
          roleNames: survey.roleNames,
          createdAt: survey.createdAt,
          updatedAt: survey.updatedAt,
          questionCount: survey._count.questions,
          submittedCount: survey._count.responses,
          assignedCount,
        };
      }),
    );
  }

  async create(companyId: string, dto: CreateSurveyDto, createdBy?: string) {
    const questions = this.normalizeQuestions(dto.questions);

    return this.prisma.survey.create({
      data: {
        companyId,
        title: dto.title.trim(),
        description: dto.description ?? null,
        anonymous: dto.anonymous ?? true,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        branchIds: dto.audience?.branchIds ?? [],
        departmentIds: dto.audience?.departmentIds ?? [],
        roleNames: dto.audience?.roleNames ?? [],
        createdBy: createdBy ?? null,
        questions: {
          create: questions.map((q, index) => ({
            order: index,
            text: q.text.trim(),
            type: q.type,
            options: q.options ?? [],
            required: q.required ?? true,
          })),
        },
      },
      include: { questions: { orderBy: { order: 'asc' } } },
    });
  }

  async update(companyId: string, id: string, dto: UpdateSurveyDto) {
    const survey = await this.prisma.survey.findFirst({
      where: { id, companyId },
      include: { _count: { select: { responses: true } } },
    });
    if (!survey) {
      throw new NotFoundException('Survey not found in your workspace');
    }

    if (dto.questions && survey.status !== 'DRAFT') {
      throw new BadRequestException(
        'Questions can only be replaced while the survey is in DRAFT',
      );
    }
    if (dto.questions && survey._count.responses > 0) {
      throw new BadRequestException(
        'This survey already has responses; questions can no longer be replaced',
      );
    }

    const data: Record<string, unknown> = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.anonymous !== undefined) data.anonymous = dto.anonymous;
    if (dto.dueDate !== undefined) {
      data.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    }
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.audience !== undefined) {
      data.branchIds = dto.audience?.branchIds ?? [];
      data.departmentIds = dto.audience?.departmentIds ?? [];
      data.roleNames = dto.audience?.roleNames ?? [];
    }

    if (dto.questions) {
      data.questions = {
        deleteMany: {},
        create: this.normalizeQuestions(dto.questions).map((q, index) => ({
          order: index,
          text: q.text.trim(),
          type: q.type,
          options: q.options ?? [],
          required: q.required ?? true,
        })),
      };
    }

    return this.prisma.survey.update({
      where: { id },
      data,
      include: { questions: { orderBy: { order: 'asc' } } },
    });
  }

  async delete(companyId: string, id: string) {
    const survey = await this.prisma.survey.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!survey) {
      throw new NotFoundException('Survey not found in your workspace');
    }
    await this.prisma.survey.delete({ where: { id } });
    return { success: true };
  }

  async getResults(companyId: string, id: string) {
    const survey = await this.prisma.survey.findFirst({
      where: { id, companyId },
      include: {
        questions: { orderBy: { order: 'asc' } },
        responses: {
          orderBy: { submittedAt: 'asc' },
          include: {
            answers: true,
            employee: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
      },
    });
    if (!survey) {
      throw new NotFoundException('Survey not found in your workspace');
    }

    const assignedCount = await this.prisma.employee.count({
      where: {
        companyId,
        employmentStatus: 'ACTIVE',
        ...buildEmployeeAudienceWhere(survey),
      },
    });
    const submitted = survey.responses.length;
    const responseRate =
      assignedCount > 0
        ? Math.round((submitted / assignedCount) * 1000) / 10
        : 0;

    const questions = survey.questions.map((question) => {
      const answers = survey.responses.flatMap((response) =>
        response.answers
          .filter((a) => a.questionId === question.id)
          .map((a) => ({
            value: a.value,
            employee: response.employee,
          })),
      );

      if (
        question.type === 'SINGLE' ||
        question.type === 'MULTI' ||
        question.type === 'YESNO'
      ) {
        // For YESNO there are no stored options — count the canonical labels.
        const optionLabels =
          question.type === 'YESNO'
            ? ['Yes', 'No']
            : question.options;
        const counts: Record<string, number> = {};
        for (const label of optionLabels) counts[label] = 0;
        for (const answer of answers) {
          const picked =
            question.type === 'MULTI'
              ? this.parseMultiValue(answer.value)
              : question.type === 'YESNO'
                ? [this.canonicalYesNo(answer.value)]
                : [answer.value];
          for (const value of picked) {
            if (value in counts) counts[value] += 1;
          }
        }
        return {
          questionId: question.id,
          order: question.order,
          text: question.text,
          type: question.type,
          required: question.required,
          answerCount: answers.length,
          counts: optionLabels.map((label) => ({
            option: label,
            count: counts[label],
          })),
        };
      }

      if (question.type === 'RATING') {
        const distribution: Record<string, number> = {
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
        };
        let sum = 0;
        let counted = 0;
        for (const answer of answers) {
          const rating = parseInt(answer.value, 10);
          if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
            distribution[String(rating)] += 1;
            sum += rating;
            counted += 1;
          }
        }
        return {
          questionId: question.id,
          order: question.order,
          text: question.text,
          type: question.type,
          required: question.required,
          answerCount: counted,
          average: counted > 0 ? Math.round((sum / counted) * 100) / 100 : null,
          distribution: [1, 2, 3, 4, 5].map((r) => ({
            rating: r,
            count: distribution[String(r)],
          })),
        };
      }

      // TEXT — list answers; hide who said what when the survey is anonymous
      return {
        questionId: question.id,
        order: question.order,
        text: question.text,
        type: question.type,
        required: question.required,
        answerCount: answers.length,
        answers: answers.map((answer) =>
          survey.anonymous
            ? { value: answer.value }
            : {
                value: answer.value,
                employeeName:
                  `${answer.employee.firstName} ${answer.employee.lastName}`.trim(),
              },
        ),
      };
    });

    return {
      survey: {
        id: survey.id,
        title: survey.title,
        description: survey.description,
        status: survey.status,
        anonymous: survey.anonymous,
        dueDate: survey.dueDate,
      },
      assignedCount,
      submittedCount: submitted,
      responseRate,
      questions,
    };
  }

  // ─────────────────────────────────────────────────────────────
  // Employee surface
  // ─────────────────────────────────────────────────────────────

  async listMine(employeeId: string) {
    const me = await this.getAudienceContext(employeeId);
    const now = new Date();

    const surveys = await this.prisma.survey.findMany({
      where: {
        companyId: me.companyId,
        status: 'PUBLISHED',
        OR: [{ dueDate: null }, { dueDate: { gte: now } }],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        questions: { select: { id: true } },
        responses: {
          where: { employeeId: me.id },
          select: { id: true, submittedAt: true },
        },
      },
    });

    return surveys
      .filter((survey) => audienceMatchesEmployee(survey, toAudienceContext(me)))
      .map((survey) => ({
        id: survey.id,
        title: survey.title,
        description: survey.description,
        anonymous: survey.anonymous,
        dueDate: survey.dueDate,
        totalQuestions: survey.questions.length,
        submitted: survey.responses.length > 0,
      }));
  }

  async getMine(employeeId: string, id: string) {
    const me = await this.getAudienceContext(employeeId);
    const survey = await this.prisma.survey.findFirst({
      where: { id, companyId: me.companyId },
      include: { questions: { orderBy: { order: 'asc' } } },
    });
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }

    // 403 when not assigned / not open — never leak unassigned surveys
    if (survey.status !== 'PUBLISHED') {
      throw new ForbiddenException('This survey is not open');
    }
    if (survey.dueDate && survey.dueDate.getTime() < Date.now()) {
      throw new ForbiddenException('This survey is past its due date');
    }
    if (!audienceMatchesEmployee(survey, toAudienceContext(me))) {
      throw new ForbiddenException('You are not part of this survey audience');
    }

    const myResponse = await this.prisma.surveyResponse.findUnique({
      where: { surveyId_employeeId: { surveyId: survey.id, employeeId: me.id } },
      include: { answers: { select: { questionId: true, value: true } } },
    });

    return {
      id: survey.id,
      title: survey.title,
      description: survey.description,
      anonymous: survey.anonymous,
      dueDate: survey.dueDate,
      totalQuestions: survey.questions.length,
      submitted: !!myResponse,
      questions: survey.questions.map((q) => ({
        id: q.id,
        order: q.order,
        text: q.text,
        type: q.type,
        options: q.options,
        required: q.required,
      })),
      myAnswers: myResponse?.answers ?? [],
    };
  }

  async submit(employeeId: string, id: string, dto: SubmitSurveyDto) {
    const me = await this.getAudienceContext(employeeId);
    const survey = await this.prisma.survey.findFirst({
      where: { id, companyId: me.companyId },
      include: { questions: { orderBy: { order: 'asc' } } },
    });
    if (!survey) {
      throw new NotFoundException('Survey not found');
    }
    if (survey.status !== 'PUBLISHED') {
      throw new ForbiddenException('This survey is not open for responses');
    }
    if (survey.dueDate && survey.dueDate.getTime() < Date.now()) {
      throw new ForbiddenException('This survey is past its due date');
    }
    if (!audienceMatchesEmployee(survey, toAudienceContext(me))) {
      throw new ForbiddenException('You are not part of this survey audience');
    }

    // Validate every answer against its question, then enforce required ones
    const questionsById = new Map(survey.questions.map((q) => [q.id, q]));
    const seen = new Set<string>();
    const rows: { questionId: string; value: string }[] = [];

    for (const answer of dto.answers) {
      const question = questionsById.get(answer.questionId);
      if (!question) {
        throw new BadRequestException(
          `Unknown question: ${answer.questionId}`,
        );
      }
      if (seen.has(answer.questionId)) {
        throw new BadRequestException(
          `Duplicate answer for question: ${answer.questionId}`,
        );
      }
      seen.add(answer.questionId);

      const value = this.validateAnswerValue(question, answer.value);
      rows.push({ questionId: question.id, value });
    }

    const missing = survey.questions
      .filter((q) => q.required)
      .filter((q) => {
        const row = rows.find((r) => r.questionId === q.id);
        return !row || !row.value.trim();
      });
    if (missing.length > 0) {
      throw new BadRequestException(
        `Required questions not answered: ${missing.map((q) => q.text).join('; ')}`,
      );
    }

    // One submission per employee — upsert the response, replace its answers
    const result = await this.prisma.$transaction(async (tx) => {
      const response = await tx.surveyResponse.upsert({
        where: {
          surveyId_employeeId: { surveyId: survey.id, employeeId: me.id },
        },
        create: { surveyId: survey.id, employeeId: me.id },
        update: { submittedAt: new Date() },
      });

      await tx.surveyAnswer.deleteMany({ where: { responseId: response.id } });
      await tx.surveyAnswer.createMany({
        data: rows.map((row) => ({
          responseId: response.id,
          questionId: row.questionId,
          value: row.value,
        })),
      });

      return response;
    });

    return {
      id: result.id,
      surveyId: survey.id,
      submitted: true,
      submittedAt: result.submittedAt,
    };
  }

  // ─────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────

  private async getAudienceContext(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: EMPLOYEE_AUDIENCE_INCLUDE,
    });
    if (!employee) {
      throw new ForbiddenException('Employee profile not found');
    }
    return employee;
  }

  /** Validate options/types at write time so stored surveys are always sane. */
  private normalizeQuestions(
    questions: SurveyQuestionInputDto[],
  ): SurveyQuestionInputDto[] {
    if (!questions || questions.length === 0) {
      throw new BadRequestException('A survey needs at least one question');
    }
    return questions.map((q) => {
      if (!SURVEY_QUESTION_TYPES.includes(q.type)) {
        throw new BadRequestException(`Unsupported question type: ${q.type}`);
      }
      if (q.type === 'SINGLE' || q.type === 'MULTI') {
        const options = (q.options ?? [])
          .map((o) => (o ?? '').trim())
          .filter(Boolean);
        if (options.length < 2) {
          throw new BadRequestException(
            `${q.type} questions need at least 2 options: "${q.text}"`,
          );
        }
        return { ...q, text: q.text.trim(), options };
      }
      // RATING / TEXT / YESNO carry no options
      return { ...q, text: q.text.trim(), options: undefined };
    });
  }

  /** Validate + canonicalize a submitted answer value for its question type. */
  private validateAnswerValue(
    question: { type: string; text: string; options: string[] },
    rawValue: string,
  ): string {
    const value = (rawValue ?? '').trim();

    switch (question.type) {
      case 'SINGLE': {
        if (!question.options.includes(value)) {
          throw new BadRequestException(
            `Invalid option for question: "${question.text}"`,
          );
        }
        return value;
      }
      case 'MULTI': {
        // MULTI is stored as a JSON array of selected option texts
        let picked: unknown;
        try {
          picked = JSON.parse(value);
        } catch {
          throw new BadRequestException(
            `Invalid selection for question: "${question.text}"`,
          );
        }
        if (
          !Array.isArray(picked) ||
          picked.some(
            (p) => typeof p !== 'string' || !question.options.includes(p),
          )
        ) {
          throw new BadRequestException(
            `Invalid selection for question: "${question.text}"`,
          );
        }
        // De-duplicate while preserving order
        return JSON.stringify([...new Set(picked as string[])]);
      }
      case 'RATING': {
        const rating = parseInt(value, 10);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          throw new BadRequestException(
            `Rating must be 1..5 for question: "${question.text}"`,
          );
        }
        return String(rating);
      }
      case 'YESNO': {
        const normalized = value.toLowerCase();
        if (normalized !== 'yes' && normalized !== 'no') {
          throw new BadRequestException(
            `Answer must be Yes or No for question: "${question.text}"`,
          );
        }
        return normalized === 'yes' ? 'Yes' : 'No';
      }
      case 'TEXT':
      default:
        return value;
    }
  }

  private parseMultiValue(value: string): string[] {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter((p): p is string => typeof p === 'string');
      }
    } catch {
      // fall through to legacy comma-separated storage
    }
    return value
      .split(MULTI_SEPARATOR)
      .map((v) => v.trim())
      .filter(Boolean);
  }

  private canonicalYesNo(value: string): string {
    return value.trim().toLowerCase() === 'no' ? 'No' : 'Yes';
  }
}
