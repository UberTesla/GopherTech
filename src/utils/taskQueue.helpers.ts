import { TaskQueue, type TaskQueueOptions } from './taskQueue';

export type BatchResult =
  | { status: 'fulfilled'; value: unknown }
  | { status: 'rejected'; reason: unknown };

export async function runBatch<T>(
  items: T[],
  worker: (item: T, signal: AbortSignal) => Promise<unknown>,
  options?: TaskQueueOptions,
): Promise<BatchResult[]> {
  const queue = new TaskQueue(options);
  const promises = items.map((item) => queue.enqueue((signal) => worker(item, signal)));
  return Promise.allSettled(promises);
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  mapper: (item: T, index: number, signal: AbortSignal) => Promise<R>,
  options?: TaskQueueOptions,
): Promise<R[]> {
  const queue = new TaskQueue(options);
  const promises = items.map((item, index) =>
    queue.enqueue((signal) => mapper(item, index, signal)),
  );
  try {
    return await Promise.all(promises);
  } catch (err) {
    queue.clear();
    throw err;
  }
}
