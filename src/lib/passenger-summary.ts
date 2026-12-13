// Yolcu alt kartındaki tek satırlık servis özeti: sıradaki durak ve yolcunun durağına kalan durak sayısı.

export interface ServiceProgress {
  /** Servisin uğrayacağı sıradaki durağın adı; yayın yoksa veya durak kalmadıysa null. */
  nextStopName: string | null;
  /** Yolcunun durağından önce uğranacak durak sayısı. */
  stopsBefore: number;
  /** Yolcunun durağı geçildi mi? */
  passed: boolean;
  text: string;
}

export function serviceProgress(
  stops: { id: string; name: string }[],
  passedIds: ReadonlySet<string>,
  selectedStopId: string | null,
  live: boolean,
): ServiceProgress {
  if (!live) {
    return { nextStopName: null, stopsBefore: 0, passed: false, text: "Şoför yayında değil" };
  }
  const remaining = stops.filter((stop) => !passedIds.has(stop.id));
  const next = remaining[0];
  if (!next) {
    return { nextStopName: null, stopsBefore: 0, passed: true, text: "Servis tüm durakları geçti" };
  }
  const index = remaining.findIndex((stop) => stop.id === selectedStopId);
  if (index === -1) {
    const passed = selectedStopId !== null && passedIds.has(selectedStopId);
    return {
      nextStopName: next.name,
      stopsBefore: 0,
      passed,
      text: passed
        ? `Servis durağınızı geçti · sıradaki durak: ${next.name}`
        : `Sıradaki durak: ${next.name}`,
    };
  }
  if (index === 0) {
    return {
      nextStopName: next.name,
      stopsBefore: 0,
      passed: false,
      text: "Sıradaki durak sizin durağınız",
    };
  }
  return {
    nextStopName: next.name,
    stopsBefore: index,
    passed: false,
    text: `Sıradaki durak: ${next.name} · durağınıza ${index} durak var`,
  };
}
