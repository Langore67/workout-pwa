// A slow read is not a failed read. Keep observing the original calculation so
// a large history can recover without retrying or dropping historical evidence.
export async function awaitCoachDashboardMetrics<T>(
  metrics: Promise<T>,
  slowAfterMs: number,
  onSlow: () => void,
): Promise<T> {
  const timer = globalThis.setTimeout(onSlow, slowAfterMs);
  try {
    return await metrics;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
