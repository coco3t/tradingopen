/** Convert a datafeed/shared Bar UTC millisecond timestamp to Unix seconds. */
export function barTimeToSeconds(timeMs: number): number {
  return timeMs / 1000;
}
