import { describe, it, expect, vi } from "vitest";

vi.mock("../src/shared/prisma", () => ({ default: {} }));

import {
  bucketOf,
  dayInZone,
  decodeCustomerKey,
  encodeCustomerKey,
} from "../src/app/modules/Order/order.insights.service";
import { OrderValidation } from "../src/app/modules/Order/order.validation";

describe("report days in Pacific time", () => {
  it("puts a late-evening Pacific sale on the Pacific day, not the UTC day", () => {
    // 2026-03-02 03:30 UTC is still March 1st in Los Angeles.
    expect(dayInZone(new Date("2026-03-02T03:30:00Z"))).toBe("2026-03-01");
    expect(dayInZone(new Date("2026-03-02T09:00:00Z"))).toBe("2026-03-02");
  });

  it("starts weeks on Monday and months on the 1st", () => {
    expect(bucketOf("2026-03-01", "week")).toBe("2026-02-23"); // a Sunday
    expect(bucketOf("2026-03-02", "week")).toBe("2026-03-02"); // a Monday
    expect(bucketOf("2026-03-19", "month")).toBe("2026-03-01");
    expect(bucketOf("2026-03-19", "day")).toBe("2026-03-19");
  });
});

describe("customer key", () => {
  it("round-trips an email and lower-cases it", () => {
    const key = encodeCustomerKey("Jane.Doe+shop@Example.com");
    expect(key).not.toMatch(/[+/=]/);
    expect(decodeCustomerKey(key)).toBe("jane.doe+shop@example.com");
  });

  it("rejects a key that is not an email", () => {
    expect(() => decodeCustomerKey(Buffer.from("not-an-email").toString("base64url"))).toThrow(/invalid/i);
    expect(() => decodeCustomerKey("")).toThrow(/invalid/i);
  });
});

describe("report query validation", () => {
  const schema = OrderValidation.adminSalesReportQuerySchema;
  it("accepts a normal range and defaults to days", () => {
    expect(schema.parse({ from: "2026-03-01", to: "2026-03-31" }).bucket).toBe("day");
  });
  it("rejects reversed, impossible and over-long ranges", () => {
    expect(schema.safeParse({ from: "2026-03-31", to: "2026-03-01" }).success).toBe(false);
    expect(schema.safeParse({ from: "2026-02-31", to: "2026-03-01" }).success).toBe(false);
    expect(schema.safeParse({ from: "2020-01-01", to: "2026-03-01" }).success).toBe(false);
  });
});
