export const RADIO_VOICE_PRIORITY = [
  // Tier 1 — best overall (A down to C, interleaved F/M; af_nicole nudged down for radio hiss)
  'af_heart',    // A
  'am_michael',  // C+
  'af_bella',    // A-
  'am_fenrir',   // C+
  'bf_emma',     // B-
  'am_puck',     // C+
  'af_kore',     // C+
  'bm_george',   // C
  'af_sarah',    // C+
  'bm_fable',    // C
  'af_aoede',    // C+
  'af_nicole',   // B-

  // Tier 2 — remaining C/C-/D+
  'bm_lewis',    // D+
  'af_alloy',    // C
  'am_liam',     // D
  'af_nova',     // C
  'am_echo',     // D
  'bf_isabella', // C
  'am_onyx',     // D
  'af_sky',      // C-

  // Tier 3 — overflow D / F+
  'am_eric',     // D
  'af_jessica',  // D
  'bm_daniel',   // D
  'af_river',    // D
  'bf_alice',    // D
  'bf_lily',     // D
  'am_adam',     // F+
] as const;

export type RadioVoiceId = (typeof RADIO_VOICE_PRIORITY)[number];
export type RadioVoiceGender = 'female' | 'male';

const VALID_VOICE_IDS = new Set<string>(RADIO_VOICE_PRIORITY);
const VOICE_PRIORITY_INDEX = new Map<string, number>(
  RADIO_VOICE_PRIORITY.map((id, idx) => [id, idx]),
);

export function isValidRadioVoiceId(id: unknown): id is RadioVoiceId {
  return typeof id === 'string' && VALID_VOICE_IDS.has(id);
}

export function getRadioVoicePriorityIndex(id: string): number {
  return VOICE_PRIORITY_INDEX.get(id) ?? RADIO_VOICE_PRIORITY.length;
}

export function getRadioVoiceGender(voiceId: RadioVoiceId): RadioVoiceGender {
  return voiceId[1] === 'f' ? 'female' : 'male';
}

export interface PickNextRadioVoiceOptions {
  readonly assignedVoices: readonly string[];
  readonly reservedVoices?: readonly string[];
  readonly existingVoiceId?: string | null;
  readonly gender?: RadioVoiceGender | null;
  readonly useAllVoices?: boolean;
  readonly rng?: () => number;
}

export function pickNextRadioVoice(opts: PickNextRadioVoiceOptions): RadioVoiceId {
  // Never overwrite an existing valid saved voice binding.
  if (isValidRadioVoiceId(opts.existingVoiceId)) {
    return opts.existingVoiceId;
  }

  const blocked = new Set<string>();
  for (const v of opts.assignedVoices) {
    if (isValidRadioVoiceId(v)) blocked.add(v);
  }
  if (opts.reservedVoices) {
    for (const v of opts.reservedVoices) {
      if (isValidRadioVoiceId(v)) blocked.add(v);
    }
  }

  const hasGender = opts.gender === 'female' || opts.gender === 'male';

  if (opts.useAllVoices === true) {
    const unblockedAll = RADIO_VOICE_PRIORITY.filter((v) => !blocked.has(v));
    const unblockedGender = hasGender
      ? unblockedAll.filter((v) => getRadioVoiceGender(v) === opts.gender)
      : [];
    const genderPool = hasGender
      ? RADIO_VOICE_PRIORITY.filter((v) => getRadioVoiceGender(v) === opts.gender)
      : [];
    const candidates =
      unblockedGender.length > 0
        ? unblockedGender
        : unblockedAll.length > 0
          ? unblockedAll
          : genderPool.length > 0
            ? genderPool
            : RADIO_VOICE_PRIORITY;
    const raw = (opts.rng ?? Math.random)();
    const r = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999, raw)) : 0;
    return candidates[Math.floor(r * candidates.length)];
  }

  // Quality-first priority order when Debug All-27 is disabled.
  if (hasGender) {
    for (const v of RADIO_VOICE_PRIORITY) {
      if (getRadioVoiceGender(v) === opts.gender && !blocked.has(v)) {
        return v;
      }
    }
  }
  for (const v of RADIO_VOICE_PRIORITY) {
    if (!blocked.has(v)) {
      return v;
    }
  }

  // Overflow: all 27 voices assigned/blocked — pick least-used, tie-break by earliest priority index.
  const counts = new Map<RadioVoiceId, number>();
  for (const v of RADIO_VOICE_PRIORITY) {
    counts.set(v, 0);
  }
  for (const v of opts.assignedVoices) {
    if (isValidRadioVoiceId(v)) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  let bestVoice: RadioVoiceId = RADIO_VOICE_PRIORITY[0];
  let bestCount = counts.get(bestVoice) ?? 0;
  for (let i = 1; i < RADIO_VOICE_PRIORITY.length; i += 1) {
    const v = RADIO_VOICE_PRIORITY[i];
    const count = counts.get(v) ?? 0;
    if (count < bestCount) {
      bestVoice = v;
      bestCount = count;
    }
  }
  return bestVoice;
}

export function pickStandbyRadioVoices(
  assignedVoices: readonly string[],
  standbyCount = 2,
  useAllVoices = false,
): RadioVoiceId[] {
  if (useAllVoices || standbyCount <= 0) return [];
  const limit = Math.floor(standbyCount);
  if (limit <= 0) return [];

  const assigned = new Set<string>();
  for (const v of assignedVoices) {
    if (isValidRadioVoiceId(v)) assigned.add(v);
  }

  const out: RadioVoiceId[] = [];
  for (const v of RADIO_VOICE_PRIORITY) {
    if (!assigned.has(v)) {
      out.push(v);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export interface StaffVoiceRecord {
  readonly id: string;
  radioVoiceId?: string;
  readonly gender?: RadioVoiceGender;
}

export function syncStaffRadioVoices(
  staff: readonly StaffVoiceRecord[],
  opts: { readonly useAllVoices?: boolean; readonly rng?: () => number } = {},
): Map<string, RadioVoiceId> {
  const map = new Map<string, RadioVoiceId>();
  const assignedVoices: string[] = [];

  // Pass 1: preserve all valid existing/legacy saved voice bindings first.
  for (const member of staff) {
    if (isValidRadioVoiceId(member.radioVoiceId)) {
      map.set(member.id, member.radioVoiceId);
      assignedVoices.push(member.radioVoiceId);
    }
  }

  // Pass 2: assign unassigned staff (or invalid IDs) using priority/all-pool selection.
  for (const member of staff) {
    if (map.has(member.id)) continue;
    const next = pickNextRadioVoice({
      assignedVoices,
      gender: member.gender,
      useAllVoices: opts.useAllVoices,
      rng: opts.rng,
    });
    member.radioVoiceId = next;
    map.set(member.id, next);
    assignedVoices.push(next);
  }

  return map;
}
