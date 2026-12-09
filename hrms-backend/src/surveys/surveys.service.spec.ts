import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { SurveysService } from './surveys.service';
import { PrismaService } from '../prisma/prisma.service';

describe('SurveysService', () => {
  let service: SurveysService;
  let prisma: any;

  const me = {
    id: 'emp-1',
    companyId: 'c1',
    branchId: 'b1',
    departmentId: 'd1',
    role: 'EMPLOYEE',
    department: { branchId: null },
    customRole: null,
    designation: null,
  };

  const survey = {
    id: 's1',
    companyId: 'c1',
    title: 'Engagement',
    status: 'PUBLISHED',
    anonymous: true,
    dueDate: null,
    branchIds: [],
    departmentIds: [],
    roleNames: [],
    questions: [
      {
        id: 'q1',
        order: 0,
        text: 'Rate the canteen',
        type: 'RATING',
        options: [],
        required: true,
      },
      {
        id: 'q2',
        order: 1,
        text: 'Favorite perk?',
        type: 'SINGLE',
        options: ['Gym', 'Snacks'],
        required: true,
      },
      {
        id: 'q3',
        order: 2,
        text: 'Any comments?',
        type: 'TEXT',
        options: [],
        required: false,
      },
    ],
  };

  beforeEach(async () => {
    prisma = {
      employee: { findUnique: jest.fn().mockResolvedValue(me), count: jest.fn() },
      survey: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      surveyResponse: {
        upsert: jest.fn(),
        findUnique: jest.fn(),
        deleteMany: jest.fn(),
      },
      surveyAnswer: { deleteMany: jest.fn(), createMany: jest.fn() },
      $transaction: jest.fn((cb) => cb(prisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [SurveysService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<SurveysService>(SurveysService);
  });

  describe('submit (one submission per employee)', () => {
    it('upserts a response and stores canonical answer values', async () => {
      prisma.survey.findFirst.mockResolvedValue(survey);
      prisma.surveyResponse.upsert.mockResolvedValue({
        id: 'r1',
        surveyId: 's1',
        employeeId: 'emp-1',
        submittedAt: new Date(),
      });

      const result = await service.submit('emp-1', 's1', {
        answers: [
          { questionId: 'q1', value: '4' },
          { questionId: 'q2', value: 'Gym' },
          { questionId: 'q3', value: '  More plants  ' },
        ],
      });

      expect(result.submitted).toBe(true);
      expect(prisma.surveyResponse.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { surveyId_employeeId: { surveyId: 's1', employeeId: 'emp-1' } },
        }),
      );
      const created = prisma.surveyAnswer.createMany.mock.calls[0][0].data;
      expect(created).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ questionId: 'q1', value: '4' }),
          expect.objectContaining({ questionId: 'q2', value: 'Gym' }),
          expect.objectContaining({ questionId: 'q3', value: 'More plants' }),
        ]),
      );
    });

    it('rejects answers that are not part of the question options', async () => {
      prisma.survey.findFirst.mockResolvedValue(survey);
      await expect(
        service.submit('emp-1', 's1', {
          answers: [
            { questionId: 'q2', value: 'Free coffee' },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects out-of-range ratings', async () => {
      prisma.survey.findFirst.mockResolvedValue(survey);
      await expect(
        service.submit('emp-1', 's1', {
          answers: [{ questionId: 'q1', value: '9' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('enforces required questions', async () => {
      prisma.survey.findFirst.mockResolvedValue(survey);
      await expect(
        service.submit('emp-1', 's1', {
          answers: [{ questionId: 'q3', value: 'text only' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('blocks closed surveys and past-due surveys', async () => {
      prisma.survey.findFirst.mockResolvedValue({ ...survey, status: 'CLOSED' });
      await expect(
        service.submit('emp-1', 's1', { answers: [{ questionId: 'q1', value: '4' }] }),
      ).rejects.toThrow(ForbiddenException);

      prisma.survey.findFirst.mockResolvedValue({
        ...survey,
        dueDate: new Date(Date.now() - 60_000),
      });
      await expect(
        service.submit('emp-1', 's1', { answers: [{ questionId: 'q1', value: '4' }] }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks employees outside the audience', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        ...survey,
        branchIds: ['b-other'],
      });
      await expect(
        service.submit('emp-1', 's1', { answers: [{ questionId: 'q1', value: '4' }] }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getMine guard', () => {
    it('returns questions with submitted state for assigned employees', async () => {
      prisma.survey.findFirst.mockResolvedValue(survey);
      prisma.surveyResponse.findUnique.mockResolvedValue({
        answers: [{ questionId: 'q1', value: '4' }],
      });

      const result = await service.getMine('emp-1', 's1');
      expect(result.submitted).toBe(true);
      expect(result.questions).toHaveLength(3);
      expect(result.myAnswers).toEqual([{ questionId: 'q1', value: '4' }]);
    });

    it('403s when not published / not assigned', async () => {
      prisma.survey.findFirst.mockResolvedValue({ ...survey, status: 'DRAFT' });
      await expect(service.getMine('emp-1', 's1')).rejects.toThrow(ForbiddenException);

      prisma.survey.findFirst.mockResolvedValue({
        ...survey,
        roleNames: ['HR Head'],
      });
      await expect(service.getMine('emp-1', 's1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getResults aggregation', () => {
    const responses = [
      {
        employee: { id: 'e1', firstName: 'Asha', lastName: 'R' },
        answers: [
          { questionId: 'q1', value: '5' },
          { questionId: 'q2', value: 'Gym' },
          { questionId: 'q3', value: 'Great' },
        ],
      },
      {
        employee: { id: 'e2', firstName: 'Vik', lastName: 'S' },
        answers: [
          { questionId: 'q1', value: '3' },
          { questionId: 'q2', value: 'Snacks' },
        ],
      },
    ];

    function resultsSurvey(anonymous: boolean) {
      return { ...survey, anonymous, responses };
    }

    it('computes rating average + distribution and option counts', async () => {
      prisma.survey.findFirst.mockResolvedValue(resultsSurvey(true));
      prisma.employee.count.mockResolvedValue(4);

      const results = await service.getResults('c1', 's1');
      expect(results.assignedCount).toBe(4);
      expect(results.submittedCount).toBe(2);
      expect(results.responseRate).toBe(50);

      const rating = results.questions.find((q) => q.questionId === 'q1')!;
      expect(rating.average).toBe(4);
      expect(rating.distribution).toEqual([
        { rating: 1, count: 0 },
        { rating: 2, count: 0 },
        { rating: 3, count: 1 },
        { rating: 4, count: 0 },
        { rating: 5, count: 1 },
      ]);

      const single = results.questions.find((q) => q.questionId === 'q2')!;
      expect(single.counts).toEqual([
        { option: 'Gym', count: 1 },
        { option: 'Snacks', count: 1 },
      ]);
    });

    it('anonymizes TEXT answers when the survey is anonymous, names them otherwise', async () => {
      prisma.survey.findFirst.mockResolvedValue(resultsSurvey(true));
      prisma.employee.count.mockResolvedValue(4);
      let results = await service.getResults('c1', 's1');
      const textAnonymous = results.questions.find((q) => q.questionId === 'q3')!
      expect(textAnonymous.answers![0].value).toBe('Great');
      expect(textAnonymous.answers![0].employeeName).toBeUndefined();

      prisma.survey.findFirst.mockResolvedValue(resultsSurvey(false));
      prisma.employee.count.mockResolvedValue(4);
      results = await service.getResults('c1', 's1');
      const textNamed = results.questions.find((q) => q.questionId === 'q3')!
      expect(textNamed.answers![0].employeeName).toBe('Asha R');
    });
  });

  describe('admin edits', () => {
    it('rejects question replacement once published', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        ...survey,
        status: 'PUBLISHED',
        _count: { responses: 0 },
      });
      await expect(
        service.update('c1', 's1', {
          questions: [{ text: 'New', type: 'TEXT' }],
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('allows status transitions (PUBLISHED -> CLOSED)', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        ...survey,
        status: 'PUBLISHED',
        _count: { responses: 2 },
      });
      prisma.survey.update.mockImplementation(({ data }) =>
        Promise.resolve({ ...survey, ...data }),
      );

      const updated = await service.update('c1', 's1', { status: 'CLOSED' } as any);
      expect(updated.status).toBe('CLOSED');
    });

    it('rejects SINGLE questions without options at create time', async () => {
      await expect(
        service.create('c1', {
          title: 'Bad',
          questions: [{ text: 'Pick one', type: 'SINGLE' }],
        } as any),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
