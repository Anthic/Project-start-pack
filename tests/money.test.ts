import { describe, it, expect } from "vitest";
import { fromCents, hasValidCents, roundMoney, sumMoney, toCents } from "../src/utils/money";

describe("money (US dollars, whole cents)", () => {
  it("turns dollars into exact cents", () => {
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(1.005)).toBe(101);
    expect(toCents(4.35)).toBe(435);
  });

  it("turns cents back into dollars", () => {
    expect(fromCents(1999)).toBe(19.99);
    expect(fromCents(30)).toBe(0.3);
  });

  it("adds without floating point drift", () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney([19.99, 19.99, 19.99])).toBe(59.97);
    expect(roundMoney(33.333333)).toBe(33.33);
  });

  it("accepts at most two decimals", () => {
    expect(hasValidCents(19.99)).toBe(true);
    expect(hasValidCents(20)).toBe(true);
    expect(hasValidCents(19.999)).toBe(false);
    expect(hasValidCents(Number.NaN)).toBe(false);
  });
});
