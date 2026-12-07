/** Enterasan runs after every completed track, including requests; Elektro keeps its cadence. */
export function shouldPlayStationJingle(
  station: string,
  completedCount: number,
  every: number,
  announced: boolean,
  enabled: boolean,
): boolean {
  if (station === "telsiz" || !enabled) return false;
  if (station === "enterasan") return true;
  return !announced && completedCount % Math.max(1, every) === 0;
}
