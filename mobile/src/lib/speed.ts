// Speed helpers: display-only. The gauge turns red above limit * 1.10.
// No penalties, no persistence, no game mechanics.

export const SPEED_OVER_LIMIT_RATIO = 1.1;
export const MPH_PER_MS = 2.23694;

export function isOverLimit(speedMph: number, limitMph: number): boolean {
  return limitMph > 0 && speedMph > limitMph * SPEED_OVER_LIMIT_RATIO;
}

export function msToMph(ms: number): number {
  return ms * MPH_PER_MS;
}