export type VoiceChannel = 'pa' | 'radio';
export type VoiceTurnPriority = 'low' | 'high';

export interface VoiceTurnSignal {
  readonly cancelled: boolean;
}

export interface VoiceTurnRequest {
  readonly channel: VoiceChannel;
  readonly priority: VoiceTurnPriority;
  readonly exchangeId?: string;
  readonly force?: boolean;
  readonly isStillRelevant?: () => boolean;
  readonly onCancel?: () => void;
  readonly run: (signal: VoiceTurnSignal) => Promise<void>;
}

interface InternalTurn {
  readonly req: VoiceTurnRequest;
  readonly resolve: (ran: boolean) => void;
  cancelled: boolean;
}

export const MAX_QUEUED_VOICE_TURNS = 4;

let activeTurn: InternalTurn | null = null;
const pendingQueue: InternalTurn[] = [];

function cancelTurn(turn: InternalTurn): void {
  if (turn.cancelled) return;
  turn.cancelled = true;
  if (turn.req.onCancel) {
    try {
      turn.req.onCancel();
    } catch {
      // Ignore cancel hook errors.
    }
  }
}

function drainNext(): void {
  if (activeTurn !== null) return;

  while (pendingQueue.length > 0) {
    const next = pendingQueue.shift()!;
    if (next.cancelled) {
      next.resolve(false);
      continue;
    }
    if (next.req.isStillRelevant && !next.req.isStillRelevant()) {
      next.resolve(false);
      continue;
    }

    activeTurn = next;
    const signal: VoiceTurnSignal = {
      get cancelled(): boolean {
        return next.cancelled;
      },
    };

    Promise.resolve()
      .then(() => next.req.run(signal))
      .catch(() => {
        // Keep queue moving even if a turn throws.
      })
      .finally(() => {
        if (activeTurn === next) {
          activeTurn = null;
        }
        next.resolve(!next.cancelled);
        drainNext();
      });
    return;
  }
}

function findLastPendingIndexForExchange(exchangeId: string): number {
  for (let i = pendingQueue.length - 1; i >= 0; i -= 1) {
    if (pendingQueue[i].req.exchangeId === exchangeId) {
      return i;
    }
  }
  return -1;
}

export function enqueueVoiceTurn(req: VoiceTurnRequest): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const turn: InternalTurn = { req, resolve, cancelled: false };

    if (req.force) {
      if (activeTurn !== null) {
        cancelTurn(activeTurn);
      }
      pendingQueue.unshift(turn);
      if (pendingQueue.length > MAX_QUEUED_VOICE_TURNS) {
        const dropped = pendingQueue.pop();
        if (dropped) {
          cancelTurn(dropped);
          dropped.resolve(false);
        }
      }
      drainNext();
      return;
    }

    // Keep multi-turn radio exchanges atomic: continuation turns stick right after their group
    // and never get dropped by the queue cap.
    if (req.exchangeId) {
      const lastGroupIdx = findLastPendingIndexForExchange(req.exchangeId);
      if (lastGroupIdx !== -1) {
        pendingQueue.splice(lastGroupIdx + 1, 0, turn);
        drainNext();
        return;
      }
      if (activeTurn !== null && activeTurn.req.exchangeId === req.exchangeId) {
        pendingQueue.unshift(turn);
        drainNext();
        return;
      }
    }

    // High-priority PA can preempt low-priority PA, without cutting off an active radio call.
    if (
      req.channel === 'pa' &&
      req.priority === 'high' &&
      activeTurn !== null &&
      activeTurn.req.channel === 'pa' &&
      activeTurn.req.priority === 'low'
    ) {
      cancelTurn(activeTurn);
      pendingQueue.unshift(turn);
      drainNext();
      return;
    }

    const activeExchangeId = activeTurn?.req.exchangeId;
    if (pendingQueue.length >= MAX_QUEUED_VOICE_TURNS) {
      if (req.priority === 'high') {
        const lowIdx = pendingQueue.findIndex(
          (t) => t.req.priority === 'low' && (!activeExchangeId || t.req.exchangeId !== activeExchangeId),
        );
        if (lowIdx !== -1) {
          const [dropped] = pendingQueue.splice(lowIdx, 1);
          cancelTurn(dropped);
          dropped.resolve(false);
        } else {
          resolve(false);
          return;
        }
      } else {
        resolve(false);
        return;
      }
    }

    if (req.priority === 'high') {
      // Never cut in between pending turns belonging to the currently active exchange.
      let insertIdx = 0;
      if (activeExchangeId) {
        while (
          insertIdx < pendingQueue.length &&
          pendingQueue[insertIdx].req.exchangeId === activeExchangeId
        ) {
          insertIdx += 1;
        }
      }
      let firstLowIdx = -1;
      for (let i = insertIdx; i < pendingQueue.length; i += 1) {
        if (pendingQueue[i].req.priority === 'low') {
          firstLowIdx = i;
          break;
        }
      }
      if (firstLowIdx === -1) pendingQueue.push(turn);
      else pendingQueue.splice(firstLowIdx, 0, turn);
    } else {
      pendingQueue.push(turn);
    }

    drainNext();
  });
}

export function cancelVoiceExchange(exchangeId: string): void {
  if (!exchangeId) return;
  for (let i = pendingQueue.length - 1; i >= 0; i -= 1) {
    if (pendingQueue[i].req.exchangeId === exchangeId) {
      const [removed] = pendingQueue.splice(i, 1);
      cancelTurn(removed);
      removed.resolve(false);
    }
  }
  if (activeTurn !== null && activeTurn.req.exchangeId === exchangeId) {
    cancelTurn(activeTurn);
  }
}

export function cancelVoiceChannel(channel: VoiceChannel): void {
  for (let i = pendingQueue.length - 1; i >= 0; i -= 1) {
    if (pendingQueue[i].req.channel === channel) {
      const [removed] = pendingQueue.splice(i, 1);
      cancelTurn(removed);
      removed.resolve(false);
    }
  }
  if (activeTurn !== null && activeTurn.req.channel === channel) {
    cancelTurn(activeTurn);
  }
}

export function clearVoiceQueue(): void {
  while (pendingQueue.length > 0) {
    const removed = pendingQueue.shift()!;
    cancelTurn(removed);
    removed.resolve(false);
  }
  if (activeTurn !== null) {
    cancelTurn(activeTurn);
  }
}

export function getVoiceQueueDepth(channel?: VoiceChannel): number {
  const exchanges = new Set<string>();
  let standalone = 0;
  const countTurn = (turn: InternalTurn): void => {
    if (channel && turn.req.channel !== channel) return;
    if (turn.req.exchangeId) {
      exchanges.add(turn.req.exchangeId);
    } else {
      standalone += 1;
    }
  };
  if (activeTurn) countTurn(activeTurn);
  for (const turn of pendingQueue) countTurn(turn);
  return exchanges.size + standalone;
}

export function getVoiceQueueState(): {
  readonly activeChannel: VoiceChannel | null;
  readonly activePriority: VoiceTurnPriority | null;
  readonly activeExchangeId: string | null;
  readonly pendingCount: number;
} {
  return {
    activeChannel: activeTurn ? activeTurn.req.channel : null,
    activePriority: activeTurn ? activeTurn.req.priority : null,
    activeExchangeId: activeTurn?.req.exchangeId ?? null,
    pendingCount: pendingQueue.length,
  };
}
