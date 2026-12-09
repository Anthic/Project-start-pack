import { describe, it, expect, vi, beforeEach } from "vitest";
import { AuthServices } from "../src/app/modules/Auth/auth.service";
import { AuthRepository } from "../src/app/modules/Auth/auth.repository";
import redisClient from "../src/config/redis";
import { authValidation } from "../src/app/modules/Auth/auth.validation";
import { hashToken } from "../src/utils/tokenHelpers";

vi.mock("../src/utils/passwordHelpers", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashed"),
  comparePassword: vi.fn(),
}));

vi.mock("../src/app/modules/Auth/auth.repository", () => ({
  AuthRepository: {
    findUserByEmail: vi.fn(),
    updateUserPassword: vi.fn(),
    verifyUser: vi.fn(),
    deleteAllUserSessions: vi.fn(),
    createAuditLog: vi.fn(),
    findSessionByHashedToken: vi.fn(),
    deleteSession: vi.fn(),
  },
}));

vi.mock("../src/config/redis", () => ({
  default: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    incr: vi.fn(),
    expire: vi.fn(),
  },
}));

vi.mock("../src/config/queue", () => ({ emailQueue: { add: vi.fn() } }));

const redis = redisClient as unknown as Record<"get" | "set" | "del" | "incr" | "expire", ReturnType<typeof vi.fn>>;
const repo = AuthRepository as unknown as Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.clearAllMocks();
  repo.findUserByEmail.mockResolvedValue({ id: "u1", email: "user@example.com" });
  redis.set.mockResolvedValue("OK");
});

describe("auth emails are case-insensitive", () => {
  it.each(["loginValidationSchema", "forgetPasswordValidationSchema", "verifyOTPValidationSchema", "resetPasswordValidationSchema"] as const)(
    "%s lower-cases and trims the email",
    (name) => {
      const body = { email: "  Admin@Shop.COM ", password: "password123", otp: "123456" };
      const r = authValidation[name].safeParse({ body });
      expect(r.success).toBe(true);
      if (r.success) expect(r.data.body.email).toBe("admin@shop.com");
    }
  );
});

describe("password reset code guessing", () => {
  const payload = { email: "user@example.com", otp: "000000", password: "newpassword1" };

  it("counts every wrong code", async () => {
    redis.get.mockImplementation(async (k: string) => (k === "otp:user@example.com" ? "123456" : null));
    redis.incr.mockResolvedValue(1);

    await expect(AuthServices.resetPassword(payload)).rejects.toThrow("Invalid OTP or email.");
    expect(redis.incr).toHaveBeenCalledWith("otp_fail:user@example.com");
    expect(redis.expire).toHaveBeenCalledWith("otp_fail:user@example.com", 300);
    expect(repo.updateUserPassword).not.toHaveBeenCalled();
  });

  it("destroys the code on the fifth wrong guess", async () => {
    redis.get.mockImplementation(async (k: string) => (k === "otp:user@example.com" ? "123456" : null));
    redis.incr.mockResolvedValue(5);

    await expect(AuthServices.resetPassword(payload)).rejects.toThrow("Invalid OTP or email.");
    expect(redis.del).toHaveBeenCalledWith("otp:user@example.com");
  });

  it("refuses even the right code once the attempts are used up", async () => {
    redis.get.mockImplementation(async (k: string) => (k === "otp_fail:user@example.com" ? "5" : "000000"));

    await expect(AuthServices.resetPassword(payload)).rejects.toThrow("Too many wrong codes");
    expect(repo.updateUserPassword).not.toHaveBeenCalled();
  });

  it("changes the password and clears the counter with the right code", async () => {
    redis.get.mockImplementation(async (k: string) => (k === "otp:user@example.com" ? "000000" : null));

    await AuthServices.resetPassword(payload);
    expect(repo.updateUserPassword).toHaveBeenCalledWith("u1", "hashed");
    expect(repo.deleteAllUserSessions).toHaveBeenCalledWith("u1");
    expect(redis.del).toHaveBeenCalledWith("otp_fail:user@example.com");
  });
});

describe("password reset mail", () => {
  it("sends at most one code a minute per address", async () => {
    redis.set.mockImplementation(async (k: string) => (k.startsWith("otp_cooldown:") ? null : "OK"));
    await AuthServices.forgetPassword("user@example.com");
    expect(redis.set).toHaveBeenCalledTimes(1); // only the cooldown check, no new code stored
  });
});

describe("logout", () => {
  it("revokes the session named by the refresh token, no access token needed", async () => {
    repo.findSessionByHashedToken.mockResolvedValue({ id: "s1", userId: "u1" });

    await AuthServices.logOutUser("refresh-token-value", { ip: "1.1.1.1" });

    expect(repo.findSessionByHashedToken).toHaveBeenCalledWith(hashToken("refresh-token-value"));
    expect(repo.deleteSession).toHaveBeenCalledWith("s1");
    expect(repo.createAuditLog).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", action: "LOGOUT" }));
  });

  it("does nothing, and does not fail, without a refresh token or with an unknown one", async () => {
    await expect(AuthServices.logOutUser(undefined)).resolves.toBeUndefined();
    repo.findSessionByHashedToken.mockResolvedValue(null);
    await expect(AuthServices.logOutUser("stale")).resolves.toBeUndefined();
    expect(repo.deleteSession).not.toHaveBeenCalled();
  });
});
