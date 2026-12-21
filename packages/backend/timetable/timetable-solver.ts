import { Worker } from 'node:worker_threads';
import {
  HttpException,
  HttpStatus,
  Injectable,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DEFAULT_TIMEOUT_MS } from '@universe/core/constants/timetable';
import type {
  GenerateTimetableParams,
  GenerateTimetableResult,
} from '@universe/core/types/timetable';

const WORKER_TIMEOUT_BUFFER_MS = 5000;
const MAX_CONCURRENT_SOLVER_WORKERS = 2;

@Injectable()
export class TimetableSolverService implements OnModuleDestroy {
  private readonly activeWorkers = new Set<Worker>();

  async run(
    params: GenerateTimetableParams,
    compactSaturdays: boolean,
  ): Promise<GenerateTimetableResult> {
    if (this.activeWorkers.size >= MAX_CONCURRENT_SOLVER_WORKERS) {
      throw new HttpException(
        'Timetable generator is busy, please try again shortly',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return new Promise((resolve, reject) => {
      const worker = new Worker(require.resolve('./timetable-solver.worker'), {
        workerData: { params, compactSaturdays },
      });

      this.activeWorkers.add(worker);
      // Separate from cleanup() so a retiring worker keeps counting until it actually exits.
      worker.once('exit', () => {
        this.activeWorkers.delete(worker);
      });

      const timeoutMs =
        (params.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS) +
        WORKER_TIMEOUT_BUFFER_MS;
      let settled = false;

      const cleanup = (): void => {
        clearTimeout(timer);
        worker.removeListener('message', handleMessage);
        worker.removeListener('error', handleError);
        worker.removeListener('exit', handleExit);
      };

      const terminateSafely = (): void => {
        // Absorb late teardown errors emitted after listeners are detached.
        worker.on('error', () => undefined);
        void worker
          .terminate()
          .catch(() => undefined)
          .finally(() => {
            this.activeWorkers.delete(worker);
          });
      };

      const handleMessage = (result: GenerateTimetableResult): void => {
        if (settled) {
          return;
        }

        settled = true;
        cleanup();
        terminateSafely();
        resolve(result);
      };

      const handleError = (error: Error): void => {
        if (settled) {
          return;
        }

        settled = true;
        cleanup();
        terminateSafely();
        reject(error);
      };

      const handleExit = (code: number): void => {
        if (settled) {
          return;
        }

        settled = true;
        cleanup();
        reject(
          new Error(
            `Timetable worker exited before returning a result (code ${code})`,
          ),
        );
      };

      const timer = setTimeout(() => {
        if (settled) {
          return;
        }

        settled = true;
        cleanup();
        terminateSafely();
        reject(new Error('Timetable worker timed out'));
      }, timeoutMs);

      timer.unref();
      worker.once('message', handleMessage);
      worker.once('error', handleError);
      worker.once('exit', handleExit);
    });
  }

  async onModuleDestroy(): Promise<void> {
    const workers = [...this.activeWorkers];

    this.activeWorkers.clear();

    // Keep run() listeners: its 'exit' handler rejects the promise and clears the timer.
    await Promise.all(
      workers.map(async (worker) => {
        worker.on('error', () => undefined);
        await worker.terminate().catch(() => undefined);
      }),
    );
  }
}
