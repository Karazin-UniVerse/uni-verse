import { ConflictException } from '@nestjs/common';
import { Prisma } from '@universe/database';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import {
  lockTimetableWrites,
  runSerializableTransaction,
} from './timetable-write-lock';

describe('timetable-write-lock', () => {
  describe('lockTimetableWrites', () => {
    it('executes pg_advisory_xact_lock with default global scope key', async () => {
      const executeRaw = jest.fn().mockResolvedValue(1);
      const tx = {
        $executeRaw: executeRaw,
      } as unknown as Prisma.TransactionClient;

      await lockTimetableWrites(tx);

      expect(executeRaw).toHaveBeenCalledTimes(1);
      expect(executeRaw.mock.calls[0]?.[1]).toBe(202611);
      expect(executeRaw.mock.calls[0]?.[2]).toBe('global');
    });

    it('executes pg_advisory_xact_lock with a custom scope key', async () => {
      const executeRaw = jest.fn().mockResolvedValue(1);
      const tx = {
        $executeRaw: executeRaw,
      } as unknown as Prisma.TransactionClient;

      await lockTimetableWrites(tx, 'semester-2026');

      expect(executeRaw).toHaveBeenCalledTimes(1);
      expect(executeRaw.mock.calls[0]?.[1]).toBe(202611);
      expect(executeRaw.mock.calls[0]?.[2]).toBe('semester-2026');
    });
  });

  describe('runSerializableTransaction', () => {
    it('runs callback in a serializable transaction without timeout when omitted', async () => {
      const mockTx = {} as Prisma.TransactionClient;
      const transaction = jest
        .fn()
        .mockImplementation(
          async (callback: (tx: Prisma.TransactionClient) => Promise<string>) =>
            callback(mockTx),
        );
      const prisma = { $transaction: transaction } as unknown as PrismaService;

      const result = await runSerializableTransaction(
        prisma,
        async () => 'ok',
        { conflictMessage: 'Concurrent modification' },
      );

      expect(result).toBe('ok');
      expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    });

    it('passes timeout option when specified', async () => {
      const transaction = jest.fn().mockResolvedValue(42);
      const prisma = { $transaction: transaction } as unknown as PrismaService;

      const result = await runSerializableTransaction(prisma, async () => 42, {
        conflictMessage: 'Concurrent modification',
        timeout: 15000,
      });

      expect(result).toBe(42);
      expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15000,
      });
    });

    it('retries P2034 serialization conflicts and returns the result once an attempt succeeds', async () => {
      const prismaConflict = Object.assign(new Error('Write conflict'), {
        code: PRISMA_ERROR_CODE.TRANSACTION_CONFLICT,
      });
      const transaction = jest
        .fn()
        .mockRejectedValueOnce(prismaConflict)
        .mockResolvedValueOnce('recovered');
      const prisma = { $transaction: transaction } as unknown as PrismaService;

      const result = await runSerializableTransaction(
        prisma,
        async () => 'recovered',
        { conflictMessage: 'Timetable was modified concurrently' },
      );

      expect(result).toBe('recovered');
      expect(transaction).toHaveBeenCalledTimes(2);
    });

    it('maps Prisma P2034 transaction conflict to ConflictException after exhausting retries', async () => {
      const prismaConflict = Object.assign(new Error('Write conflict'), {
        code: PRISMA_ERROR_CODE.TRANSACTION_CONFLICT,
      });
      const transaction = jest.fn().mockRejectedValue(prismaConflict);
      const prisma = {
        $transaction: transaction,
      } as unknown as PrismaService;

      await expect(
        runSerializableTransaction(prisma, async () => 'never', {
          conflictMessage: 'Timetable was modified concurrently',
        }),
      ).rejects.toThrow(
        new ConflictException('Timetable was modified concurrently'),
      );
      expect(transaction).toHaveBeenCalledTimes(3);
    });

    it('maps Prisma P2028 transaction timeout to ConflictException without retrying', async () => {
      const prismaTimeout = Object.assign(new Error('Transaction timeout'), {
        code: PRISMA_ERROR_CODE.TRANSACTION_TIMEOUT,
      });
      const transaction = jest.fn().mockRejectedValue(prismaTimeout);
      const prisma = {
        $transaction: transaction,
      } as unknown as PrismaService;

      await expect(
        runSerializableTransaction(prisma, async () => 'never', {
          conflictMessage: 'Timetable lock timed out',
        }),
      ).rejects.toThrow(new ConflictException('Timetable lock timed out'));
      expect(transaction).toHaveBeenCalledTimes(1);
    });

    it('rethrows non-P2034 errors untouched', async () => {
      const unexpectedError = new Error('Database connection lost');
      const prisma = {
        $transaction: jest.fn().mockRejectedValue(unexpectedError),
      } as unknown as PrismaService;

      await expect(
        runSerializableTransaction(prisma, async () => 'never', {
          conflictMessage: 'Concurrent modification',
        }),
      ).rejects.toBe(unexpectedError);
    });
  });
});
