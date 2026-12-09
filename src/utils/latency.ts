/**
 * Keeps the last response times of each route in memory and reports p50, p95 and p99.
 * The numbers reset when the server restarts.
 */
const WINDOW = 500;
const samples = new Map<string, number[]>();

export const recordLatency = (route: string, ms: number) => {
  const list = samples.get(route) ?? [];
  list.push(ms);
  if (list.length > WINDOW) list.shift();
  samples.set(route, list);
};

const percentile = (sorted: number[], p: number) => {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
};

export const latencyReport = () =>
  [...samples.entries()]
    .map(([route, list]) => {
      const sorted = [...list].sort((a, b) => a - b);
      return {
        route,
        count: sorted.length,
        p50: Math.round(percentile(sorted, 50)),
        p95: Math.round(percentile(sorted, 95)),
        p99: Math.round(percentile(sorted, 99)),
        max: Math.round(sorted[sorted.length - 1] ?? 0),
      };
    })
    .sort((a, b) => b.p95 - a.p95);

export const resetLatency = () => samples.clear();
export { percentile };
