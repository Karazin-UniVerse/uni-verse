import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { CreateOpportunityDto } from './dto/create-opportunity.dto';
import { ApplyOpportunityDto } from './dto/apply-opportunity.dto';
import type { ValidationArguments } from 'class-validator';
import { OpportunitiesService } from './opportunities.service';
import { IsContactInfoConstraint } from './opportunities.helpers';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import {
  ApplicationStatus,
  OpportunityStatus,
  OpportunityTag,
  Role,
  type Prisma,
  type Opportunity,
  type OpportunityApplication,
} from '@universe/database';
import {
  OPPORTUNITY_MODERATE_ACTION,
  OPPORTUNITY_VIEW,
  OPPORTUNITY_VIEW_PARAM,
  OPPORTUNITY_ERROR,
} from '@universe/core/constants/opportunities';
import {
  NOTIFICATION_TYPE,
  OPPORTUNITY_NOTIFICATION_KEY,
} from '@universe/core/constants/notifications';

const publishedOpportunity: Opportunity = {
  id: 'race-opportunity',
  title: 'Research assistant',
  description: 'Research project',
  ownerContactInfo: '@research_lab',
  partnerInfo: null,
  status: 'PUBLISHED',
  lifecycleState: 'ACTIVE',
  acceptsApplications: true,
  paymentType: 'UNPAID',
  paymentDetails: null,
  details: null,
  moderationComment: null,
  moderationContentHash: null,
  tags: [],
  submittedAt: null,
  publishedAt: new Date('2026-10-01T10:00:00Z'),
  publishedTitle: null,
  publishedPaymentType: null,
  ownerId: 'owner',
  createdAt: new Date('2026-10-01T10:00:00Z'),
  updatedAt: new Date('2026-10-01T10:00:00Z'),
};

const withdrawnApplication: OpportunityApplication = {
  id: 'withdrawn-application',
  opportunityId: publishedOpportunity.id,
  applicantId: 'candidate',
  applicantName: 'Candidate',
  contactInfo: '@candidate',
  briefDescription: null,
  motivation: null,
  answers: null,
  ownerComment: null,
  reapplyCount: 1,
  withdrawnFromStatus: null,
  status: 'WITHDRAWN',
  createdAt: new Date('2026-10-01T10:00:00Z'),
  updatedAt: new Date('2026-10-01T10:00:00Z'),
};

