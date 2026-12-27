import { EventEmitter } from 'node:events';
import { HttpException, HttpStatus } from '@nestjs/common';
import type {
  GenerateTimetableParams,
  GenerateTimetableResult,
} from '@universe/core/types/timetable';

class MockWorker extends EventEmitter {
  // Like node:worker_threads, terminate() emits 'exit' before resolving.
  terminate = jest.fn<Promise<number>, []>(async () => {
    this.emit('exit', 1);

    return 1;
  });
}

const createdWorkers: MockWorker[] = [];
const workerConstructorMock = jest.fn(() => {
  const worker = new MockWorker();

  createdWorkers.push(worker);

  return worker;
});

jest.mock('node:worker_threads', () => ({
  Worker: workerConstructorMock,
}));

import { TimetableSolverService } from './timetable-solver';

describe('TimetableSolverService', () => {
  let service: TimetableSolverService;

  const sampleParams: GenerateTimetableParams = {
    demands: [],
    calendar: {
      startDate: '2026-09-07',
      teachingWeeks: 16,
      excludedDates: [],
      makeupSaturdays: [],
    },
    options: { timeoutMs: 1000 },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    createdWorkers.length = 0;
    service = new TimetableSolverService();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await service.onModuleDestroy();
  });

  it('resolves when the worker posts a result and terminates cleanly', async () => {
    const expected: GenerateTimetableResult = {
      ok: true,
      candidates: [],
      diagnostics: { statesExplored: 1, timeMs: 2 },
    };

    const runPromise = service.run(sampleParams, false);
    const worker = createdWorkers[0];

    worker.emit('message', expected);

    await expect(runPromise).resolves.toEqual(expected);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(() =>
      worker.emit('error', new Error('late teardown')),
    ).not.toThrow();
  });

  it('rejects when the worker emits an error event', async () => {
    const runPromise = service.run(sampleParams, false);
    const worker = createdWorkers[0];

    worker.emit('error', new Error('Worker crashed'));

    await expect(runPromise).rejects.toThrow('Worker crashed');
  });

  it('rejects when the worker exits before posting a result', async () => {
    const runPromise = service.run(sampleParams, false);
    const worker = createdWorkers[0];

    worker.emit('exit', 1);

    await expect(runPromise).rejects.toThrow(
      'Timetable worker exited before returning a result (code 1)',
    );
  });

  it('times out, terminates the worker, and absorbs late error events', async () => {
    jest.useFakeTimers();

    const runPromise = service.run(sampleParams, true);
    const worker = createdWorkers[0];

    worker.terminate.mockRejectedValueOnce(new Error('terminate failed'));
    jest.advanceTimersByTime(6000);

    await expect(runPromise).rejects.toThrow('Timetable worker timed out');
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(() => worker.emit('error', new Error('late error'))).not.toThrow();

    // The mock never emits 'exit' here, so only the terminate() fallback can free the slots.
    const second = service.run(sampleParams, true);
    const third = service.run(sampleParams, true);

    expect(createdWorkers).toHaveLength(3);
    createdWorkers[1].emit('exit', 1);
    createdWorkers[2].emit('exit', 1);
    await expect(second).rejects.toThrow();
    await expect(third).rejects.toThrow();
  });

  it('keeps a retiring worker counted toward the concurrency cap until it exits', async () => {
    const result: GenerateTimetableResult = {
      ok: true,
      candidates: [],
      diagnostics: { statesExplored: 1, timeMs: 1 },
    };
    let resolveTerminate!: (code: number) => void;

    const first = service.run(sampleParams, false);
    const second = service.run(sampleParams, false);
    const retiringWorker = createdWorkers[0];

    retiringWorker.terminate.mockImplementationOnce(
      () =>
        new Promise<number>((resolve) => {
          resolveTerminate = resolve;
        }),
    );

    retiringWorker.emit('message', result);
    await expect(first).resolves.toEqual(result);

    // Still counted while termination is pending.
    await expect(service.run(sampleParams, false)).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    retiringWorker.emit('exit', 0);
    resolveTerminate(0);
    await Promise.resolve();

    const third = service.run(sampleParams, false);

    createdWorkers[1].emit('message', result);
    createdWorkers[2].emit('message', result);
    await expect(second).resolves.toEqual(result);
    await expect(third).resolves.toEqual(result);
  });

  it('enforces the max 2 concurrent workers limit', async () => {
    const first = service.run(sampleParams, false);
    const second = service.run(sampleParams, false);

    await expect(service.run(sampleParams, false)).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    await expect(service.run(sampleParams, false)).rejects.toBeInstanceOf(
      HttpException,
    );

    const okResult: GenerateTimetableResult = {
      ok: true,
      candidates: [],
      diagnostics: { statesExplored: 0, timeMs: 0 },
    };

    createdWorkers[0].emit('message', okResult);
    createdWorkers[1].emit('message', okResult);
    await Promise.all([first, second]);
  });

  it('terminates all active workers on module destroy', async () => {
    const first = service.run(sampleParams, false);
    const second = service.run(sampleParams, false);

    void first.catch(() => undefined);
    void second.catch(() => undefined);

    expect(createdWorkers).toHaveLength(2);

    await service.onModuleDestroy();

    expect(createdWorkers[0].terminate).toHaveBeenCalledTimes(1);
    expect(createdWorkers[1].terminate).toHaveBeenCalledTimes(1);
    expect(() =>
      createdWorkers[0].emit('error', new Error('after destroy')),
    ).not.toThrow();

    // Capacity is freed after destroy.
    const third = service.run(sampleParams, false);

    createdWorkers[2].emit('message', {
      ok: true,
      candidates: [],
      diagnostics: { statesExplored: 0, timeMs: 0 },
    });
    await expect(third).resolves.toMatchObject({ ok: true });
  });

  it('keeps retiring workers counted toward the cap while the module is being destroyed', async () => {
    const runs = [
      service.run(sampleParams, false),
      service.run(sampleParams, false),
    ];
    const exits: Array<() => void> = [];

    for (const worker of createdWorkers) {
      worker.terminate.mockImplementationOnce(
        () =>
          new Promise<number>((resolve) => {
            exits.push(() => {
              worker.emit('exit', 1);
              resolve(1);
            });
          }),
      );
    }

    const destroyed = service.onModuleDestroy();

    await expect(service.run(sampleParams, false)).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    exits.forEach((exit) => exit());
    await destroyed;
    await Promise.allSettled(runs);
  });

  it('rejects in-flight runs and clears their timers on module destroy', async () => {
    jest.useFakeTimers();

    const runPromise = service.run(sampleParams, false);

    expect(jest.getTimerCount()).toBe(1);

    await service.onModuleDestroy();

    await expect(runPromise).rejects.toThrow(
      'Timetable worker exited before returning a result (code 1)',
    );
    expect(jest.getTimerCount()).toBe(0);
    expect(() =>
      createdWorkers[0].emit('error', new Error('after destroy')),
    ).not.toThrow();
  });
});
