export type TaskPriority = 'high' | 'normal' | 'low';

export type TaskQueueErrorCode =
  | 'QUEUE_FULL'
  | 'TASK_TIMEOUT'
  | 'TASK_ABORTED'
  | 'QUEUE_CLEARED';

export type TaskQueueOptions = {
  concurrency?: number;
  defaultTimeoutMs?: number;
  maxQueueSize?: number;
};

export type EnqueueOptions = {
  priority?: TaskPriority;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type TaskQueueStats = {
  running: number;
  pending: number;
  completed: number;
  failed: number;
};

const DEFAULT_CONCURRENCY = 2;
const MIN_CONCURRENCY = 1;
const DEFAULT_TIMEOUT_MS = 0;
const DEFAULT_MAX_QUEUE_SIZE = Infinity;
const MIN_MAX_QUEUE_SIZE = 0;
const DEFAULT_PRIORITY: TaskPriority = 'normal';

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

const DEFAULT_ERROR_MESSAGES: Record<TaskQueueErrorCode, string> = {
  QUEUE_FULL: 'Task queue is full',
  TASK_TIMEOUT: 'Task timed out',
  TASK_ABORTED: 'Task was aborted',
  QUEUE_CLEARED: 'Task queue was cleared',
};

export class TaskQueueError extends Error {
  readonly code: TaskQueueErrorCode;

  constructor(code: TaskQueueErrorCode, message?: string) {
    super(message ?? DEFAULT_ERROR_MESSAGES[code]);
    this.name = 'TaskQueueError';
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

interface PendingTask<T> {
  fn: (signal: AbortSignal) => Promise<T>;
  priority: TaskPriority;
  timeoutMs: number;
  signal?: AbortSignal;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  onPendingAbort?: () => void;
}

function normalizeConcurrency(raw: number | undefined): number {
  if (raw === undefined || Number.isNaN(raw)) {
    return DEFAULT_CONCURRENCY;
  }
  return Math.max(MIN_CONCURRENCY, Math.floor(raw));
}

function normalizeTimeoutMs(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw) || raw <= DEFAULT_TIMEOUT_MS) {
    return DEFAULT_TIMEOUT_MS;
  }
  return raw;
}

function normalizeMaxQueueSize(raw: number | undefined): number {
  if (raw === undefined || Number.isNaN(raw)) {
    return DEFAULT_MAX_QUEUE_SIZE;
  }
  return Math.max(MIN_MAX_QUEUE_SIZE, Math.floor(raw));
}

export class TaskQueue {
  private readonly concurrency: number;
  private readonly defaultTimeoutMs: number;
  private readonly maxQueueSize: number;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly pending: PendingTask<any>[] = [];
  private readonly drainWaiters: Array<() => void> = [];

  private running = 0;
  private completed = 0;
  private failed = 0;

  constructor(options: TaskQueueOptions = {}) {
    this.concurrency = normalizeConcurrency(options.concurrency);
    this.defaultTimeoutMs = normalizeTimeoutMs(options.defaultTimeoutMs);
    this.maxQueueSize = normalizeMaxQueueSize(options.maxQueueSize);
  }

  get stats(): TaskQueueStats {
    return {
      running: this.running,
      pending: this.pending.length,
      completed: this.completed,
      failed: this.failed,
    };
  }

  enqueue<T>(
    fn: (signal: AbortSignal) => Promise<T>,
    options: EnqueueOptions = {},
  ): Promise<T> {
    const callerSignal = options.signal;
    if (callerSignal?.aborted) {
      return Promise.reject(new TaskQueueError('TASK_ABORTED'));
    }

    if (this.running >= this.concurrency && this.pending.length >= this.maxQueueSize) {
      return Promise.reject(new TaskQueueError('QUEUE_FULL'));
    }

    const priority = options.priority ?? DEFAULT_PRIORITY;
    const timeoutMs = normalizeTimeoutMs(options.timeoutMs ?? this.defaultTimeoutMs);

    return new Promise<T>((resolve, reject) => {
      const entry: PendingTask<T> = {
        fn,
        priority,
        timeoutMs,
        signal: callerSignal,
        resolve,
        reject,
      };

      if (this.running < this.concurrency) {
        this.startTask(entry);
        return;
      }

      if (callerSignal) {
        const onPendingAbort = (): void => {
          const idx = this.pending.indexOf(entry);
          if (idx === -1) {
            return;
          }
          this.pending.splice(idx, 1);
          this.failed += 1;
          entry.reject(new TaskQueueError('TASK_ABORTED'));
          this.checkDrain();
        };
        entry.onPendingAbort = onPendingAbort;
        callerSignal.addEventListener('abort', onPendingAbort, { once: true });
      }

      this.insertByPriority(entry);
    });
  }

  clear(): number {
    const cleared = this.pending.splice(0, this.pending.length);
    for (const entry of cleared) {
      if (entry.signal && entry.onPendingAbort) {
        entry.signal.removeEventListener('abort', entry.onPendingAbort);
        entry.onPendingAbort = undefined;
      }
      this.failed += 1;
      entry.reject(new TaskQueueError('QUEUE_CLEARED'));
    }
    this.checkDrain();
    return cleared.length;
  }

  drain(): Promise<void> {
    if (this.running === 0 && this.pending.length === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.drainWaiters.push(resolve);
    });
  }

  private insertByPriority<T>(entry: PendingTask<T>): void {
    const rank = PRIORITY_RANK[entry.priority];
    for (let i = 0; i < this.pending.length; i += 1) {
      if (PRIORITY_RANK[this.pending[i].priority] > rank) {
        this.pending.splice(i, 0, entry);
        return;
      }
    }
    this.pending.push(entry);
  }

  private startTask<T>(entry: PendingTask<T>): void {
    if (entry.signal && entry.onPendingAbort) {
      entry.signal.removeEventListener('abort', entry.onPendingAbort);
      entry.onPendingAbort = undefined;
    }

    if (entry.signal?.aborted) {
      this.failed += 1;
      entry.reject(new TaskQueueError('TASK_ABORTED'));
      this.pump();
      this.checkDrain();
      return;
    }

    this.running += 1;

    const taskController = new AbortController();
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    let onRunningAbort: (() => void) | undefined;

    const cleanup = (): void => {
      if (timerId !== undefined) {
        clearTimeout(timerId);
        timerId = undefined;
      }
      if (entry.signal && onRunningAbort) {
        entry.signal.removeEventListener('abort', onRunningAbort);
        onRunningAbort = undefined;
      }
    };

    const finishSuccess = (value: T): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      this.running -= 1;
      this.completed += 1;
      entry.resolve(value);
      this.pump();
      this.checkDrain();
    };

    const finishFailure = (reason: unknown, abortController = false): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      this.running -= 1;
      this.failed += 1;
      if (abortController) {
        taskController.abort(reason);
      }
      entry.reject(reason);
      this.pump();
      this.checkDrain();
    };

    if (entry.signal) {
      onRunningAbort = () => finishFailure(new TaskQueueError('TASK_ABORTED'), true);
      entry.signal.addEventListener('abort', onRunningAbort, { once: true });
    }

    if (entry.timeoutMs > DEFAULT_TIMEOUT_MS) {
      timerId = setTimeout(
        () => finishFailure(new TaskQueueError('TASK_TIMEOUT'), true),
        entry.timeoutMs,
      );
    }

    let taskPromise: Promise<T>;
    try {
      taskPromise = Promise.resolve(entry.fn(taskController.signal));
    } catch (err) {
      taskPromise = Promise.reject(err);
    }

    taskPromise.then(
      (value) => finishSuccess(value),
      (err) => finishFailure(err, false),
    );
  }

  private pump(): void {
    while (this.running < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift();
      if (next) {
        this.startTask(next);
      }
    }
  }

  private checkDrain(): void {
    if (this.running === 0 && this.pending.length === 0 && this.drainWaiters.length > 0) {
      const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
      for (const resolve of waiters) {
        resolve();
      }
    }
  }
}
