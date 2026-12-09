import { describe, expect, it } from "vitest";
import { nextDate, pacificToUtc, toPacific } from "../src/app/modules/Event/event.time";

describe("Event times (Pacific)", () => {
  it("turns summer Pacific time (PDT, UTC-7) into UTC", () => {
    expect(pacificToUtc("2021-06-06", "15:00")?.toISOString()).toBe("2021-06-06T22:00:00.000Z");
  });

  it("turns winter Pacific time (PST, UTC-8) into UTC", () => {
    expect(pacificToUtc("2026-12-05", "15:00")?.toISOString()).toBe("2026-12-05T23:00:00.000Z");
  });

  it("reads the right offset on both sides of the clock change", () => {
    // Clocks went forward on 14 March 2021.
    expect(pacificToUtc("2021-03-13", "12:00")?.toISOString()).toBe("2021-03-13T20:00:00.000Z");
    expect(pacificToUtc("2021-03-28", "14:00")?.toISOString()).toBe("2021-03-28T21:00:00.000Z");
  });

  it("round-trips an instant back to the same Pacific date and time", () => {
    const instant = pacificToUtc("2026-11-01", "09:30");
    expect(instant && toPacific(instant)).toEqual({ date: "2026-11-01", time: "09:30" });
  });

  it("refuses a time that does not exist when clocks go forward", () => {
    expect(pacificToUtc("2021-03-14", "02:30")).toBeNull();
  });

  it("keeps late evening events on their Pacific day", () => {
    const instant = pacificToUtc("2026-06-06", "21:00"); // 04:00Z the next day
    expect(instant?.toISOString()).toBe("2026-06-07T04:00:00.000Z");
    expect(instant && toPacific(instant).date).toBe("2026-06-06");
  });

  it("finds the next calendar date across month and year ends", () => {
    expect(nextDate("2026-02-28")).toBe("2026-03-01");
    expect(nextDate("2026-12-31")).toBe("2027-01-01");
  });
});
