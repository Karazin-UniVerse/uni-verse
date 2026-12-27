import { isDeepStrictEqual } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RescheduleRequestStatus, Role } from '@universe/database';
import {
  DEFAULT_RESCHEDULE_PAGE_SIZE,
  RESCHEDULE_REQUEST_ERROR,
} from '@universe/core/constants/timetable';
import type {
  ListRescheduleRequestsQuery,
  RescheduleProposalInput,
  RescheduleRequestPage,
  RescheduleRequestResponse,
} from '@universe/core/types/timetable';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';
import { TimetableReschedulingService } from './timetable-rescheduling.service';
import { toIsoDateString } from './timetable.helpers';
import {
  lockTimetableWrites,
  runSerializableTransaction,
} from './timetable-write-lock';

const REQUEST_INCLUDE = {
  requester: { select: { name: true } },
  event: {
    select: {
      disciplineTitleSnapshot: true,
      teachingAssignment: { select: { disciplineTitle: true } },
    },
  },
  occurrences: {
    select: {
      eventId: true,
      oldDate: true,
      oldPair: true,
      newDate: true,
      newPair: true,
    },
    orderBy: [{ oldDate: 'asc' }, { eventId: 'asc' }],
  },
} satisfies Prisma.TimetableRescheduleRequestInclude;

// Only a decision needs `sourceContext`, the full event snapshot of every occurrence.
const DECISION_INCLUDE = {
  ...REQUEST_INCLUDE,
  occurrences: { orderBy: REQUEST_INCLUDE.occurrences.orderBy },
} satisfies Prisma.TimetableRescheduleRequestInclude;

type RequestRecord = Prisma.TimetableRescheduleRequestGetPayload<{
  include: typeof REQUEST_INCLUDE;
}>;

type DecisionRecord = Prisma.TimetableRescheduleRequestGetPayload<{
  include: typeof DECISION_INCLUDE;
}>;

function toResponse(record: RequestRecord): RescheduleRequestResponse {
  return {
    id: record.id,
    eventId: record.eventId,
    newDate: toIsoDateString(record.newDate),
    newPair: record.newPair,
    scope: record.scope,
    reason: record.reason,
    status: record.status,
    requesterName: record.requester.name ?? '',
    disciplineTitle:
      record.event.disciplineTitleSnapshot ??
      record.event.teachingAssignment.disciplineTitle,
    createdAt: record.createdAt.toISOString(),
    decidedAt: record.decidedAt?.toISOString() ?? null,
    decisionExplanation: record.decisionExplanation,
    changes: record.occurrences.map((entry) => ({
      eventId: entry.eventId,
      oldDate: toIsoDateString(entry.oldDate),
      oldPair: entry.oldPair,
      newDate: toIsoDateString(entry.newDate),
      newPair: entry.newPair,
    })),
  };
}

function normalizeJsonValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(normalizeJsonValue);
  }

  if (value !== null && typeof value === 'object') {
    const normalized: Record<string, unknown> = {};

    for (const [key, entryValue] of Object.entries(value)) {
      if (entryValue !== undefined) {
        normalized[key] = normalizeJsonValue(entryValue);
      }
    }

    return normalized;
  }

  return value;
}

async function sourceContext(
  tx: Prisma.TransactionClient,
  eventIds: string[],
): Promise<Map<string, Prisma.InputJsonValue>> {
  const events = await tx.timetableEvent.findMany({
    where: { id: { in: eventIds } },
    select: {
      id: true,
      date: true,
      pair: true,
      pairSpan: true,
      isCancelled: true,
      timetableVersionId: true,
      teachingAssignmentId: true,
      teacherIdSnapshot: true,
      teachingTypeSnapshot: true,
      timetableVersion: {
        select: {
          status: true,
          semesterCalendarId: true,
          automaticMakeupDates: true,
          semesterCalendar: {
            select: {
              id: true,
              startDate: true,
              teachingWeeks: true,
              excludedDates: true,
              makeupSaturdays: true,
            },
          },
        },
      },
      teachingAssignment: {
        select: {
          teacherId: true,
          teachingType: true,
          groupId: true,
          subgroupId: true,
          streamId: true,
          isSaturdayOnly: true,
          hasLateSlotAuthorization: true,
          subgroup: { select: { academicGroupId: true } },
          stream: {
            select: {
              groups: { select: { id: true }, orderBy: { id: 'asc' } },
            },
          },
        },
      },
    },
  });

  return new Map(
    events.map((event) => [
      event.id,
      normalizeJsonValue(event) as Prisma.InputJsonValue,
    ]),
  );
}

