import { describe, it, expect, vi, beforeEach } from "vitest";

// Small in-memory Redis so the real otpStore logic runs (no mocking of the code under test).
const store = vi.hoisted(() => new Map<string, string>());
vi.mock("../src/config", () => ({ default: { jwt: { jwt_secret: "test-secret-test-secret-test-secret!!" } } }));
vi.mock("../src/config/redis", () => {
  const api: any = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => (store.set(k, v), "OK"),
    del: async (...ks: string[]) => ks.reduce((n, k) => n + (store.delete(k) ? 1 : 0), 0),
    incr: async (k: string) => {
      const n = Number(store.get(k) ?? 0) + 1;
      store.set(k, String(n));
      return n;
    },
    expire: async () => 1,
    multi: () => {
      const ops: Array<() => Promise<unknown>> = [];
      const chain: any = {
        set: (...a: any[]) => (ops.push(() => api.set(a[0], a[1])), chain),
        del: (...a: any[]) => (ops.push(() => api.del(...a)), chain),
        exec: async () => Promise.all(ops.map((o) => o())),
      };
      return chain;
    },
  };
  return { default: api };
});

import { issueOtp, consumeOtp, peekOtpForSending, discardOtpSendCopy, OTP_MAX_ATTEMPTS } from "../src/utils/otpStore";

const email = "user@example.com";
const codeFor = async () => (await peekOtpForSending(email)) as string;
const wrong = (real: string) => (real === "000000" ? "111111" : "000000");

describe("otpStore", () => {
  beforeEach(() => store.clear());

  it("accepts the right code once", async () => {
    await issueOtp(email);
    await expect(consumeOtp(email, await codeFor())).resolves.toBeUndefined();
  });

  it("is one-time: the same correct code fails the second time", async () => {
    await issueOtp(email);
    const code = await codeFor();
    await consumeOtp(email, code);
    await expect(consumeOtp(email, code)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("only one of several parallel requests with the right code wins", async () => {
    await issueOtp(email);
    const code = await codeFor();
    const results = await Promise.allSettled(Array.from({ length: OTP_MAX_ATTEMPTS - 1 }, () => consumeOtp(email, code)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("rejects a wrong code with the same message as an unknown email", async () => {
    await issueOtp(email);
    await expect(consumeOtp(email, wrong(await codeFor()))).rejects.toMatchObject({
      statusCode: 400,
      message: "Invalid OTP or email.",
    });
  });

  it("locks after too many wrong guesses, even if the next guess is correct", async () => {
    await issueOtp(email);
    const code = await codeFor();
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(consumeOtp(email, wrong(code))).rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(consumeOtp(email, code)).rejects.toMatchObject({ statusCode: 429 });
    await expect(consumeOtp(email, code)).rejects.toBeDefined(); // code is destroyed
  });

  it("a fresh OTP resets the attempt counter", async () => {
    await issueOtp(email);
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await consumeOtp(email, wrong(await codeFor())).catch(() => {});
    }
    await issueOtp(email);
    await expect(consumeOtp(email, await codeFor())).resolves.toBeUndefined();
  });

  it("verification key never contains the plain code; plaintext copy is removable", async () => {
    await issueOtp(email);
    const code = await codeFor();
    expect(store.get(`otp:hash:verify:${email}`)).not.toContain(code);
    expect(store.get(`otp:hash:verify:${email}`)).toMatch(/^[0-9a-f]{64}$/);
    await discardOtpSendCopy(email);
    expect(await peekOtpForSending(email)).toBeNull();
    await expect(consumeOtp(email, code)).resolves.toBeUndefined(); // hash still verifies
  });

  it("treats email case and spaces as the same account", async () => {
    await issueOtp("User@Example.com");
    const code = (await peekOtpForSending("user@example.com")) as string;
    expect(code).toMatch(/^\d{6}$/);
    await expect(consumeOtp("  USER@example.COM ", code)).resolves.toBeUndefined();
  });

  it("reports an expired / never-issued OTP", async () => {
    await expect(consumeOtp(email, "123456")).rejects.toMatchObject({ message: "OTP has expired." });
  });

  it("a code issued for one email does not work for another", async () => {
    await issueOtp(email);
    const code = await codeFor();
    await issueOtp("other@example.com");
    // force the other account's hash to equal this one's stored value
    store.set("otp:hash:verify:other@example.com", store.get(`otp:hash:verify:${email}`)!);
    await expect(consumeOtp("other@example.com", code)).rejects.toMatchObject({ statusCode: 400 });
  });
});
