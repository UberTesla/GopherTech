import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaskQueue, TaskQueueError } from './taskQueue';
import { mapWithConcurrency, runBatch } from './taskQueue.helpers';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('TaskQueue', () => {
  it('respects concurrency cap and clamps concurrency to >= 1', async () => {
    const queue = new TaskQueue({ concurrency: 2 });
    const gates = Array.from({ length: 5 }, () => createDeferred<number>());
    let running = 0;
    let maxRunning = 0;

    const promises = gates.map((gate, i) =>
      queue.enqueue(async () => {
        running += 1;
        maxRunning = Math.max(maxRunning, running);
        const val = await gate.promise;
        running -= 1;
        return val + i;
      }),
    );

    expect(queue.stats).toEqual({ running: 2, pending: 3, completed: 0, failed: 0 });
    expect(maxRunning).toBe(2);

    gates[0].resolve(10);
    gates[1].resolve(20);
    await Promise.resolve();
    await Promise.resolve();

    expect(maxRunning).toBe(2);
    expect(queue.stats.running).toBe(2);

    gates[2].resolve(30);
    gates[3].resolve(40);
    gates[4].resolve(50);

    const results = await Promise.all(promises);
    expect(results).toEqual([10, 21, 32, 43, 54]);
    expect(maxRunning).toBe(2);

    const clamped = new TaskQueue({ concurrency: 0 });
    const d1 = createDeferred<string>();
    const d2 = createDeferred<string>();
    let clampedRunning = 0;
    let clampedMax = 0;

    const cp1 = clamped.enqueue(async () => {
      clampedRunning += 1;
      clampedMax = Math.max(clampedMax, clampedRunning);
      const val = await d1.promise;
      clampedRunning -= 1;
      return val;
    });
    const cp2 = clamped.enqueue(async () => {
      clampedRunning += 1;
      clampedMax = Math.max(clampedMax, clampedRunning);
      const val = await d2.promise;
      clampedRunning -= 1;
      return val;
    });

    expect(clamped.stats).toEqual({ running: 1, pending: 1, completed: 0, failed: 0 });
    d1.resolve('a');
    await cp1;
    d2.resolve('b');
    await cp2;
    expect(clampedMax).toBe(1);
  });

  it('orders pending tasks by priority (high > normal > low) and FIFO within equal priority', async () => {
    const queue = new TaskQueue({ concurrency: 1 });
    const blocker = createDeferred<void>();
    const order: string[] = [];

    const pBlock = queue.enqueue(async () => {
      await blocker.promise;
    });

    const tasks = [
      queue.enqueue(async () => { order.push('low-1'); }, { priority: 'low' }),
      queue.enqueue(async () => { order.push('normal-1'); }),
      queue.enqueue(async () => { order.push('high-1'); }, { priority: 'high' }),
      queue.enqueue(async () => { order.push('normal-2'); }, { priority: 'normal' }),
      queue.enqueue(async () => { order.push('high-2'); }, { priority: 'high' }),
      queue.enqueue(async () => { order.push('low-2'); }, { priority: 'low' }),
    ];

    blocker.resolve();
    await Promise.all([pBlock, ...tasks]);

    expect(order).toEqual([
      'high-1',
      'high-2',
      'normal-1',
      'normal-2',
      'low-1',
      'low-2',
    ]);
  });

  it('rejects with QUEUE_FULL when pending queue reaches maxQueueSize', async () => {
    const queue = new TaskQueue({ concurrency: 1, maxQueueSize: 2 });
    const d1 = createDeferred<void>();
    const d2 = createDeferred<void>();
    const d3 = createDeferred<void>();

    const p1 = queue.enqueue(() => d1.promise);
    const p2 = queue.enqueue(() => d2.promise);
    const p3 = queue.enqueue(() => d3.promise);

    await expect(queue.enqueue(async () => 'overflow')).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'QUEUE_FULL',
    });

    d1.resolve();
    d2.resolve();
    d3.resolve();
    await Promise.all([p1, p2, p3]);
  });

  it('rejects pre-aborted signal immediately without invoking fn', async () => {
    const queue = new TaskQueue({ concurrency: 2 });
    const controller = new AbortController();
    controller.abort();

    const fn = vi.fn(async () => 'nope');
    await expect(queue.enqueue(fn, { signal: controller.signal })).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'TASK_ABORTED',
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it('removes an aborted pending task and never invokes fn', async () => {
    const queue = new TaskQueue({ concurrency: 1 });
    const blocker = createDeferred<void>();
    const pendingController = new AbortController();
    const skippedFn = vi.fn(async () => 'skipped');
    const ran: string[] = [];

    const pBlock = queue.enqueue(async () => {
      await blocker.promise;
      ran.push('blocker');
    });
    const pSkipped = queue.enqueue(skippedFn, { signal: pendingController.signal });
    const pAfter = queue.enqueue(async () => {
      ran.push('after');
    });

    expect(queue.stats.pending).toBe(2);
    pendingController.abort();

    await expect(pSkipped).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'TASK_ABORTED',
    });
    expect(queue.stats).toEqual({ running: 1, pending: 1, completed: 0, failed: 1 });

    blocker.resolve();
    await Promise.all([pBlock, pAfter]);

    expect(skippedFn).not.toHaveBeenCalled();
    expect(ran).toEqual(['blocker', 'after']);
    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 2, failed: 1 });
  });

  it('aborts a running task, signals fn, rejects with TASK_ABORTED, and frees the slot', async () => {
    const queue = new TaskQueue({ concurrency: 1 });
    const controller = new AbortController();
    let receivedSignal: AbortSignal | undefined;
    const taskStarted = createDeferred<void>();
    const neverResolves = createDeferred<string>();

    const p1 = queue.enqueue(async (signal) => {
      receivedSignal = signal;
      taskStarted.resolve();
      return neverResolves.promise;
    }, { signal: controller.signal });

    const p2 = queue.enqueue(async () => 'next-task');

    await taskStarted.promise;
    expect(receivedSignal?.aborted).toBe(false);

    const p1Assert = expect(p1).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'TASK_ABORTED',
    });

    controller.abort();
    await p1Assert;

    expect(receivedSignal?.aborted).toBe(true);
    expect(receivedSignal?.reason).toBeInstanceOf(TaskQueueError);
    expect((receivedSignal?.reason as TaskQueueError).code).toBe('TASK_ABORTED');

    await expect(p2).resolves.toBe('next-task');
    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 1, failed: 1 });
  });

  it('times out a task with TASK_TIMEOUT, aborts its signal, and frees the slot', async () => {
    vi.useFakeTimers();

    const queue = new TaskQueue({ concurrency: 1, defaultTimeoutMs: 100 });
    let timedOutSignal: AbortSignal | undefined;
    const stalled = createDeferred<string>();

    const p1 = queue.enqueue(async (signal) => {
      timedOutSignal = signal;
      return stalled.promise;
    });
    const p2 = queue.enqueue(async () => 'recovered');

    const p1Assert = expect(p1).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'TASK_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(100);
    await p1Assert;

    expect(timedOutSignal?.aborted).toBe(true);
    expect(timedOutSignal?.reason).toBeInstanceOf(TaskQueueError);
    expect((timedOutSignal?.reason as TaskQueueError).code).toBe('TASK_TIMEOUT');

    await expect(p2).resolves.toBe('recovered');
    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 1, failed: 1 });

    // Per-task timeoutMs: 0 overrides defaultTimeoutMs to disable timeout
    const overrideGate = createDeferred<string>();
    const pOverride = queue.enqueue(() => overrideGate.promise, { timeoutMs: 0 });
    await vi.advanceTimersByTimeAsync(500);
    expect(queue.stats.running).toBe(1);
    overrideGate.resolve('no-timeout');
    await expect(pOverride).resolves.toBe('no-timeout');
  });

  it('clear() rejects pending tasks with QUEUE_CLEARED, leaves running alone, and returns count', async () => {
    const queue = new TaskQueue({ concurrency: 1 });
    const runningGate = createDeferred<string>();

    const pRunning = queue.enqueue(() => runningGate.promise);
    const pPending1 = queue.enqueue(async () => 'p1');
    const pPending2 = queue.enqueue(async () => 'p2');

    const assert1 = expect(pPending1).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'QUEUE_CLEARED',
    });
    const assert2 = expect(pPending2).rejects.toMatchObject({
      name: 'TaskQueueError',
      code: 'QUEUE_CLEARED',
    });

    const clearedCount = queue.clear();
    expect(clearedCount).toBe(2);

    await Promise.all([assert1, assert2]);
    expect(queue.stats).toEqual({ running: 1, pending: 0, completed: 0, failed: 2 });

    runningGate.resolve('still-running');
    await expect(pRunning).resolves.toBe('still-running');
    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 1, failed: 2 });
  });

  it('drain() waits until all running and pending tasks finish', async () => {
    const queue = new TaskQueue({ concurrency: 1 });
    await expect(queue.drain()).resolves.toBeUndefined();

    const d1 = createDeferred<void>();
    const d2 = createDeferred<void>();
    let drained = false;

    const p1 = queue.enqueue(() => d1.promise);
    const p2 = queue.enqueue(() => d2.promise);

    const drainPromise = queue.drain().then(() => {
      drained = true;
    });

    await Promise.resolve();
    expect(drained).toBe(false);

    d1.resolve();
    await p1;
    await Promise.resolve();
    expect(drained).toBe(false);

    d2.resolve();
    await p2;
    await drainPromise;
    expect(drained).toBe(true);
    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 2, failed: 0 });
  });

  it('tracks running, pending, completed, and failed accurately in stats', async () => {
    const queue = new TaskQueue({ concurrency: 2 });
    const d1 = createDeferred<string>();
    const d2 = createDeferred<string>();
    const d3 = createDeferred<string>();

    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 0, failed: 0 });

    const p1 = queue.enqueue(() => d1.promise);
    const p2 = queue.enqueue(() => d2.promise);
    const p3 = queue.enqueue(() => d3.promise);

    expect(queue.stats).toEqual({ running: 2, pending: 1, completed: 0, failed: 0 });

    const p2Assert = expect(p2).rejects.toThrow('boom');
    d2.reject(new Error('boom'));
    await p2Assert;

    expect(queue.stats).toEqual({ running: 2, pending: 0, completed: 0, failed: 1 });

    d1.resolve('ok1');
    d3.resolve('ok3');
    await Promise.all([p1, p3]);

    expect(queue.stats).toEqual({ running: 0, pending: 0, completed: 2, failed: 1 });
  });
});