@Injectable()
export class TimetableRescheduleRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rescheduling: TimetableReschedulingService,
  ) {}

  async create(
    userId: string,
    input: RescheduleProposalInput,
  ): Promise<RescheduleRequestResponse> {
    try {
      return await runSerializableTransaction(
        this.prisma,
        async (tx) => {
          const proposal = await this.rescheduling.buildProposal({
            tx,
            input,
            actorId: userId,
            actorRole: Role.INSTRUCTOR,
          });
          // A second pending request could never be approved once the first one moves a shared event.
          const pendingCount = await tx.timetableRescheduleRequest.count({
            where: {
              status: RescheduleRequestStatus.PENDING,
              occurrences: {
                some: {
                  eventId: {
                    in: proposal.changes.map((change) => change.eventId),
                  },
                },
              },
            },
          });

          if (pendingCount > 0) {
            throw new ConflictException(
              RESCHEDULE_REQUEST_ERROR.ALREADY_PENDING,
            );
          }

          const context = await sourceContext(
            tx,
            proposal.changes.map((change) => change.eventId),
          );
          const occurrencesCreate = proposal.changes.map((change) => {
            const eventContext = context.get(change.eventId);

            if (!eventContext) {
              throw new NotFoundException('Timetable event not found');
            }

            return {
              ...change,
              oldDate: new Date(change.oldDate),
              newDate: new Date(change.newDate),
              sourceContext: eventContext,
            };
          });
          const record = await tx.timetableRescheduleRequest.create({
            data: {
              ...input,
              newDate: new Date(input.newDate),
              requesterId: userId,
              occurrences: { create: occurrencesCreate },
            },
            include: REQUEST_INCLUDE,
          });

          return toResponse(record);
        },
        {
          conflictMessage:
            'Timetable changed concurrently; retry submitting request',
        },
      );
    } catch (error) {
      if (getPrismaErrorCode(error) === PRISMA_ERROR_CODE.FOREIGN_KEY) {
        throw new BadRequestException(
          'Referenced timetable event does not exist',
        );
      }

      throw error;
    }
  }

  async listMine(
    userId: string,
    query: ListRescheduleRequestsQuery,
  ): Promise<RescheduleRequestPage> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { roles: true },
    });

    if (!user?.roles.includes(Role.INSTRUCTOR)) {
      throw new ForbiddenException('Instructor role required');
    }

    return this.list(
      {
        requesterId: userId,
        ...(query.status ? { status: query.status } : {}),
      },
      query,
    );
  }

  async listForReview(
    query: ListRescheduleRequestsQuery,
  ): Promise<RescheduleRequestPage> {
    return this.list(query.status ? { status: query.status } : {}, query);
  }

  private async list(
    where: Prisma.TimetableRescheduleRequestWhereInput,
    query: ListRescheduleRequestsQuery,
  ): Promise<RescheduleRequestPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_RESCHEDULE_PAGE_SIZE;
    const [records, total] = await this.prisma.$transaction(
      [
        this.prisma.timetableRescheduleRequest.findMany({
          where,
          include: REQUEST_INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.timetableRescheduleRequest.count({ where }),
      ],
      // One snapshot for the page and the count, so `total` always covers `items`.
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return { items: records.map(toResponse), total, page, pageSize };
  }

  async approve(
    requestId: string,
    reviewerId: string,
  ): Promise<RescheduleRequestResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await this.assertAdminActor(tx, reviewerId);
        await lockTimetableWrites(tx);

        const request = await this.loadPendingRequest(tx, requestId);
        const original = toResponse(request);
        const context = await sourceContext(
          tx,
          original.changes.map((change) => change.eventId),
        );

        if (
          request.occurrences.some(
            (entry) =>
              !isDeepStrictEqual(
                context.get(entry.eventId),
                entry.sourceContext,
              ),
          )
        ) {
          throw new ConflictException(
            'Source events changed; submit a new request',
          );
        }

        const proposal = await this.rebuildProposalForApproval({
          tx,
          original,
          requesterId: request.requesterId,
        });

        if (!isDeepStrictEqual(proposal.changes, original.changes)) {
          throw new ConflictException('Series changed; submit a new request');
        }

        await this.rescheduling.apply({
          tx,
          proposal,
          actorId: reviewerId,
          reason: request.reason,
          requestId,
        });

        const updated = await tx.timetableRescheduleRequest.update({
          where: { id: requestId },
          data: {
            status: RescheduleRequestStatus.APPROVED,
            reviewerId,
            decidedAt: new Date(),
            decisionExplanation: null,
          },
          include: REQUEST_INCLUDE,
        });

        return toResponse(updated);
      },
      { conflictMessage: 'Timetable changed concurrently; retry the decision' },
    );
  }

  async reject(
    requestId: string,
    reviewerId: string,
    explanation: string,
  ): Promise<RescheduleRequestResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await this.assertAdminActor(tx, reviewerId);
        await this.loadPendingRequest(tx, requestId);

        const updated = await tx.timetableRescheduleRequest.update({
          where: { id: requestId },
          data: {
            status: RescheduleRequestStatus.REJECTED,
            reviewerId,
            decidedAt: new Date(),
            decisionExplanation: explanation,
          },
          include: REQUEST_INCLUDE,
        });

        return toResponse(updated);
      },
      { conflictMessage: 'Timetable changed concurrently; retry the decision' },
    );
  }

  private async assertAdminActor(
    tx: Prisma.TransactionClient,
    reviewerId: string,
  ): Promise<void> {
    const actor = await tx.user.findUnique({
      where: { id: reviewerId },
      select: { roles: true },
    });

    if (!actor?.roles.includes(Role.ADMIN)) {
      throw new ForbiddenException('Administrator role required');
    }
  }

  // No row lock: a concurrent decision fails the later update with P2034, and the retry sees it.
  private async loadPendingRequest(
    tx: Prisma.TransactionClient,
    requestId: string,
  ): Promise<DecisionRecord> {
    const request = await tx.timetableRescheduleRequest.findUnique({
      where: { id: requestId },
      include: DECISION_INCLUDE,
    });

    if (!request) {
      throw new NotFoundException('Rescheduling request not found');
    }

    if (request.status !== RescheduleRequestStatus.PENDING) {
      throw new ConflictException('Request already decided');
    }

    return request;
  }

  private async rebuildProposalForApproval({
    tx,
    original,
    requesterId,
  }: {
    tx: Prisma.TransactionClient;
    original: RescheduleRequestResponse;
    requesterId: string;
  }): Promise<
    Awaited<ReturnType<TimetableReschedulingService['buildProposal']>>
  > {
    try {
      return await this.rescheduling.buildProposal({
        tx,
        input: original,
        actorId: requesterId,
        actorRole: Role.INSTRUCTOR,
      });
    } catch (proposalError) {
      if (
        proposalError instanceof BadRequestException ||
        proposalError instanceof ForbiddenException
      ) {
        throw new ConflictException(
          'Rescheduling request can no longer be applied',
        );
      }

      throw proposalError;
    }
  }
}
