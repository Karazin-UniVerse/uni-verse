import { ConflictException } from '@nestjs/common';
import { Prisma } from '@universe/database';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';

// Arbitrary PostgreSQL advisory-lock namespace dedicated to timetable writes.
const TIMETABLE_LOCK_NAMESPACE = 202611;
const MAX_SERIALIZABLE_ATTEMPTS = 3;

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`).
 * Because PostgreSQL captures a Serializable snapshot on the first statement (this lock call),
 * pair with `runSerializableTransaction` so waiting writers retry cleanly on P2034.
 */
export async function lockTimetableWrites(
  tx: Prisma.TransactionClient,
  scopeKey = 'global',
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TIMETABLE_LOCK_NAMESPACE}, hashtext(${scopeKey}))`;
}

/**
 * Runs a Prisma Serializable transaction with up to `MAX_SERIALIZABLE_ATTEMPTS` attempts on
 * P2034 serialization conflicts. Callbacks must not perform external side effects across retries.
 * Maps exhausted P2034 conflicts and P2028 interactive-transaction timeouts to `ConflictException`.
 */
export async function runSerializableTransaction<T>(
  prisma: PrismaService,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { conflictMessage: string; timeout?: number },
): Promise<T> {
  const runAttempt = async (attempt: number): Promise<T> => {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
      });
    } catch (error) {
      const code = getPrismaErrorCode(error);

      if (code === PRISMA_ERROR_CODE.TRANSACTION_TIMEOUT) {
        throw new ConflictException(options.conflictMessage);
      }

      if (code !== PRISMA_ERROR_CODE.TRANSACTION_CONFLICT) {
        throw error;
      }

      if (attempt === MAX_SERIALIZABLE_ATTEMPTS) {
        throw new ConflictException(options.conflictMessage);
      }

      return runAttempt(attempt + 1);
    }
  };

  return runAttempt(1);
}
