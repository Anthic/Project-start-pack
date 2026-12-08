import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import ApiError from "../src/errors/ApiErrors";

vi.mock("../src/shared/prisma", () => ({
  default: {
    user: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), create: vi.fn() },
    session: { create: vi.fn().mockResolvedValue({}), deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    $transaction: vi.fn().mockImplementation(async (ops: any[]) => Promise.all(ops)),
    $queryRaw: vi.fn().mockResolvedValue([1]),
  },
}));
vi.mock("../src/config/redis", () => ({
  default: { set: vi.fn(), get: vi.fn(), del: vi.fn().mockResolvedValue(1), ping: vi.fn().mockResolvedValue("PONG") },
}));
vi.mock("../src/config/queue", () => ({ emailQueue: { add: vi.fn() } }));
vi.mock("../src/app/middlewares/rateLimiter", () => ({
  loginLimiter: (_req: any, _res: any, next: any) => next(),
  authIpLimiter: (_req: any, _res: any, next: any) => next(),
  otpVerifyLimiter: (_req: any, _res: any, next: any) => next(),
  otpRequestLimiter: (_req: any, _res: any, next: any) => next(),
  resetPasswordLimiter: (_req: any, _res: any, next: any) => next(),
  socialLoginLimiter: (_req: any, _res: any, next: any) => next(),
  adminPanelLimiter: (_req: any, _res: any, next: any) => next(),
  apiLimiter: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../src/helpers/socialAuth/googleVerifier", () => ({ verifyGoogleIdToken: vi.fn() }));

import app from "../src/app";
import prisma from "../src/shared/prisma";
import redisClient from "../src/config/redis";
import { verifyGoogleIdToken } from "../src/helpers/socialAuth/googleVerifier";

const baseUser = {
  id: "u1",
  firstName: "Vic",
  lastName: "Tim",
  email: "victim@example.org",
  role: "USER",
  status: "ACTIVE",
  isVerified: true,
  password: null,
  image: null,
};

describe("C1: social login cannot be forged", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects the old unauthenticated shape (email in body, no idToken) with 400", async () => {
    const res = await request(app)
      .post("/api/v1/user/create-social-user")
      .send({ name: "x", email: "superadmin@corp.com", provider: "evil" });
    expect(res.status).toBe(400);
    expect(res.body.data?.accessToken).toBeUndefined();
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("returns 401 and no tokens when Google rejects the token", async () => {
    vi.mocked(verifyGoogleIdToken).mockRejectedValue(new ApiError(401, "Invalid Google token."));
    const res = await request(app)
      .post("/api/v1/user/create-social-user")
      .send({ provider: "google", idToken: "x".repeat(40) });
    expect(res.status).toBe(401);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("uses the VERIFIED email, ignores an email smuggled in the body, and keeps the refresh token out of the body", async () => {
    vi.mocked(verifyGoogleIdToken).mockResolvedValue({ email: "victim@example.org", name: "Vic Tim" });
    vi.mocked(prisma.user.upsert).mockResolvedValue(baseUser as any);

    const res = await request(app)
      .post("/api/v1/user/create-social-user")
      .send({ provider: "google", idToken: "x".repeat(40), email: "admin@corp.com" });

    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.user.upsert).mock.calls[0][0] as any;
    expect(arg.where.email).toBe("victim@example.org");
    expect(res.body.data.accessToken).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain("refreshToken");
    expect(res.headers["set-cookie"][0]).toMatch(/^token=.*HttpOnly/);
    expect(prisma.session.create).toHaveBeenCalledTimes(1);
  });

  it("refuses suspended accounts", async () => {
    vi.mocked(verifyGoogleIdToken).mockResolvedValue({ email: "victim@example.org", name: "Vic" });
    vi.mocked(prisma.user.upsert).mockResolvedValue({ ...baseUser, status: "SUSPENDED" } as any);
    const res = await request(app)
      .post("/api/v1/user/create-social-user")
      .send({ provider: "google", idToken: "x".repeat(40) });
    expect(res.status).toBe(403);
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it("kills a pre-registered, never-verified password when the real owner signs in with Google", async () => {
    vi.mocked(verifyGoogleIdToken).mockResolvedValue({ email: "victim@example.org", name: "Vic" });
    vi.mocked(prisma.user.upsert).mockResolvedValue({ ...baseUser, password: "attacker-hash", isVerified: false } as any);
    const res = await request(app)
      .post("/api/v1/user/create-social-user")
      .send({ provider: "google", idToken: "x".repeat(40) });
    expect(res.status).toBe(200);
    const updateArg = vi.mocked(prisma.user.update).mock.calls[0][0] as any;
    expect(updateArg.data.password).toBeNull();
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(redisClient.del).toHaveBeenCalledWith(
      "otp:hash:verify:victim@example.org",
      "otp:send:verify:victim@example.org",
      "otp:tries:verify:victim@example.org",
      "otp:hash:reset:victim@example.org",
      "otp:send:reset:victim@example.org",
      "otp:tries:reset:victim@example.org"
    );
  });
});

describe("H1: demo /test module is gone", () => {
  it.each([
    ["get", "/api/v1/test"],
    ["post", "/api/v1/test"],
    ["delete", "/api/v1/test/1"],
  ])("%s %s -> 404", async (method, url) => {
    const res = await (request(app) as any)[method](url);
    expect(res.status).toBe(404);
  });
});

describe("C2: queue dashboard is closed by default", () => {
  it("is not mounted when ENABLE_BULL_BOARD is not true", async () => {
    const res = await request(app).get("/admin/queues");
    expect(res.status).toBe(404);
  });
});

describe("C2: basicAuth middleware", () => {
  it("accepts only the exact credentials", async () => {
    const { basicAuth } = await import("../src/app/middlewares/basicAuth");
    const mw = basicAuth("ops", "a-very-long-password-123");
    const run = (header?: string) => {
      const req: any = { headers: header ? { authorization: header } : {} };
      const res: any = { set: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();
      mw(req, res, next);
      return { res, next };
    };
    const b64 = (s: string) => "Basic " + Buffer.from(s).toString("base64");

    expect(run().res.status).toHaveBeenCalledWith(401);
    expect(run(b64("ops:wrong")).next).not.toHaveBeenCalled();
    expect(run(b64("root:a-very-long-password-123")).next).not.toHaveBeenCalled();
    expect(run(b64("nocolon")).next).not.toHaveBeenCalled();
    expect(run("Bearer abc").next).not.toHaveBeenCalled();
    expect(run(b64("ops:a-very-long-password-123")).next).toHaveBeenCalledTimes(1);
  });
});

describe("C2: email worker never needs the OTP in the job", () => {
  it("sends the OTP read from Redis, and skips when it expired", async () => {
    vi.resetModules();
    const handlers: any[] = [];
    vi.doMock("bullmq", () => ({
      Queue: vi.fn(),
      Worker: class FakeWorker {
        constructor(_name: string, processor: any) {
          handlers.push(processor);
        }
        on() {}
        close() {}
      },
    }));
    const sender = vi.fn().mockResolvedValue(undefined);
    vi.doMock("../src/helpers/emailSender/emailSender", () => ({ default: sender }));
    const redis = (await import("../src/config/redis")).default as any;

    await import("../src/workers/emailWorker");
    const process_ = handlers[0];

    redis.get.mockResolvedValueOnce("123456");
    await process_({ id: "1", data: { template: "reset-otp", to: "a@b.co" } });
    expect(redis.get).toHaveBeenCalledWith("otp:send:reset:a@b.co");
    expect(sender).toHaveBeenCalledWith("Password Reset OTP", "a@b.co", expect.stringContaining("123456"));

    // plaintext copy is removed once the mail is out
    expect(redis.del).toHaveBeenCalledWith("otp:send:reset:a@b.co");

    sender.mockClear();
    redis.get.mockResolvedValueOnce(null);
    await process_({ id: "2", data: { template: "verify-otp", to: "a@b.co" } });
    expect(sender).not.toHaveBeenCalled();
  });
});

describe("C3: no default admin credentials", () => {
  const valid = {
    DATABASE_URL: "postgresql://u:p@localhost:5432/x",
    JWT_SECRET: "a".repeat(40),
    REFRESH_TOKEN_SECRET: "b".repeat(40),
  };

  it("production requires an explicit admin email and a 16+ character password", async () => {
    const { EnvSchema } = await import("../src/config/env");
    const prod = { ...valid, NODE_ENV: "production" };
    expect(EnvSchema.safeParse(prod).success).toBe(false);
    expect(EnvSchema.safeParse({ ...prod, SUPER_ADMIN_EMAIL: "superadmin@yopmail.com", SUPER_ADMIN_PASSWORD: "x".repeat(20) }).success).toBe(false);
    expect(EnvSchema.safeParse({ ...prod, SUPER_ADMIN_EMAIL: "ops@corp.com", SUPER_ADMIN_PASSWORD: "short-pass-123" }).success).toBe(false);
    const okAdmin = { ...prod, SUPER_ADMIN_EMAIL: "ops@corp.com", SUPER_ADMIN_PASSWORD: "x".repeat(20) };
    // H2: without a public upload URL, image links would become "undefined/<file>"
    expect(EnvSchema.safeParse(okAdmin).success).toBe(false);
    expect(EnvSchema.safeParse({ ...okAdmin, BACKEND_IMAGE_URL: "https://api.corp.com/uploads" }).success).toBe(true);
  });

  it("development does not invent an admin and Bull Board needs credentials when enabled", async () => {
    const { EnvSchema } = await import("../src/config/env");
    const dev = EnvSchema.safeParse({ ...valid, NODE_ENV: "development" });
    expect(dev.success).toBe(true);
    expect((dev as any).data.SUPER_ADMIN_EMAIL).toBeUndefined();
    expect((dev as any).data.SUPER_ADMIN_PASSWORD).toBeUndefined();
    expect(EnvSchema.safeParse({ ...valid, ENABLE_BULL_BOARD: "true" }).success).toBe(false);
    expect(EnvSchema.safeParse({ ...valid, ENABLE_BULL_BOARD: "true", BULL_BOARD_USER: "ops", BULL_BOARD_PASSWORD: "p".repeat(16) }).success).toBe(true);
  });

  it("initiateSuperAdmin does nothing when the env variables are missing", async () => {
    // The developer's own .env may define an admin: force "missing" so the test does not depend on it.
    const config = (await import("../src/config")).default;
    const saved = { ...config.super_admin };
    config.super_admin.email = undefined;
    config.super_admin.password = undefined;
    vi.mocked(prisma.user.findUnique).mockClear();
    vi.mocked(prisma.user.upsert).mockClear();
    try {
      const { initiateSuperAdmin } = await import("../src/app/db/db");
      await initiateSuperAdmin();
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.upsert).not.toHaveBeenCalled();
    } finally {
      Object.assign(config.super_admin, saved);
    }
  });
});
