/**
 * How good the connection is, and whether the app should save data. "Slow" comes from what the
 * phone reports (a 2G or 3G network) or from what the app measures (recent answers from the
 * server taking more than a second and a half). Data saver follows that by itself, or the tenant
 * turns it on or off for good in their profile.
 */
export type Quality = 'offline' | 'slow' | 'good';
export type DataSaverMode = 'auto' | 'on' | 'off';

/** Middle response time above which the connection counts as slow. */
export const SLOW_MS = 1500;
const SAMPLES = 8;

/** The parts of NetInfo's state this needs. Its enum values are these same strings. */
export type NetSnapshot = {
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
  type: string;
  details?: { cellularGeneration?: string | null } | null;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

export function connectionQuality(net: NetSnapshot | null, recentMs: number[]): Quality {
  if (net && (net.isConnected === false || net.isInternetReachable === false)) return 'offline';
  const generation = net?.type === 'cellular' ? net.details?.cellularGeneration : null;
  if (generation === '2g' || generation === '3g') return 'slow';
  // Three answers are enough to judge; one slow answer is not.
  if (recentMs.length >= 3 && median(recentMs) > SLOW_MS) return 'slow';
  return 'good';
}

export function savingData(mode: DataSaverMode, quality: Quality): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return quality !== 'good';
}

// Measurements -------------------------------------------------------------------------------

let recent: number[] = [];
const timingListeners = new Set<() => void>();

/** Called by the API client after each small request. */
export function recordResponseTime(ms: number) {
  recent = [...recent.slice(-(SAMPLES - 1)), ms];
  for (const l of timingListeners) l();
}

export const subscribeTimings = (cb: () => void) => {
  timingListeners.add(cb);
  return () => timingListeners.delete(cb);
};

/** The latest response times, newest last. */
export const recentTimings = () => recent;