describe('OpportunitiesService', () => {
  let service: OpportunitiesService;
  let prisma: PrismaService;
  let notificationsService: NotificationsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OpportunitiesService,
        {
          provide: PrismaService,
          useValue: {
            opportunity: {
              create: jest.fn(),
              findMany: jest.fn(),
              findUnique: jest.fn(),
              update: jest.fn(),
              delete: jest.fn(),
            },
            opportunityApplication: {
              findMany: jest.fn().mockResolvedValue([]),
              findUnique: jest.fn(),
              findFirst: jest.fn(),
              create: jest.fn(),
              update: jest.fn(),
              deleteMany: jest.fn(),
            },
            user: {
              findUnique: jest.fn(),
              findMany: jest.fn(),
            },
            notification: {
              deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
            opportunityFavorite: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            $transaction: jest.fn(async (callback) =>
              typeof callback === 'function' ? callback(prisma) : callback,
            ),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            createNotification: jest.fn(),
            createNotifications: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<OpportunitiesService>(OpportunitiesService);
    prisma = module.get<PrismaService>(PrismaService);
    notificationsService =
      module.get<NotificationsService>(NotificationsService);

    jest
      .spyOn(prisma, '$transaction')
      .mockImplementation(async (callback: any) =>
        typeof callback === 'function' ? callback(prisma) : callback,
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const mockModeratorLookup = (moderatorIds: string[]): void => {
    jest.spyOn(prisma.user, 'findMany').mockImplementation(((
      args: Prisma.UserFindManyArgs,
    ) => {
      const excludedId = (args.where?.id as Prisma.StringFilter | undefined)
        ?.not;

      return Promise.resolve(
        moderatorIds
          .filter((moderatorId) => moderatorId !== excludedId)
          .map((moderatorId) => ({ id: moderatorId })),
      );
    }) as unknown as typeof prisma.user.findMany);
  };

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('optional alternative contacts', () => {
    it.each([undefined, '', '   ', '  @organizer  '])(
      'should normalize organizer contact %s on creation',
      async (ownerContactInfo) => {
        await service.create(
          'owner',
          plainToInstance(CreateOpportunityDto, {
            title: 'Research',
            description: 'Research project',
            paymentType: 'UNPAID',
            ownerContactInfo,
          }),
        );

        expect(prisma.opportunity.create).toHaveBeenCalledWith({
          data: {
            title: 'Research',
            description: 'Research project',
            paymentType: 'UNPAID',
            ownerId: 'owner',
            status: 'DRAFT',
            ownerContactInfo:
              ownerContactInfo === '  @organizer  ' ? '@organizer' : '',
          },
        });
      },
    );

    it.each([
      { request: {}, expected: {} },
      { request: { ownerContactInfo: '' }, expected: { ownerContactInfo: '' } },
      {
        request: { ownerContactInfo: '   ' },
        expected: { ownerContactInfo: '' },
      },
      {
        request: { ownerContactInfo: '  @organizer  ' },
        expected: { ownerContactInfo: '@organizer' },
      },
    ])(
      'should preserve or normalize contact on update: $request',
      async ({ request, expected }) => {
        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          ...publishedOpportunity,
          status: 'DRAFT',
        });

        await service.update('owner', publishedOpportunity.id, request);

        expect(prisma.opportunity.update).toHaveBeenCalledWith({
          where: {
            id: publishedOpportunity.id,
            status: 'DRAFT',
            updatedAt: publishedOpportunity.updatedAt,
          },
          data: expected,
        });
      },
    );

    it.each([
      { contactInfo: undefined, expected: '' },
      { contactInfo: '   ', expected: '' },
      { contactInfo: '  @candidate  ', expected: '@candidate' },
    ])(
      'should persist normalized application contact $contactInfo',
      async ({ contactInfo, expected }) => {
        jest
          .spyOn(prisma.opportunity, 'findUnique')
          .mockResolvedValue(publishedOpportunity);
        jest.spyOn(prisma.opportunityApplication, 'create').mockResolvedValue({
          ...withdrawnApplication,
          status: 'SUBMITTED',
        });

        await service.apply(
          'candidate',
          publishedOpportunity.id,
          plainToInstance(ApplyOpportunityDto, {
            applicantName: 'Candidate',
            contactInfo,
          }),
        );

        expect(prisma.opportunityApplication.create).toHaveBeenCalledWith({
          data: {
            applicantName: 'Candidate',
            contactInfo: expected,
            applicantId: 'candidate',
            opportunityId: publishedOpportunity.id,
            status: 'SUBMITTED',
          },
        });
      },
    );

    it('should clear the previous contact when reapplying without one', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(withdrawnApplication);
      jest.spyOn(prisma.opportunityApplication, 'update').mockResolvedValue({
        ...withdrawnApplication,
        status: 'SUBMITTED',
        contactInfo: '',
      });

      await service.apply(
        'candidate',
        publishedOpportunity.id,
        plainToInstance(ApplyOpportunityDto, {
          applicantName: 'Candidate',
        }),
      );

      expect(prisma.opportunityApplication.update).toHaveBeenCalledWith({
        where: {
          id: withdrawnApplication.id,
          status: 'WITHDRAWN',
          reapplyCount: 1,
        },
        data: {
          applicantName: 'Candidate',
          contactInfo: '',
          briefDescription: null,
          motivation: null,
          answers: null,
          status: 'SUBMITTED',
          ownerComment: null,
          reapplyCount: { increment: 1 },
          withdrawnFromStatus: null,
          createdAt: expect.any(Date),
        },
      });
    });

    it('should load profile emails for both parties in my applications without private user fields', async () => {
      await service.getMyApplications('candidate');

      expect(prisma.opportunityApplication.findMany).toHaveBeenCalledWith({
        where: { applicantId: 'candidate' },
        include: {
          applicant: { select: { name: true, email: true } },
          opportunity: {
            include: {
              owner: { select: { id: true, name: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
    });

    it('should load the organizer profile email in my opportunities', async () => {
      await service.getMyOpportunities('owner');

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith({
        where: { ownerId: 'owner' },
        include: {
          owner: { select: { id: true, name: true, email: true } },
        },
        orderBy: { updatedAt: 'desc' },
      });
    });
  });

  describe('findOne', () => {
    it('returns opportunity if published', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue({ id: '1', status: 'PUBLISHED' } as any);
      const res = await service.findOne('1');

      expect(res).toEqual({ id: '1', status: 'PUBLISHED' });
    });

    it('throws NotFoundException if unpublished and not owner or moderator', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'other',
      } as any);
      await expect(
        service.findOne('1', 'user', ['MOODLE_STUDENT']),
      ).rejects.toThrow(NotFoundException);
    });

    it('returns opportunity if unpublished and caller is owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'owner1',
      } as any);
      const res = await service.findOne('1', 'owner1', ['MOODLE_STUDENT']);

      expect(res).toEqual({ id: '1', status: 'DRAFT', ownerId: 'owner1' });
    });

    it('returns opportunity if unpublished and caller is OPPORTUNITIES_MODERATOR', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'owner1',
      } as any);
      const res = await service.findOne('1', 'mod1', [
        'OPPORTUNITIES_MODERATOR',
      ]);

      expect(res).toEqual({ id: '1', status: 'DRAFT', ownerId: 'owner1' });
    });

    it('returns opportunity if unpublished and caller holds OPPORTUNITIES_MODERATOR among several roles', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'owner1',
      } as any);
      const res = await service.findOne('1', 'mod1', [
        'INSTRUCTOR',
        'OPPORTUNITIES_MODERATOR',
      ]);

      expect(res).toEqual({ id: '1', status: 'DRAFT', ownerId: 'owner1' });
    });

    it('throws NotFoundException if unpublished and caller is ADMIN', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'owner1',
      } as any);

      await expect(service.findOne('1', 'admin1', ['ADMIN'])).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException if opportunity not found in DB', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue(null);

      await expect(service.findOne('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('returns the lifecycle conflict message for a stale update that changes the lifecycle state', async () => {
      jest.spyOn(service, 'findOne').mockResolvedValue({
        ...publishedOpportunity,
        owner: { id: 'owner', name: 'Organizer', email: 'owner@example.com' },
        tags: [],
      });
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockRejectedValue({ code: 'P2025' });

      await expect(
        service.update('owner', publishedOpportunity.id, {
          lifecycleState: 'PAUSED',
        }),
      ).rejects.toMatchObject({
        constructor: ConflictException,
        message: OPPORTUNITY_ERROR.LIFECYCLE_CONFLICT,
      });
    });

    it.each([
      OpportunityStatus.DRAFT,
      OpportunityStatus.REQUIRES_CHANGES,
      OpportunityStatus.PUBLISHED,
    ])(
      'should reject a stale owner edit from %s without bypassing moderation',
      async (status) => {
        const snapshot = {
          ...publishedOpportunity,
          status,
          owner: { id: 'owner', name: 'Organizer', email: 'owner@example.com' },
          tags: [],
        };

        jest.spyOn(service, 'findOne').mockResolvedValue(snapshot);
        jest.spyOn(prisma.user, 'findMany').mockResolvedValue([]);
        jest
          .spyOn(prisma.opportunity, 'update')
          .mockRejectedValue({ code: 'P2025' });

        await expect(
          service.update('owner', snapshot.id, {
            title: 'Unreviewed title',
            tags: [OpportunityTag.IT],
          }),
        ).rejects.toMatchObject({
          constructor: ConflictException,
          message: OPPORTUNITY_ERROR.CHANGES_REQUIRED,
        });
        expect(prisma.opportunity.update).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: snapshot.id,
              status,
              updatedAt: snapshot.updatedAt,
            },
          }),
        );
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it.each([[[OpportunityTag.IT, OpportunityTag.REMOTE]], [[]]])(
      'writes tags %j on a published opportunity without remoderation',
      async (tags) => {
        jest.spyOn(service, 'findOne').mockResolvedValue({
          ...publishedOpportunity,
          owner: { id: 'owner', name: 'Organizer', email: 'owner@example.com' },
          tags: [OpportunityTag.LAW],
        });
        jest
          .spyOn(prisma.opportunity, 'update')
          .mockResolvedValue(publishedOpportunity);
        jest.spyOn(prisma.user, 'findMany').mockResolvedValue([]);

        await service.update('owner', publishedOpportunity.id, {
          title: publishedOpportunity.title,
          tags,
        });

        expect(prisma.opportunity.update).toHaveBeenCalledWith({
          where: {
            id: publishedOpportunity.id,
            status: 'PUBLISHED',
            updatedAt: publishedOpportunity.updatedAt,
          },
          data: { title: publishedOpportunity.title, tags },
        });
        expect(prisma.user.findMany).not.toHaveBeenCalled();
      },
    );

    it('resets status to READY_FOR_REVIEW, clears moderationComment, and notifies moderators if it was published', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        title: 'old',
        status: 'PUBLISHED',
        ownerId: 'user1',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        title: 'new',
        status: 'READY_FOR_REVIEW',
      } as any);
      jest
        .spyOn(prisma.user, 'findMany')
        .mockResolvedValue([{ id: 'mod-1' }] as any);

      await service.update('user1', '1', { title: 'new' } as any);

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: {
          id: '1',
          status: 'PUBLISHED',
          updatedAt: publishedOpportunity.updatedAt,
        },
        data: {
          title: 'new',
          status: 'READY_FOR_REVIEW',
          moderationComment: null,
          submittedAt: expect.any(Date),
          publishedTitle: 'old',
          publishedPaymentType: 'UNPAID',
        },
      });
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'mod-1',
          type: 'OPPORTUNITY_READY_FOR_REVIEW',
          link: '/opportunities/1',
        }),
      );
    });

    it('does not send READY_FOR_REVIEW to an owner who is also a moderator after editing a published opportunity', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        title: 'old',
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        title: 'new',
        status: 'READY_FOR_REVIEW',
      });
      mockModeratorLookup(['owner', 'other-moderator']);

      await service.update('owner', publishedOpportunity.id, {
        title: 'new',
      });

      expect(notificationsService.createNotification).toHaveBeenCalledTimes(1);
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'other-moderator',
          type: 'OPPORTUNITY_READY_FOR_REVIEW',
        }),
      );
    });

    it('does not reset status if only acceptsApplications changed on published opportunity', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user1',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({} as any);

      await service.update('user1', '1', { acceptsApplications: false });

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: {
          id: '1',
          status: 'PUBLISHED',
          updatedAt: publishedOpportunity.updatedAt,
          acceptsApplications: true,
          lifecycleState: publishedOpportunity.lifecycleState,
        },
        data: { acceptsApplications: false },
      });
    });

    it('does not reset status or notify moderators when update sends identical content fields alongside lifecycleState or acceptsApplications changes', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        ownerId: 'user1',
        status: 'PUBLISHED',
        lifecycleState: 'START',
        acceptsApplications: true,
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        ownerId: 'user1',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: false,
      });

      await service.update('user1', '1', {
        title: publishedOpportunity.title,
        description: publishedOpportunity.description,
        ownerContactInfo: publishedOpportunity.ownerContactInfo,
        paymentType: publishedOpportunity.paymentType,
        paymentDetails: publishedOpportunity.paymentDetails ?? undefined,
        lifecycleState: 'ACTIVE',
        acceptsApplications: false,
      });

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: {
          id: '1',
          status: 'PUBLISHED',
          updatedAt: publishedOpportunity.updatedAt,
          acceptsApplications: true,
          lifecycleState: 'START',
        },
        data: {
          title: publishedOpportunity.title,
          description: publishedOpportunity.description,
          ownerContactInfo: publishedOpportunity.ownerContactInfo,
          paymentType: publishedOpportunity.paymentType,
          paymentDetails: undefined,
          lifecycleState: 'ACTIVE',
          acceptsApplications: false,
        },
      });
      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it.each(['PAUSED', 'COMPLETED', 'CANCELLED'] as const)(
      'forces acceptsApplications to false when creating or updating with non-recruitment lifecycleState %s',
      async (lifecycleState) => {
        await service.create(
          'owner',
          plainToInstance(CreateOpportunityDto, {
            title: 'Research',
            description: 'Research project',
            paymentType: 'UNPAID',
            lifecycleState,
            acceptsApplications: true,
          }),
        );

        expect(prisma.opportunity.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            lifecycleState,
            acceptsApplications: false,
          }),
        });

        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          ...publishedOpportunity,
          id: '1',
          ownerId: 'owner',
          status: 'PUBLISHED',
          lifecycleState: 'ACTIVE',
          acceptsApplications: true,
        });
        jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
          ...publishedOpportunity,
          id: '1',
          ownerId: 'owner',
          status: 'PUBLISHED',
          lifecycleState,
          acceptsApplications: false,
        });

        await service.update('owner', '1', {
          lifecycleState,
          acceptsApplications: true,
        });

        expect(prisma.opportunity.update).toHaveBeenCalledWith({
          where: {
            id: '1',
            status: 'PUBLISHED',
            updatedAt: publishedOpportunity.updatedAt,
            acceptsApplications: true,
            lifecycleState: 'ACTIVE',
          },
          data: {
            lifecycleState,
            acceptsApplications: false,
          },
        });
      },
    );

    it('does not reset status if it was DRAFT', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'DRAFT',
        ownerId: 'user1',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({} as any);

      await service.update('user1', '1', { title: 'new' } as any);

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: {
          id: '1',
          status: 'DRAFT',
          updatedAt: publishedOpportunity.updatedAt,
        },
        data: { title: 'new' },
      });
    });

    it('throws ForbiddenException if user is not the owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'other-user',
      } as any);

      await expect(
        service.update('user1', '1', { title: 'new' } as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it.each([OpportunityStatus.READY_FOR_REVIEW, OpportunityStatus.REJECTED])(
      'throws BadRequestException when updating an opportunity in %s status',
      async (status) => {
        const snapshot = {
          ...publishedOpportunity,
          status,
          owner: { id: 'owner', name: 'Organizer', email: 'owner@example.com' },
          tags: [],
        };

        jest.spyOn(service, 'findOne').mockResolvedValue(snapshot);

        await expect(
          service.update('owner', snapshot.id, {
            title: 'Should Not Update',
          }),
        ).rejects.toMatchObject({
          constructor: BadRequestException,
          message:
            'Only opportunities in DRAFT, REQUIRES_CHANGES, or PUBLISHED status can be edited',
        });
        expect(prisma.opportunity.update).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it('rethrows unexpected database errors during update', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'DRAFT',
        ownerId: 'user1',
      } as any);
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockRejectedValue(new Error('Update DB error'));

      await expect(
        service.update('user1', '1', { title: 'new' } as any),
      ).rejects.toThrow('Update DB error');
    });
  });

  describe('moderate', () => {
    it.each(Object.values(OPPORTUNITY_MODERATE_ACTION))(
      'notifies an owner who is also a moderator when another moderator applies %s',
      async (action) => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
          roles: [Role.OPPORTUNITIES_MODERATOR],
        } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          ...publishedOpportunity,
          status: OpportunityStatus.READY_FOR_REVIEW,
        });
        jest
          .spyOn(prisma.opportunity, 'update')
          .mockResolvedValue(publishedOpportunity);

        await service.moderate('other-moderator', publishedOpportunity.id, {
          action,
          comment: 'Moderator comment',
        });

        expect(notificationsService.createNotification).toHaveBeenCalledWith({
          userId: publishedOpportunity.ownerId,
          type: NOTIFICATION_TYPE.OPPORTUNITY_MODERATED,
          title: 'notifications.opportunityModerated.title',
          message: JSON.stringify({
            opportunityTitle: publishedOpportunity.title,
            action,
            comment: 'Moderator comment',
          }),
          link: `/opportunities/${publishedOpportunity.id}`,
        });
      },
    );

    it.each([
      OPPORTUNITY_MODERATE_ACTION.REJECT,
      OPPORTUNITY_MODERATE_ACTION.REQUIRE_CHANGES,
    ])('should not change publication time for %s', async (action) => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        status: OpportunityStatus.READY_FOR_REVIEW,
      });
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockResolvedValue(publishedOpportunity);

      await service.moderate('moderator', publishedOpportunity.id, {
        action,
        comment: 'Correct the description',
      });

      const [update] = jest.mocked(prisma.opportunity.update).mock.calls;

      expect(update[0].data).not.toHaveProperty('publishedAt');
    });

    const approvalTime = new Date('2026-11-06T12:00:00Z');
    const firstPublicationTime = new Date('2026-10-01T10:00:00Z');

    it.each([
      [null, approvalTime],
      [firstPublicationTime, firstPublicationTime],
    ])(
      'should keep the first publication time on approval (previous: %s)',
      async (publishedAt, expectedPublishedAt) => {
        jest.useFakeTimers().setSystemTime(approvalTime);

        try {
          jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
            roles: [Role.OPPORTUNITIES_MODERATOR],
          } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
          jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
            ...publishedOpportunity,
            status: OpportunityStatus.READY_FOR_REVIEW,
            publishedAt,
          });
          jest
            .spyOn(prisma.opportunity, 'update')
            .mockResolvedValue(publishedOpportunity);

          await service.moderate('moderator', publishedOpportunity.id, {
            action: OPPORTUNITY_MODERATE_ACTION.APPROVE,
          });

          expect(prisma.opportunity.update).toHaveBeenCalledWith(
            expect.objectContaining({
              data: expect.objectContaining({
                status: OpportunityStatus.PUBLISHED,
                publishedAt: expectedPublishedAt,
              }),
            }),
          );
        } finally {
          jest.useRealTimers();
        }
      },
    );

    it.each(Object.values(OPPORTUNITY_MODERATE_ACTION))(
      'forbids %s on the moderator own opportunity without writes or notifications',
      async (action) => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
          id: 'moderator-1',
          roles: [Role.OPPORTUNITIES_MODERATOR],
        } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          id: 'own-opportunity',
          ownerId: 'moderator-1',
          status: 'READY_FOR_REVIEW',
        } as unknown as Awaited<
          ReturnType<typeof prisma.opportunity.findUnique>
        >);
        jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
          id: 'own-opportunity',
          ownerId: 'moderator-1',
        } as Awaited<ReturnType<typeof prisma.opportunity.update>>);

        await expect(
          service.moderate('moderator-1', 'own-opportunity', {
            action,
            comment: 'Review feedback',
          }),
        ).rejects.toThrow(ForbiddenException);
        expect(prisma.opportunity.update).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it('throws Forbidden if user is not OPPORTUNITIES_MODERATOR', async () => {
      jest
        .spyOn(prisma.user, 'findUnique')
        .mockResolvedValue({ id: 'user1', roles: ['MOODLE_STUDENT'] } as any);
      await expect(
        service.moderate('user1', 'opp1', {} as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws Forbidden if user is ADMIN because only OPPORTUNITIES_MODERATOR can moderate', async () => {
      jest
        .spyOn(prisma.user, 'findUnique')
        .mockResolvedValue({ id: 'user1', roles: ['ADMIN'] } as any);
      await expect(
        service.moderate('user1', 'opp1', {} as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException if opportunity is not in READY_FOR_REVIEW', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: ['OPPORTUNITIES_MODERATOR'],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'DRAFT',
      } as any);

      await expect(
        service.moderate('user1', 'opp1', { action: 'APPROVE' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('updates status and sends notification if user is OPPORTUNITIES_MODERATOR (APPROVE)', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: ['OPPORTUNITIES_MODERATOR'],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'READY_FOR_REVIEW',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
      } as any);
      await service.moderate('user1', 'opp1', { action: 'APPROVE' } as any);
      expect(prisma.opportunity.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PUBLISHED',
            moderationComment: null,
          }),
        }),
      );
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'owner1',
          link: '/opportunities/opp1',
        }),
      );
    });

    it('succeeds if user holds OPPORTUNITIES_MODERATOR among several roles', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: [Role.INSTRUCTOR, Role.OPPORTUNITIES_MODERATOR],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'READY_FOR_REVIEW',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
      } as any);

      await service.moderate('user1', 'opp1', { action: 'APPROVE' } as any);

      expect(prisma.opportunity.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'PUBLISHED' }),
        }),
      );
    });

    it('updates status to REJECTED when action is REJECT', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: ['OPPORTUNITIES_MODERATOR'],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'READY_FOR_REVIEW',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
      } as any);

      await service.moderate('user1', 'opp1', {
        action: 'REJECT',
        comment: 'Не відповідає вимогам',
      } as any);

      expect(prisma.opportunity.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'REJECTED',
            moderationComment: 'Не відповідає вимогам',
          }),
        }),
      );
    });

    it('updates status to REQUIRES_CHANGES when action is REQUIRE_CHANGES', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: ['OPPORTUNITIES_MODERATOR'],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'READY_FOR_REVIEW',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
      } as any);

      await service.moderate('user1', 'opp1', {
        action: 'REQUIRE_CHANGES',
        comment: 'Уточніть деталі',
      } as any);

      expect(prisma.opportunity.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'REQUIRES_CHANGES',
            moderationComment: 'Уточніть деталі',
          }),
        }),
      );
    });

    it.each(['REQUIRE_CHANGES', 'REJECT'] as const)(
      'throws BadRequestException if %s has no comment or empty comment',
      async (action) => {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
          id: 'user1',
          roles: ['OPPORTUNITIES_MODERATOR'],
        } as any);
        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          id: 'opp1',
          title: 'test',
          ownerId: 'owner1',
          status: 'READY_FOR_REVIEW',
        } as any);

        await expect(
          service.moderate('user1', 'opp1', {
            action,
            comment: '   ',
          } as any),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it('throws BadRequestException for unknown moderation action', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: ['OPPORTUNITIES_MODERATOR'],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'READY_FOR_REVIEW',
      } as any);

      await expect(
        service.moderate('user1', 'opp1', { action: 'INVALID' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException if opportunity was modified during moderation', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user1',
        roles: ['OPPORTUNITIES_MODERATOR'],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp1',
        title: 'test',
        ownerId: 'owner1',
        status: 'READY_FOR_REVIEW',
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockRejectedValue({
        code: 'P2025',
      });

      await expect(
        service.moderate('user1', 'opp1', { action: 'APPROVE' } as any),
      ).rejects.toThrow(ConflictException);
      expect(prisma.opportunity.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'opp1',
            status: 'READY_FOR_REVIEW',
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        }),
      );
      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('still returns moderated opportunity and logs when notification delivery fails', async () => {
      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation();

      try {
        jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
          id: 'moderator-1',
          roles: [Role.OPPORTUNITIES_MODERATOR],
        } as any);
        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          ...publishedOpportunity,
          id: 'opp1',
          ownerId: 'owner1',
          status: OpportunityStatus.READY_FOR_REVIEW,
        } as any);
        const moderatedOpportunity = {
          ...publishedOpportunity,
          id: 'opp1',
          ownerId: 'owner1',
          status: OpportunityStatus.PUBLISHED,
        };

        jest
          .spyOn(prisma.opportunity, 'update')
          .mockResolvedValue(moderatedOpportunity as any);
        jest
          .spyOn(notificationsService, 'createNotification')
          .mockRejectedValue(new Error('Notification transport down'));

        const result = await service.moderate('moderator-1', 'opp1', {
          action: OPPORTUNITY_MODERATE_ACTION.APPROVE,
        });

        expect(result).toEqual(moderatedOpportunity);
        expect(errorSpy).toHaveBeenCalledWith(
          'Failed to deliver moderation notification for opportunity opp1',
          expect.any(String),
        );
      } finally {
        errorSpy.mockRestore();
      }
    });

    it('rethrows unexpected database errors and handles non-Error notification failures during moderation', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as any);
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: 'opp1',
        ownerId: 'owner1',
        status: OpportunityStatus.READY_FOR_REVIEW,
      } as any);
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockRejectedValueOnce(new Error('Transaction failed'))
        .mockResolvedValueOnce({
          ...publishedOpportunity,
          id: 'opp1',
          ownerId: 'owner1',
          status: OpportunityStatus.REJECTED,
        } as any);

      await expect(
        service.moderate('moderator-1', 'opp1', {
          action: OPPORTUNITY_MODERATE_ACTION.APPROVE,
        }),
      ).rejects.toThrow('Transaction failed');

      jest
        .spyOn(notificationsService, 'createNotification')
        .mockRejectedValueOnce('raw rejection');

      await expect(
        service.moderate('moderator-1', 'opp1', {
          action: OPPORTUNITY_MODERATE_ACTION.REJECT,
          comment: 'Invalid',
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('create', () => {
    it('creates an opportunity with DRAFT status', async () => {
      const dto = {
        title: 'Тестова вакансія',
        description: 'Опис вакансії',
        paymentType: 'PAID' as const,
        ownerContactInfo: 'test@karazin.ua',
      };

      jest.spyOn(prisma.opportunity, 'create').mockResolvedValue({
        id: 'opp-1',
        ...dto,
        ownerId: 'user-1',
        status: 'DRAFT',
      } as any);

      const result = await service.create('user-1', dto);

      expect(prisma.opportunity.create).toHaveBeenCalledWith({
        data: {
          ...dto,
          ownerContactInfo: dto.ownerContactInfo?.trim() ?? '',
          ownerId: 'user-1',
          status: 'DRAFT',
        },
      });
      expect(result.id).toBe('opp-1');
    });
  });

  describe('findAll', () => {
    it('returns published opportunities with filters', async () => {
      jest
        .spyOn(prisma.opportunity, 'findMany')
        .mockResolvedValue([
          { id: '1', title: 'React dev', status: 'PUBLISHED' },
        ] as any);

      const result = await service.findAll({
        paymentType: 'PAID' as any,
        ownerId: 'owner-1',
        search: 'React',
      });

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith({
        where: {
          status: 'PUBLISHED',
          paymentType: 'PAID',
          ownerId: 'owner-1',
          OR: [
            { title: { contains: 'React', mode: 'insensitive' } },
            { description: { contains: 'React', mode: 'insensitive' } },
            { ownerContactInfo: { contains: 'React', mode: 'insensitive' } },
            {
              owner: {
                is: {
                  OR: [
                    { name: { contains: 'React', mode: 'insensitive' } },
                    { email: { contains: 'React', mode: 'insensitive' } },
                  ],
                },
              },
            },
          ],
        },
        orderBy: [
          { publishedAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        include: {
          owner: { select: { id: true, name: true, email: true } },
        },
      });
      expect(result).toHaveLength(1);
    });

    it('trims search queries and ignores whitespace-only search strings', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);

      await service.findAll({ search: '  @organizer  ' });

      expect(prisma.opportunity.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            status: 'PUBLISHED',
            OR: [
              { title: { contains: '@organizer', mode: 'insensitive' } },
              { description: { contains: '@organizer', mode: 'insensitive' } },
              {
                ownerContactInfo: {
                  contains: '@organizer',
                  mode: 'insensitive',
                },
              },
              {
                owner: {
                  is: {
                    OR: [
                      { name: { contains: '@organizer', mode: 'insensitive' } },
                      {
                        email: { contains: '@organizer', mode: 'insensitive' },
                      },
                    ],
                  },
                },
              },
            ],
          },
        }),
      );

      await service.findAll({ search: '   ' });

      expect(prisma.opportunity.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            status: 'PUBLISHED',
          },
        }),
      );
    });

    it('allows OPPORTUNITIES_MODERATOR to query moderation queue excluding own opportunities', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);

      await service.findAll(
        { status: OpportunityStatus.READY_FOR_REVIEW },
        'moderator',
        [Role.OPPORTUNITIES_MODERATOR],
      );

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: OpportunityStatus.READY_FOR_REVIEW,
            ownerId: { not: 'moderator' },
          }),
          orderBy: [
            { submittedAt: { sort: 'desc', nulls: 'last' } },
            { createdAt: 'desc' },
          ],
        }),
      );
    });

    it('excludes own opportunities when READY_FOR_REVIEW receives an empty ownerId filter', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);

      await service.findAll(
        { status: OpportunityStatus.READY_FOR_REVIEW, ownerId: '' },
        'moderator',
        [Role.OPPORTUNITIES_MODERATOR],
      );

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: OpportunityStatus.READY_FOR_REVIEW,
            ownerId: { not: 'moderator' },
          }),
        }),
      );
    });

    it('returns an empty list when moderator filters READY_FOR_REVIEW by their own ownerId', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);

      const result = await service.findAll(
        { status: OpportunityStatus.READY_FOR_REVIEW, ownerId: 'moderator' },
        'moderator',
        [Role.OPPORTUNITIES_MODERATOR],
      );

      expect(result).toEqual([]);
      expect(prisma.opportunity.findMany).not.toHaveBeenCalled();
    });

    it('still throws ForbiddenException when non-moderator filters READY_FOR_REVIEW by own ownerId', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);

      await expect(
        service.findAll(
          { status: OpportunityStatus.READY_FOR_REVIEW, ownerId: 'user-1' },
          'user-1',
          [Role.OPPORTUNITIES_USER],
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.opportunity.findMany).not.toHaveBeenCalled();
    });

    it('preserves ownerId filter in READY_FOR_REVIEW queue for another owner', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);

      await service.findAll(
        { status: OpportunityStatus.READY_FOR_REVIEW, ownerId: 'other-owner' },
        'moderator',
        [Role.OPPORTUNITIES_MODERATOR],
      );

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: OpportunityStatus.READY_FOR_REVIEW,
            ownerId: 'other-owner',
          }),
        }),
      );
    });

    it('does not exclude moderator own opportunities for non-queue statuses', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([]);
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);

      await service.findAll({ status: OpportunityStatus.DRAFT }, 'moderator', [
        Role.OPPORTUNITIES_MODERATOR,
      ]);

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: OpportunityStatus.DRAFT },
        }),
      );
    });

    it('throws ForbiddenException when non-moderator queries unpublished status', async () => {
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.ADMIN],
      } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
      await expect(
        service.findAll({ status: 'DRAFT' }, 'admin', [
          Role.OPPORTUNITIES_MODERATOR,
        ]),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.findAll({ status: 'READY_FOR_REVIEW' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('defaults to PUBLISHED when status is omitted', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([] as any);

      await service.findAll({});

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'PUBLISHED' }),
        }),
      );
    });

    it('filters by active recruitment states when isRecruiting is true', async () => {
      jest.spyOn(prisma.opportunity, 'findMany').mockResolvedValue([] as any);

      await service.findAll({ isRecruiting: true });

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            acceptsApplications: true,
            lifecycleState: { in: ['START', 'ACTIVE'] },
          }),
        }),
      );
    });
  });

  describe('delete', () => {
    it('should delete a draft and its applications on the transaction client', async () => {
      const draftOpportunity: Opportunity = {
        ...publishedOpportunity,
        id: 'draft-1',
        ownerId: 'owner-1',
        status: OpportunityStatus.DRAFT,
      };
      const transactionClient = {
        opportunityApplication: {
          deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
        opportunity: {
          delete: jest.fn().mockResolvedValue(draftOpportunity),
        },
      };

      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(draftOpportunity);
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementation(async (callback) =>
          callback(transactionClient as unknown as Prisma.TransactionClient),
        );

      const result = await service.delete('owner-1', 'draft-1');

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(
        transactionClient.opportunityApplication.deleteMany,
      ).toHaveBeenCalledWith({
        where: { opportunityId: 'draft-1' },
      });
      expect(transactionClient.opportunity.delete).toHaveBeenCalledWith({
        where: {
          id: 'draft-1',
          ownerId: 'owner-1',
          status: OpportunityStatus.DRAFT,
        },
      });
      expect(prisma.opportunityApplication.deleteMany).not.toHaveBeenCalled();
      expect(prisma.opportunity.delete).not.toHaveBeenCalled();
      expect(result).toEqual(draftOpportunity);
    });

    it('throws NotFoundException when opportunity does not exist', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue(null);

      await expect(service.delete('owner-1', 'nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException when user is not the owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: 'opp-1',
        ownerId: 'other-user',
        status: OpportunityStatus.DRAFT,
      });

      await expect(service.delete('owner-1', 'opp-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      OpportunityStatus.PUBLISHED,
      OpportunityStatus.REQUIRES_CHANGES,
      OpportunityStatus.READY_FOR_REVIEW,
      OpportunityStatus.REJECTED,
    ])(
      'throws BadRequestException when opportunity is in %s status instead of DRAFT',
      async (status) => {
        jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
          ...publishedOpportunity,
          id: 'opp-1',
          ownerId: 'owner-1',
          status,
        });

        await expect(service.delete('owner-1', 'opp-1')).rejects.toThrow(
          new BadRequestException(
            'Only opportunities in DRAFT status can be deleted',
          ),
        );
      },
    );

    it('should propagate a parent deletion failure after deleting applications on the transaction client', async () => {
      const transactionClient = {
        opportunityApplication: {
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        opportunity: {
          delete: jest
            .fn()
            .mockRejectedValue(new Error('Parent delete failed')),
        },
      };

      jest
        .spyOn(prisma, '$transaction')
        .mockImplementation(async (callback) =>
          callback(transactionClient as unknown as Prisma.TransactionClient),
        );
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: 'opp-1',
        ownerId: 'owner-1',
        status: OpportunityStatus.DRAFT,
      });
      await expect(service.delete('owner-1', 'opp-1')).rejects.toThrow(
        'Parent delete failed',
      );
      expect(
        transactionClient.opportunityApplication.deleteMany,
      ).toHaveBeenCalledWith({
        where: { opportunityId: 'opp-1' },
      });
      expect(transactionClient.opportunity.delete).toHaveBeenCalledTimes(1);
      expect(prisma.opportunityApplication.deleteMany).not.toHaveBeenCalled();
      expect(prisma.opportunity.delete).not.toHaveBeenCalled();
    });

    it('translates P2025 predicate mismatch into BadRequestException if status changes before delete', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: 'opp-1',
        ownerId: 'owner-1',
        status: OpportunityStatus.DRAFT,
      });
      jest
        .spyOn(prisma.opportunityApplication, 'deleteMany')
        .mockResolvedValue({ count: 0 });
      jest
        .spyOn(prisma.opportunity, 'delete')
        .mockRejectedValue({ code: 'P2025' });

      await expect(service.delete('owner-1', 'opp-1')).rejects.toThrow(
        new BadRequestException(
          'Only opportunities in DRAFT status can be deleted',
        ),
      );
    });
  });

  describe('changeStatus', () => {
    it('logs failed moderator deliveries without failing submission or skipping other moderators', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        status: 'DRAFT',
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        status: 'READY_FOR_REVIEW',
      });
      jest
        .spyOn(prisma.user, 'findMany')
        .mockResolvedValue([
          { id: 'moderator-one' },
          { id: 'moderator-two' },
        ] as Awaited<ReturnType<typeof prisma.user.findMany>>);
      const deliveryError = new Error('Notification write failed');
      const deliveries = jest
        .spyOn(notificationsService, 'createNotification')
        .mockRejectedValueOnce(deliveryError)
        .mockResolvedValueOnce({
          id: 'notification-two',
          userId: 'moderator-two',
          title: 'notifications.opportunityReadyForReview.title',
          message: '{}',
          type: 'OPPORTUNITY_READY_FOR_REVIEW',
          link: '/opportunities/race-opportunity',
          isRead: false,
          createdAt: new Date(),
        });
      const logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await expect(
        service.changeStatus(
          'owner',
          publishedOpportunity.id,
          'READY_FOR_REVIEW',
        ),
      ).resolves.toMatchObject({ status: 'READY_FOR_REVIEW' });

      expect(deliveries).toHaveBeenCalledTimes(2);
      expect(deliveries).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'moderator-two' }),
      );
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining('moderator-one'),
        deliveryError.stack,
      );
    });

    it('logs moderator lookup failures without failing the committed submission', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        status: 'DRAFT',
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        status: 'READY_FOR_REVIEW',
      });
      const lookupError = new Error('Moderator lookup failed');

      jest.spyOn(prisma.user, 'findMany').mockRejectedValue(lookupError);
      const logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await expect(
        service.changeStatus(
          'owner',
          publishedOpportunity.id,
          'READY_FOR_REVIEW',
        ),
      ).resolves.toMatchObject({ status: 'READY_FOR_REVIEW' });

      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining(publishedOpportunity.id),
        lookupError.stack,
      );
      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });
    it('throws NotFoundException if not owner and opportunity is unpublished', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'other-user',
      } as any);

      await expect(
        service.changeStatus('user-1', '1', 'READY_FOR_REVIEW'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException if not owner and opportunity is published', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'other-user',
      } as any);

      await expect(
        service.changeStatus('user-1', '1', 'READY_FOR_REVIEW'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException if transition is invalid', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
      } as any);

      await expect(
        service.changeStatus('user-1', '1', 'READY_FOR_REVIEW'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException if target status is not READY_FOR_REVIEW', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'user-1',
      } as any);

      await expect(
        service.changeStatus('user-1', '1', 'PUBLISHED' as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('updates status to READY_FOR_REVIEW and resets moderationComment when valid', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        title: 'Title 1',
        status: 'DRAFT',
        ownerId: 'user-1',
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        id: '1',
        title: 'Title 1',
        status: 'READY_FOR_REVIEW',
      } as any);
      jest
        .spyOn(prisma.user, 'findMany')
        .mockResolvedValue([{ id: 'mod-1' }, { id: 'mod-2' }] as any);

      const result = await service.changeStatus(
        'user-1',
        '1',
        'READY_FOR_REVIEW',
      );

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: {
          status: 'READY_FOR_REVIEW',
          moderationComment: null,
          submittedAt: expect.any(Date),
        },
      });
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          roles: { has: Role.OPPORTUNITIES_MODERATOR },
          id: { not: 'user-1' },
        },
        select: { id: true },
      });
      expect(notificationsService.createNotification).toHaveBeenCalledTimes(2);
      expect(notificationsService.createNotification).toHaveBeenCalledWith({
        userId: 'mod-1',
        type: 'OPPORTUNITY_READY_FOR_REVIEW',
        title: 'notifications.opportunityReadyForReview.title',
        message: JSON.stringify({ opportunityTitle: 'Title 1' }),
        link: '/opportunities/1',
      });
      expect(result.status).toBe('READY_FOR_REVIEW');
    });

    it('rethrows unexpected errors during changeStatus', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        title: 'Title 1',
        status: 'DRAFT',
        ownerId: 'user-1',
      } as any);
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockRejectedValue(new Error('Status DB error'));

      await expect(
        service.changeStatus('user-1', '1', 'READY_FOR_REVIEW'),
      ).rejects.toThrow('Status DB error');
    });

    it('does not send READY_FOR_REVIEW to an owner who is also a moderator', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        status: 'DRAFT',
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        status: 'READY_FOR_REVIEW',
      });
      mockModeratorLookup(['owner', 'other-moderator']);

      await service.changeStatus(
        'owner',
        publishedOpportunity.id,
        'READY_FOR_REVIEW',
      );

      expect(notificationsService.createNotification).toHaveBeenCalledTimes(1);
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'other-moderator',
          type: 'OPPORTUNITY_READY_FOR_REVIEW',
        }),
      );
    });
  });

  describe('changeLifecycleState', () => {
    it('throws ForbiddenException if not owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'other',
      });

      await expect(
        service.changeLifecycleState('user-1', '1', 'ACTIVE'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('updates lifecycleState when caller is owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        lifecycleState: 'PAUSED',
      });

      const result = await service.changeLifecycleState(
        'user-1',
        '1',
        'PAUSED',
      );

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: {
          id: '1',
          status: 'PUBLISHED',
          updatedAt: publishedOpportunity.updatedAt,
          lifecycleState: 'ACTIVE',
          acceptsApplications: true,
        },
        data: { lifecycleState: 'PAUSED', acceptsApplications: false },
      });
      expect(result.lifecycleState).toBe('PAUSED');
    });

    it('leaves acceptsApplications untouched when changing to a recruitment phase', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
      });
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        lifecycleState: 'ACTIVE',
      });

      const result = await service.changeLifecycleState(
        'user-1',
        '1',
        'ACTIVE',
      );

      expect(prisma.opportunity.update).toHaveBeenCalledWith({
        where: {
          id: '1',
          status: 'PUBLISHED',
          updatedAt: publishedOpportunity.updatedAt,
          lifecycleState: 'ACTIVE',
        },
        data: { lifecycleState: 'ACTIVE' },
      });
      expect(result.lifecycleState).toBe('ACTIVE');
    });

    it('throws ConflictException when concurrent modification causes P2025 during lifecycle change', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
      } as any);
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockRejectedValue({ code: 'P2025' });

      await expect(
        service.changeLifecycleState('user-1', '1', 'PAUSED'),
      ).rejects.toMatchObject({
        constructor: ConflictException,
        message: OPPORTUNITY_ERROR.LIFECYCLE_CONFLICT,
      });
    });

    it('rethrows unexpected database errors during lifecycle change', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
      } as any);
      jest
        .spyOn(prisma.opportunity, 'update')
        .mockRejectedValue(new Error('Database failure'));

      await expect(
        service.changeLifecycleState('user-1', '1', 'ACTIVE'),
      ).rejects.toThrow('Database failure');
    });

    it('notifies subscribers when a non-recruitment phase closes acceptsApplications without changing lifecycleState', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
        lifecycleState: 'PAUSED',
        acceptsApplications: true,
      } as any);
      jest.spyOn(prisma.opportunity, 'update').mockResolvedValue({
        ...publishedOpportunity,
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
        lifecycleState: 'PAUSED',
        acceptsApplications: false,
      } as any);
      jest
        .spyOn(prisma.opportunityFavorite, 'findMany')
        .mockResolvedValue([{ userId: 'subscriber-1' }] as any);

      await service.changeLifecycleState('user-1', '1', 'PAUSED');

      expect(prisma.opportunityFavorite.findMany).toHaveBeenCalledWith({
        where: { opportunityId: '1' },
        select: { userId: true },
      });
    });
  });

  describe('getOpportunityApplications', () => {
    it('throws ForbiddenException if not owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'other',
      } as any);

      await expect(
        service.getOpportunityApplications('user-1', '1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('returns non-withdrawn and owner-tracked withdrawn applications when caller is owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        ownerId: 'user-1',
      } as any);
      jest
        .spyOn(prisma.opportunityApplication, 'findMany')
        .mockResolvedValue([{ id: 'app-1', applicantId: 'user-2' }] as any);

      const result = await service.getOpportunityApplications('user-1', '1');

      expect(prisma.opportunityApplication.findMany).toHaveBeenCalledWith({
        where: {
          opportunityId: '1',
          OR: [
            { status: { not: ApplicationStatus.WITHDRAWN } },
            { withdrawnFromStatus: { in: ['UNDER_REVIEW', 'ACCEPTED'] } },
          ],
        },
        include: { applicant: { select: { name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
      });
      expect(result).toHaveLength(1);
    });
  });

  describe('updateApplicationStatus', () => {
    it('throws NotFoundException if application not found', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(null);

      await expect(
        service.updateApplicationStatus({
          userId: 'user-1',
          applicationId: 'app-1',
          status: 'ACCEPTED' as any,
          reapplyCount: 1,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException if caller is not opportunity owner', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue({
          id: 'app-1',
          opportunity: { ownerId: 'other' },
        } as any);

      await expect(
        service.updateApplicationStatus({
          userId: 'user-1',
          applicationId: 'app-1',
          status: 'ACCEPTED' as any,
          reapplyCount: 1,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    const statusApp = (status: string) => ({
      ...withdrawnApplication,
      id: 'app-1',
      status: status as ApplicationStatus,
      applicantId: 'applicant-1',
      opportunityId: 'opp-1',
      opportunity: {
        ...publishedOpportunity,
        id: 'opp-1',
        title: 'React dev',
        ownerId: 'user-1',
      },
    });

    it('updates status conditionally and notifies the applicant', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(statusApp('UNDER_REVIEW'));
      jest.spyOn(prisma.opportunityApplication, 'update').mockResolvedValue({
        id: 'app-1',
        status: 'ACCEPTED',
      } as any);

      const result = await service.updateApplicationStatus({
        userId: 'user-1',
        applicationId: 'app-1',
        status: 'ACCEPTED',
        reapplyCount: 1,
        ownerComment: 'Вітаємо',
      });

      expect(prisma.opportunityApplication.update).toHaveBeenCalledWith({
        where: { id: 'app-1', status: 'UNDER_REVIEW', reapplyCount: 1 },
        data: { status: 'ACCEPTED', ownerComment: 'Вітаємо' },
      });
      expect(result.status).toBe('ACCEPTED');
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'applicant-1',
          link: '/opportunities/opp-1',
        }),
        prisma,
      );
    });

    it('writes the decision and the notification in one transaction', async () => {
      const tx = {
        opportunityApplication: {
          update: jest
            .fn()
            .mockResolvedValue({ id: 'app-1', status: 'ACCEPTED' }),
        },
      };

      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(statusApp('SUBMITTED'));
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementation(async (callback) =>
          callback(tx as unknown as Prisma.TransactionClient),
        );

      await service.updateApplicationStatus({
        userId: 'user-1',
        applicationId: 'app-1',
        status: 'ACCEPTED',
        reapplyCount: 1,
      });

      expect(tx.opportunityApplication.update).toHaveBeenCalledTimes(1);
      expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'applicant-1' }),
        tx,
      );
    });

    it.each([
      ['SUBMITTED', 'UNDER_REVIEW'],
      ['SUBMITTED', 'ACCEPTED'],
      ['SUBMITTED', 'REJECTED'],
      ['UNDER_REVIEW', 'ACCEPTED'],
      ['UNDER_REVIEW', 'REJECTED'],
    ])('allows %s -> %s', async (from, to) => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(statusApp(from));
      jest.spyOn(prisma.opportunityApplication, 'update').mockResolvedValue({
        ...withdrawnApplication,
        id: 'app-1',
        status: to as ApplicationStatus,
      });

      await service.updateApplicationStatus({
        userId: 'user-1',
        applicationId: 'app-1',
        status: to as ApplicationStatus,
        reapplyCount: 1,
      });

      expect(prisma.opportunityApplication.update).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['SUBMITTED', 'SUBMITTED'],
      ['SUBMITTED', 'WITHDRAWN'],
      ['UNDER_REVIEW', 'SUBMITTED'],
      ['UNDER_REVIEW', 'UNDER_REVIEW'],
      ['UNDER_REVIEW', 'WITHDRAWN'],
      ['ACCEPTED', 'REJECTED'],
      ['ACCEPTED', 'UNDER_REVIEW'],
      ['ACCEPTED', 'ACCEPTED'],
      ['REJECTED', 'ACCEPTED'],
      ['REJECTED', 'REJECTED'],
      ['WITHDRAWN', 'ACCEPTED'],
      ['WITHDRAWN', 'UNDER_REVIEW'],
    ])(
      'denies %s -> %s with 409 and no write or notification',
      async (from, to) => {
        jest
          .spyOn(prisma.opportunityApplication, 'findUnique')
          .mockResolvedValue(statusApp(from));

        await expect(
          service.updateApplicationStatus({
            userId: 'user-1',
            applicationId: 'app-1',
            status: to as ApplicationStatus,
            reapplyCount: 1,
          }),
        ).rejects.toThrow(
          new ConflictException(OPPORTUNITY_ERROR.INVALID_STATUS_TRANSITION),
        );

        expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it('returns 409 and does not notify when the status changed concurrently', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(statusApp('SUBMITTED'));
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue({ code: 'P2025' });

      await expect(
        service.updateApplicationStatus({
          userId: 'user-1',
          applicationId: 'app-1',
          status: 'ACCEPTED',
          reapplyCount: 1,
        }),
      ).rejects.toThrow(
        new ConflictException(OPPORTUNITY_ERROR.INVALID_STATUS_TRANSITION),
      );

      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('returns 409 when the candidate reapplied after the owner reviewed the attempt', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue({ ...statusApp('SUBMITTED'), reapplyCount: 2 });
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue({ code: 'P2025' });

      await expect(
        service.updateApplicationStatus({
          userId: 'user-1',
          applicationId: 'app-1',
          status: 'ACCEPTED',
          reapplyCount: 1,
        }),
      ).rejects.toThrow(
        new ConflictException(OPPORTUNITY_ERROR.INVALID_STATUS_TRANSITION),
      );

      expect(prisma.opportunityApplication.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'app-1', status: 'SUBMITTED', reapplyCount: 1 },
        }),
      );
      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('rethrows unexpected database errors without notifying', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(statusApp('SUBMITTED'));
      const databaseError = new Error('Connection lost');

      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue(databaseError);

      await expect(
        service.updateApplicationStatus({
          userId: 'user-1',
          applicationId: 'app-1',
          status: 'ACCEPTED',
          reapplyCount: 1,
        }),
      ).rejects.toBe(databaseError);

      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('does not map a notification failure to a status conflict', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(statusApp('SUBMITTED'));
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockResolvedValue(statusApp('ACCEPTED'));
      jest
        .spyOn(notificationsService, 'createNotification')
        .mockRejectedValue({ code: 'P2025' });

      await expect(
        service.updateApplicationStatus({
          userId: 'user-1',
          applicationId: 'app-1',
          status: 'ACCEPTED',
          reapplyCount: 1,
        }),
      ).rejects.toEqual({ code: 'P2025' });
    });
  });

  describe('apply', () => {
    it.each(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED'] as const)(
      'rejects resubmission of an application in %s status',
      async (status) => {
        jest
          .spyOn(prisma.opportunity, 'findUnique')
          .mockResolvedValue(publishedOpportunity);
        jest
          .spyOn(prisma.opportunityApplication, 'findFirst')
          .mockResolvedValue({
            ...withdrawnApplication,
            status,
          });

        await expect(
          service.apply('candidate', publishedOpportunity.id, {
            applicantName: 'Candidate',
            contactInfo: '@candidate',
          }),
        ).rejects.toThrow(ConflictException);

        expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it('preserves database errors other than a lost resubmission race', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(withdrawnApplication);
      const databaseError = new Error('Connection lost');

      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue(databaseError);

      await expect(
        service.apply('candidate', publishedOpportunity.id, {
          applicantName: 'Candidate',
          contactInfo: '@candidate',
        }),
      ).rejects.toBe(databaseError);

      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('allows only one concurrent resubmission and notifies the owner once', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      // Both requests see the withdrawn snapshot before either performs its write.
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(withdrawnApplication);
      let storedApplication = { ...withdrawnApplication };
      const applicationWrites: {
        update: (
          args: Prisma.OpportunityApplicationUpdateArgs,
        ) => Promise<OpportunityApplication>;
      } = prisma.opportunityApplication;

      jest
        .spyOn(applicationWrites, 'update')
        .mockImplementation(async ({ where }) => {
          if (where.status && where.status !== storedApplication.status) {
            throw { code: 'P2025' };
          }

          storedApplication = { ...storedApplication, status: 'SUBMITTED' };

          return storedApplication;
        });

      const request = { applicantName: 'Candidate', contactInfo: '@candidate' };
      const results = await Promise.allSettled([
        service.apply('candidate', publishedOpportunity.id, request),
        service.apply('candidate', publishedOpportunity.id, request),
      ]);

      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');

      expect(rejected).toMatchObject({ reason: expect.any(ConflictException) });
      expect(notificationsService.createNotification).toHaveBeenCalledTimes(1);
    });

    it('does not overwrite a completed application when its status changes before resubmission', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(withdrawnApplication);
      const storedApplication = {
        ...withdrawnApplication,
        status: 'ACCEPTED' as const,
      };
      const applicationWrites: {
        update: (
          args: Prisma.OpportunityApplicationUpdateArgs,
        ) => Promise<OpportunityApplication>;
      } = prisma.opportunityApplication;

      jest
        .spyOn(applicationWrites, 'update')
        .mockImplementation(async ({ where }) => {
          if (where.status && where.status !== storedApplication.status) {
            throw { code: 'P2025' };
          }

          return { ...storedApplication, status: 'SUBMITTED' };
        });

      await expect(
        service.apply('candidate', publishedOpportunity.id, {
          applicantName: 'Candidate',
          contactInfo: '@candidate',
        }),
      ).rejects.toThrow(ConflictException);

      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException if owner tries to apply to own opportunity', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: true,
        ownerId: 'user-1',
      } as any);

      await expect(
        service.apply('user-1', '1', {
          applicantName: 'Іван',
          contactInfo: 'ivan@karazin.ua',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException if opportunity is unpublished', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'DRAFT',
        ownerId: 'user-1',
      } as any);

      await expect(
        service.apply('user-1', '1', {
          applicantName: 'Іван',
          contactInfo: 'ivan@karazin.ua',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException if opportunity is not active', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'PAUSED',
        acceptsApplications: true,
        ownerId: 'owner-1',
      } as any);

      await expect(
        service.apply('user-1', '1', {
          applicantName: 'Іван',
          contactInfo: 'ivan@karazin.ua',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('allows applying if opportunity is on START phase and accepting applications', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'START',
        acceptsApplications: true,
        ownerId: 'owner-1',
        title: 'Тест',
      } as any);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(null);
      jest
        .spyOn(prisma.opportunityApplication, 'create')
        .mockResolvedValue({ id: 'app-1' } as any);

      const res = await service.apply('user-1', '1', {
        applicantName: 'Іван',
        contactInfo: '@ivan_tg',
      });

      expect(res).toEqual({ id: 'app-1' });
    });

    it('throws BadRequestException if opportunity is not accepting applications', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: false,
        ownerId: 'owner-1',
      } as any);

      await expect(
        service.apply('user-1', '1', {
          applicantName: 'Іван',
          contactInfo: 'ivan@karazin.ua',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException if already applied', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: true,
        ownerId: 'owner-1',
      } as any);
      jest.spyOn(prisma.opportunityApplication, 'findFirst').mockResolvedValue({
        id: 'app-1',
      } as any);

      await expect(
        service.apply('user-1', '1', {
          applicantName: 'Іван',
          contactInfo: 'ivan@karazin.ua',
        }),
      ).rejects.toThrow(
        new ConflictException(OPPORTUNITY_ERROR.ALREADY_APPLIED),
      );
    });

    it('updates existing WITHDRAWN application to SUBMITTED when user re-applies', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: true,
        title: 'Junior QA',
        ownerId: 'owner-1',
      } as any);
      jest.spyOn(prisma.opportunityApplication, 'findFirst').mockResolvedValue({
        id: 'app-withdrawn-1',
        status: 'WITHDRAWN',
        reapplyCount: 0,
        applicantId: 'user-1',
        opportunityId: '1',
      } as any);
      jest.spyOn(prisma.opportunityApplication, 'update').mockResolvedValue({
        id: 'app-withdrawn-1',
        status: 'SUBMITTED',
        opportunityId: '1',
        applicantId: 'user-1',
      } as any);

      const result = await service.apply('user-1', '1', {
        applicantName: 'Іван Оновлений',
        contactInfo: '+380501234567',
        motivation: 'Хочу спробувати ще раз',
      });

      expect(prisma.opportunityApplication.update).toHaveBeenCalledWith({
        where: {
          id: 'app-withdrawn-1',
          status: 'WITHDRAWN',
          reapplyCount: 0,
        },
        data: {
          applicantName: 'Іван Оновлений',
          contactInfo: '+380501234567',
          motivation: 'Хочу спробувати ще раз',
          briefDescription: null,
          answers: null,
          status: 'SUBMITTED',
          ownerComment: null,
          reapplyCount: { increment: 1 },
          withdrawnFromStatus: null,
          createdAt: expect.any(Date),
        },
      });
      expect(prisma.opportunityApplication.create).not.toHaveBeenCalled();
      expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
        where: {
          userId: 'owner-1',
          type: NOTIFICATION_TYPE.OPPORTUNITY_NEW_APPLICATION,
          link: { contains: '1' },
          message: { contains: '"applicationId":"app-withdrawn-1"' },
        },
      });
      expect(result.id).toBe('app-withdrawn-1');
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'owner-1',
          link: `/opportunities/1?${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}`,
        }),
        prisma,
      );
    });

    it('lets a rejected application be re-applied and counts the re-apply', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest.spyOn(prisma.opportunityApplication, 'findFirst').mockResolvedValue({
        ...withdrawnApplication,
        status: 'REJECTED',
        reapplyCount: 2,
      });
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockResolvedValue({ ...withdrawnApplication, status: 'SUBMITTED' });

      await service.apply('candidate', publishedOpportunity.id, {
        applicantName: 'Candidate',
        contactInfo: '@candidate',
      });

      expect(prisma.opportunityApplication.update).toHaveBeenCalledWith({
        where: {
          id: withdrawnApplication.id,
          status: 'REJECTED',
          reapplyCount: 2,
        },
        data: expect.objectContaining({
          status: 'SUBMITTED',
          reapplyCount: { increment: 1 },
          withdrawnFromStatus: null,
        }),
      });
    });

    it.each(['WITHDRAWN', 'REJECTED'] as const)(
      'rejects re-apply from %s once the limit of 3 is reached',
      async (status) => {
        jest
          .spyOn(prisma.opportunity, 'findUnique')
          .mockResolvedValue(publishedOpportunity);
        jest
          .spyOn(prisma.opportunityApplication, 'findFirst')
          .mockResolvedValue({
            ...withdrawnApplication,
            status,
            reapplyCount: 3,
          });

        await expect(
          service.apply('candidate', publishedOpportunity.id, {
            applicantName: 'Candidate',
            contactInfo: '@candidate',
          }),
        ).rejects.toThrow(
          new BadRequestException(OPPORTUNITY_ERROR.REAPPLY_LIMIT_REACHED),
        );

        expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it('reports the limit when a concurrent re-apply consumed the last slot', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue({ ...withdrawnApplication, reapplyCount: 2 });
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue({ code: 'P2025' });
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue({ ...withdrawnApplication, reapplyCount: 3 });

      await expect(
        service.apply('candidate', publishedOpportunity.id, {
          applicantName: 'Candidate',
          contactInfo: '@candidate',
        }),
      ).rejects.toThrow(
        new BadRequestException(OPPORTUNITY_ERROR.REAPPLY_LIMIT_REACHED),
      );
    });

    it('reports a status conflict when the re-apply lost a race below the limit', async () => {
      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue({ ...withdrawnApplication, reapplyCount: 1 });
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue({ code: 'P2025' });
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue({ ...withdrawnApplication, reapplyCount: 1 });

      await expect(
        service.apply('candidate', publishedOpportunity.id, {
          applicantName: 'Candidate',
          contactInfo: '@candidate',
        }),
      ).rejects.toThrow(
        new ConflictException(OPPORTUNITY_ERROR.INVALID_STATUS_TRANSITION),
      );
    });

    it('creates application and sends notification to owner', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: '1',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: true,
        title: 'Junior QA',
        ownerId: 'owner-1',
      } as any);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(null);
      jest.spyOn(prisma.opportunityApplication, 'create').mockResolvedValue({
        id: 'app-new',
        opportunityId: '1',
        applicantId: 'user-1',
      } as any);

      const result = await service.apply('user-1', '1', {
        applicantName: 'Іван',
        contactInfo: 'ivan@karazin.ua',
      });

      expect(prisma.opportunityApplication.create).toHaveBeenCalled();
      expect(result.id).toBe('app-new');
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'owner-1',
          link: `/opportunities/1?${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}`,
        }),
        prisma,
      );
    });

    it('writes the application and the owner notification in one transaction', async () => {
      const tx = {
        opportunityApplication: {
          findFirst: jest.fn().mockResolvedValue(withdrawnApplication),
          update: jest.fn().mockResolvedValue({
            ...withdrawnApplication,
            status: 'SUBMITTED',
          }),
        },
        notification: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };

      jest
        .spyOn(prisma.opportunity, 'findUnique')
        .mockResolvedValue(publishedOpportunity);
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementation(async (callback) =>
          callback(tx as unknown as Prisma.TransactionClient),
        );

      await service.apply('candidate', publishedOpportunity.id, {
        applicantName: 'Candidate',
        contactInfo: '@candidate',
      });

      expect(tx.opportunityApplication.update).toHaveBeenCalledTimes(1);
      expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
      expect(tx.notification.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.notification.deleteMany).not.toHaveBeenCalled();
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: publishedOpportunity.ownerId }),
        tx,
      );
    });

    it('throws ConflictException on Prisma unique constraint error P2002', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp-1',
        title: 'Title',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: true,
        ownerId: 'owner-1',
      } as any);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(null);
      const error = { code: 'P2002' };

      jest
        .spyOn(prisma.opportunityApplication, 'create')
        .mockRejectedValue(error);

      await expect(
        service.apply('user-1', 'opp-1', {
          applicantName: 'Student',
          contactInfo: 'student@example.com',
        } as any),
      ).rejects.toThrow(
        new ConflictException(OPPORTUNITY_ERROR.ALREADY_APPLIED),
      );
    });

    it('rethrows other database errors', async () => {
      jest.spyOn(prisma.opportunity, 'findUnique').mockResolvedValue({
        id: 'opp-1',
        title: 'Title',
        status: 'PUBLISHED',
        lifecycleState: 'ACTIVE',
        acceptsApplications: true,
        ownerId: 'owner-1',
      } as any);
      jest
        .spyOn(prisma.opportunityApplication, 'findFirst')
        .mockResolvedValue(null);
      const error = new Error('Database down');

      jest
        .spyOn(prisma.opportunityApplication, 'create')
        .mockRejectedValue(error);

      await expect(
        service.apply('user-1', 'opp-1', {
          applicantName: 'Student',
          contactInfo: 'student@example.com',
        } as any),
      ).rejects.toThrow(error);
    });
  });

  describe('withdrawApplication', () => {
    it('throws NotFoundException if application not found', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(null);

      await expect(
        service.withdrawApplication('user-1', 'app-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException if caller is not the applicant', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue({
          id: 'app-1',
          applicantId: 'other-user',
        } as any);

      await expect(
        service.withdrawApplication('user-1', 'app-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    const withdrawApp = (status: string, reapplyCount = 2) => ({
      ...withdrawnApplication,
      id: 'app-1',
      applicantId: 'user-1',
      applicantName: 'Applicant One',
      opportunityId: 'opp-1',
      opportunity: {
        ...publishedOpportunity,
        ownerId: 'owner-1',
        title: 'Junior QA',
      },
      status: status as ApplicationStatus,
      reapplyCount,
    });

    it.each(['REJECTED', 'WITHDRAWN'])(
      'throws BadRequestException if application is %s',
      async (status) => {
        jest
          .spyOn(prisma.opportunityApplication, 'findUnique')
          .mockResolvedValue(withdrawApp(status, 3));

        await expect(
          service.withdrawApplication('user-1', 'app-1'),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it.each(['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED'])(
      'throws BadRequestException when withdrawing %s application on the 4th submission (limit reached)',
      async (status) => {
        jest
          .spyOn(prisma.opportunityApplication, 'findUnique')
          .mockResolvedValue(withdrawApp(status, 3));

        await expect(
          service.withdrawApplication('user-1', 'app-1'),
        ).rejects.toThrow(
          new BadRequestException(OPPORTUNITY_ERROR.WITHDRAWAL_LIMIT_REACHED),
        );

        expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
        expect(prisma.notification.deleteMany).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
      },
    );

    it('withdraws a SUBMITTED application below the limit, saves the origin status and does not notify the owner', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(withdrawApp('SUBMITTED'));
      jest.spyOn(prisma.opportunityApplication, 'update').mockResolvedValue({
        ...withdrawnApplication,
        id: 'app-1',
      });
      const deleteSpy = jest.spyOn(prisma.notification, 'deleteMany');

      const result = await service.withdrawApplication('user-1', 'app-1');

      expect(prisma.opportunityApplication.update).toHaveBeenCalledWith({
        where: { id: 'app-1', status: 'SUBMITTED', reapplyCount: 2 },
        data: { status: 'WITHDRAWN', withdrawnFromStatus: 'SUBMITTED' },
      });
      expect(result.status).toBe('WITHDRAWN');
      expect(deleteSpy).toHaveBeenCalledWith({
        where: {
          userId: 'owner-1',
          type: NOTIFICATION_TYPE.OPPORTUNITY_NEW_APPLICATION,
          link: { contains: 'opp-1' },
          message: { contains: '"applicationId":"app-1"' },
        },
      });
      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it.each(['UNDER_REVIEW', 'ACCEPTED'])(
      'withdraws from %s and notifies the owner',
      async (status) => {
        jest
          .spyOn(prisma.opportunityApplication, 'findUnique')
          .mockResolvedValue(withdrawApp(status));
        jest.spyOn(prisma.opportunityApplication, 'update').mockResolvedValue({
          id: 'app-1',
          status: 'WITHDRAWN',
        } as any);

        await service.withdrawApplication('user-1', 'app-1');

        expect(prisma.opportunityApplication.update).toHaveBeenCalledWith({
          where: { id: 'app-1', status, reapplyCount: 2 },
          data: { status: 'WITHDRAWN', withdrawnFromStatus: status },
        });
        expect(notificationsService.createNotification).toHaveBeenCalledWith(
          {
            userId: 'owner-1',
            type: NOTIFICATION_TYPE.OPPORTUNITY_APPLICATION_WITHDRAWN,
            title: OPPORTUNITY_NOTIFICATION_KEY.APPLICATION_WITHDRAWN_TITLE,
            message: JSON.stringify({
              opportunityTitle: 'Junior QA',
              applicantName: 'Applicant One',
              applicationId: 'app-1',
            }),
            link: `/opportunities/opp-1?${OPPORTUNITY_VIEW_PARAM}=${OPPORTUNITY_VIEW.APPLICANTS}`,
          },
          prisma,
        );
      },
    );

    it('writes the withdrawal and the owner notification in one transaction', async () => {
      const tx = {
        opportunityApplication: {
          update: jest
            .fn()
            .mockResolvedValue({ id: 'app-1', status: 'WITHDRAWN' }),
        },
        notification: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };

      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(withdrawApp('ACCEPTED'));
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementation(async (callback) =>
          callback(tx as unknown as Prisma.TransactionClient),
        );

      await service.withdrawApplication('user-1', 'app-1');

      expect(tx.opportunityApplication.update).toHaveBeenCalledTimes(1);
      expect(prisma.opportunityApplication.update).not.toHaveBeenCalled();
      expect(tx.notification.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.notification.deleteMany).not.toHaveBeenCalled();
      expect(notificationsService.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'owner-1' }),
        tx,
      );
    });

    it('throws ConflictException and does not notify if the status changed concurrently', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(withdrawApp('UNDER_REVIEW'));
      jest.spyOn(prisma.opportunityApplication, 'update').mockRejectedValue({
        code: 'P2025',
      });

      await expect(
        service.withdrawApplication('user-1', 'app-1'),
      ).rejects.toThrow(
        new ConflictException(OPPORTUNITY_ERROR.INVALID_STATUS_TRANSITION),
      );

      expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('does not map a notification failure to a status conflict', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(withdrawApp('UNDER_REVIEW'));
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockResolvedValue(withdrawnApplication);
      jest
        .spyOn(notificationsService, 'createNotification')
        .mockRejectedValue({ code: 'P2025' });

      await expect(
        service.withdrawApplication('user-1', 'app-1'),
      ).rejects.toEqual({ code: 'P2025' });
    });

    it('rethrows unexpected database errors during withdrawApplication', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findUnique')
        .mockResolvedValue(withdrawApp('SUBMITTED'));
      jest
        .spyOn(prisma.opportunityApplication, 'update')
        .mockRejectedValue(new Error('Withdraw DB error'));

      await expect(
        service.withdrawApplication('user-1', 'app-1'),
      ).rejects.toThrow('Withdraw DB error');
    });
  });

  describe('getMyApplications and getMyOpportunities', () => {
    it('returns applications for user', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findMany')
        .mockResolvedValue([
          { id: 'app-1', opportunity: publishedOpportunity },
        ] as any);

      const res = await service.getMyApplications('user-1');

      expect(res).toHaveLength(1);
    });

    it('redacts unpublished opportunity details for applicants unless owner or moderator', async () => {
      const unpublishedOpportunity = {
        ...publishedOpportunity,
        id: 'opp-unpublished',
        ownerId: 'other-owner',
        status: OpportunityStatus.READY_FOR_REVIEW,
        publishedTitle: 'Published Snapshot',
        publishedPaymentType: 'PAID' as const,
      };
      const ownUnpublishedOpportunity = {
        ...publishedOpportunity,
        id: 'opp-own',
        ownerId: 'applicant-1',
        status: OpportunityStatus.READY_FOR_REVIEW,
      };

      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [],
      } as any);
      jest.spyOn(prisma.opportunityApplication, 'findMany').mockResolvedValue([
        { id: 'app-pub', opportunity: publishedOpportunity },
        { id: 'app-unpub', opportunity: unpublishedOpportunity },
        { id: 'app-own', opportunity: ownUnpublishedOpportunity },
      ] as any);

      const studentResults = await service.getMyApplications('applicant-1');

      expect(studentResults[0].opportunity).toEqual(publishedOpportunity);
      expect(studentResults[1].opportunity).toEqual({
        id: 'opp-unpublished',
        title: 'Published Snapshot',
        paymentType: 'PAID',
        availability: 'temporary',
      });
      expect(studentResults[2].opportunity).toEqual(ownUnpublishedOpportunity);

      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        roles: [Role.OPPORTUNITIES_MODERATOR],
      } as any);

      const moderatorResults = await service.getMyApplications('applicant-1', [
        Role.OPPORTUNITIES_MODERATOR,
      ]);

      expect(moderatorResults[1].opportunity).toEqual(unpublishedOpportunity);
    });

    it('preserves applications missing an opportunity relation and handles nullish results', async () => {
      jest
        .spyOn(prisma.opportunityApplication, 'findMany')
        .mockResolvedValueOnce([{ id: 'app-orphan', opportunity: null }] as any)
        .mockResolvedValueOnce(null as any);

      const withOrphan = await service.getMyApplications('user-1');

      expect(withOrphan).toEqual([
        { id: 'app-orphan', opportunity: undefined },
      ]);

      const withNullish = await service.getMyApplications('user-1');

      expect(withNullish).toEqual([]);
    });

    it('returns opportunities owned by user ordered by last update descending', async () => {
      jest
        .spyOn(prisma.opportunity, 'findMany')
        .mockResolvedValue([{ id: 'opp-1' }] as any);

      const res = await service.getMyOpportunities('user-1');

      expect(prisma.opportunity.findMany).toHaveBeenCalledWith({
        where: { ownerId: 'user-1' },
        include: {
          owner: { select: { id: true, name: true, email: true } },
        },
        orderBy: { updatedAt: 'desc' },
      });
      expect(res).toHaveLength(1);
    });
  });

  describe('IsContactInfoConstraint', () => {
    const constraint = new IsContactInfoConstraint();

    it('validates contact strings and rejects invalid values', () => {
      expect(constraint.validate('@valid_user')).toBe(true);
      expect(constraint.validate('+380501234567')).toBe(true);
      expect(constraint.validate('invalid-contact')).toBe(false);
      expect(constraint.validate(12345)).toBe(false);
      expect(constraint.validate(null)).toBe(false);
    });

    it('returns default error message for property', () => {
      const message = constraint.defaultMessage({
        property: 'contactInfo',
      } as ValidationArguments);

      expect(message).toContain('contactInfo must be a valid Telegram');
    });
  });
});
