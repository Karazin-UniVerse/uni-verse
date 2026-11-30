import { ConflictException } from '@nestjs/common';
import { Prisma } from '@universe/database';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';

const TIMETABLE_LOCK_NAMESPACE = 202611;

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`)
 * so concurrent timetable mutations serialize cleanly even on empty tables.
 */
export async function lockTimetableWrites(
  tx: Prisma.TransactionClient,
  scopeKey = 'global',
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TIMETABLE_LOCK_NAMESPACE}, hashtext(${scopeKey}))`;
}

export async function runSerializableTransaction<T>(
  prisma: PrismaService,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { conflictMessage: string; timeout?: number },
): Promise<T> {
  try {
    return await prisma.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
  } catch (error) {
    if (getPrismaErrorCode(error) === PRISMA_ERROR_CODE.TRANSACTION_CONFLICT) {
      throw new ConflictException(options.conflictMessage);
    }

    throw error;
  }
}