describe('taskQueue helpers', () => {
  it('runBatch preserves order across mixed successes and failures', async () => {
    const gates = [createDeferred<number>(), createDeferred<number>(), createDeferred<number>()];
    const batchPromise = runBatch(
      [0, 1, 2],
      async (item) => {
        return gates[item].promise;
      },
      { concurrency: 2 },
    );

    const err = new Error('fail-1');
    gates[1].reject(err);
    gates[0].resolve(100);
    gates[2].resolve(300);

    const results = await batchPromise;
    expect(results).toEqual([
      { status: 'fulfilled', value: 100 },
      { status: 'rejected', reason: err },
      { status: 'fulfilled', value: 300 },
    ]);
  });

  it('mapWithConcurrency preserves input order and rejects on failure', async () => {
    const gates = [createDeferred<string>(), createDeferred<string>(), createDeferred<string>()];
    const mapPromise = mapWithConcurrency(
      ['a', 'b', 'c'],
      async (item, index) => {
        const suffix = await gates[index].promise;
        return `${item}-${index}-${suffix}`;
      },
      { concurrency: 2 },
    );

    gates[2].resolve('z');
    gates[0].resolve('x');
    gates[1].resolve('y');

    await expect(mapPromise).resolves.toEqual(['a-0-x', 'b-1-y', 'c-2-z']);

    const failErr = new Error('mapper-failed');
    const failGates = [createDeferred<string>(), createDeferred<string>(), createDeferred<string>()];
    const failingPromise = mapWithConcurrency(
      ['a', 'b', 'c'],
      async (_item, index) => failGates[index].promise,
      { concurrency: 1 },
    );

    const failAssert = expect(failingPromise).rejects.toBe(failErr);
    failGates[0].reject(failErr);
    await failAssert;
  });
});
