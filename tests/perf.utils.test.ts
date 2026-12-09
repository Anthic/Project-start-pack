import { describe, it, expect, vi } from "vitest";
import { forget, memo } from "../src/utils/ttlCache";
import { latencyReport, percentile, recordLatency, resetLatency } from "../src/utils/latency";

describe("memo", () => {
  it("runs the function once for repeated and simultaneous calls, then again after forget", async () => {
    const fn = vi.fn(async () => Math.random());
    const [a, b] = await Promise.all([memo("t:one", 1000, fn), memo("t:one", 1000, fn)]);
    expect(a).toBe(b);
    await memo("t:one", 1000, fn);
    expect(fn).toHaveBeenCalledTimes(1);
    forget("t:");
    await memo("t:one", 1000, fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not keep a failure", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok");
    await expect(memo("t:fail", 1000, fn)).rejects.toThrow("down");
    expect(await memo("t:fail", 1000, fn)).toBe("ok");
  });
});

describe("latency percentiles", () => {
  it("reports p50, p95 and p99 of the recorded times", () => {
    resetLatency();
    for (let i = 1; i <= 100; i++) recordLatency("GET /x", i);
    const [row] = latencyReport();
    expect(row).toMatchObject({ route: "GET /x", count: 100, p50: 50, p95: 95, p99: 99, max: 100 });
    expect(percentile([], 95)).toBe(0);
  });
});
