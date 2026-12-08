import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// Mock rate limiters so they don't block consecutive tests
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

// Mock AuthServices
vi.mock("../src/app/modules/Auth/auth.service", () => ({
  AuthServices: {
    loginUser: vi.fn(),
    verifyUserByOTP: vi.fn(),
    refreshToken: vi.fn(),
    getMyProfile: vi.fn(),
    forgetPassword: vi.fn(),
    resetPassword: vi.fn(),
    changePassword: vi.fn(),
    logOutUser: vi.fn(),
  },
}));

// Mock prisma for auth middleware and health checks
vi.mock("../src/shared/prisma", () => ({
  default: {
    user: {
      findUnique: vi.fn(),
    },
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
  },
}));

// Mock jwtHelpers
vi.mock("../src/utils/jwtHelpers", () => ({
  jwtHelpers: {
    generateToken: vi.fn().mockReturnValue("mocked-jwt-token"),
    verifyToken: vi.fn(),
  },
}));

// Mock redis
vi.mock("../src/config/redis", () => ({
  default: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    ping: vi.fn().mockResolvedValue("PONG"),
  },
}));

// Mock email queue
vi.mock("../src/config/queue", () => ({
  emailQueue: {
    add: vi.fn(),
  },
}));

import app from "../src/app";
import { AuthServices } from "../src/app/modules/Auth/auth.service";
import { jwtHelpers } from "../src/utils/jwtHelpers";
import prisma from "../src/shared/prisma";

describe("Auth Routes Integration Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── 1. POST /api/v1/auth/login ──────────────────────────────────────────────
  describe("POST /api/v1/auth/login", () => {
    it("should return 400 if validation fails (invalid email or short password)", async () => {
      const response = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "invalid-email", password: "123" });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should return 200, set refresh cookie, and return accessToken on success", async () => {
      vi.mocked(AuthServices.loginUser).mockResolvedValue({
        data: {
          accessToken: "mock-access-token",
          refreshToken: "mock-refresh-token",
        },
        message: "Login successful",
      });

      const response = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "test@example.com", password: "password123" });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.accessToken).toBe("mock-access-token");
      expect(response.headers["set-cookie"]).toBeDefined();
      expect(response.headers["set-cookie"][0]).toContain("token=mock-refresh-token");
    });
  });

  // ── 2. POST /api/v1/auth/verify-otp ─────────────────────────────────────────
  describe("POST /api/v1/auth/verify-otp", () => {
    it("should return 400 if OTP is not 6 digits", async () => {
      const response = await request(app)
        .post("/api/v1/auth/verify-otp")
        .send({ email: "test@example.com", otp: "123" });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should return 200, set refresh cookie, and return accessToken on success", async () => {
      vi.mocked(AuthServices.verifyUserByOTP).mockResolvedValue({
        accessToken: "verified-access-token",
        refreshToken: "verified-refresh-token",
      });

      const response = await request(app)
        .post("/api/v1/auth/verify-otp")
        .send({ email: "test@example.com", otp: "123456" });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.accessToken).toBe("verified-access-token");
      expect(response.headers["set-cookie"]).toBeDefined();
      expect(response.headers["set-cookie"][0]).toContain("token=verified-refresh-token");
    });
  });

  // ── 3. POST /api/v1/auth/forgot-password ────────────────────────────────────
  describe("POST /api/v1/auth/forgot-password", () => {
    it("should return 400 if email is invalid", async () => {
      const response = await request(app)
        .post("/api/v1/auth/forgot-password")
        .send({ email: "not-an-email" });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should return 200 on valid email request", async () => {
      vi.mocked(AuthServices.forgetPassword).mockResolvedValue(undefined);

      const response = await request(app)
        .post("/api/v1/auth/forgot-password")
        .send({ email: "user@example.com" });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(AuthServices.forgetPassword).toHaveBeenCalledWith("user@example.com", expect.any(Object));
    });
  });

  // ── 4. POST /api/v1/auth/reset-password ─────────────────────────────────────
  describe("POST /api/v1/auth/reset-password", () => {
    it("should return 400 if fields are missing or invalid", async () => {
      const response = await request(app)
        .post("/api/v1/auth/reset-password")
        .send({ email: "user@example.com", otp: "12", password: "short" });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should return 200 when OTP and password meet requirements", async () => {
      vi.mocked(AuthServices.resetPassword).mockResolvedValue(undefined);

      const response = await request(app)
        .post("/api/v1/auth/reset-password")
        .send({
          email: "user@example.com",
          otp: "654321",
          password: "newSecurePassword123",
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(AuthServices.resetPassword).toHaveBeenCalledWith(
        { email: "user@example.com", otp: "654321", password: "newSecurePassword123" },
        expect.any(Object)
      );
    });
  });

  // ── 5. POST /api/v1/auth/refresh-token ──────────────────────────────────────
  describe("POST /api/v1/auth/refresh-token", () => {
    it("should return 401 if refresh token is missing from cookie and headers", async () => {
      const response = await request(app).post("/api/v1/auth/refresh-token");

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe("Refresh token is missing");
    });

    it("should return 200, rotate refresh cookie and return new accessToken", async () => {
      vi.mocked(AuthServices.refreshToken).mockResolvedValue({
        accessToken: "new-access-token",
        refreshToken: "new-rotated-refresh-token",
      });

      const response = await request(app)
        .post("/api/v1/auth/refresh-token")
        .set("Cookie", ["token=old-refresh-token"]);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.accessToken).toBe("new-access-token");
      expect(response.headers["set-cookie"]).toBeDefined();
      expect(response.headers["set-cookie"][0]).toContain("token=new-rotated-refresh-token");
    });
  });

  // ── 6. GET /api/v1/auth/me ──────────────────────────────────────────────────
  describe("GET /api/v1/auth/me", () => {
    it("should return 401 if Authorization header is missing", async () => {
      const response = await request(app).get("/api/v1/auth/me");

      expect(response.status).toBe(401);
    });

    it("should return 200 and user profile when authenticated", async () => {
      vi.mocked(jwtHelpers.verifyToken).mockReturnValue({
        id: "user-123",
        email: "user@example.com",
        role: "USER",
      });

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user-123",
        email: "user@example.com",
        role: "USER",
        status: "ACTIVE",
      } as any);

      vi.mocked(AuthServices.getMyProfile).mockResolvedValue({
        id: "user-123",
        email: "user@example.com",
        firstName: "John",
        lastName: "Doe",
        role: "USER",
      } as any);

      const response = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", "Bearer valid-jwt-token");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.email).toBe("user@example.com");
    });
  });

  // ── 7. POST /api/v1/auth/change-password ────────────────────────────────────
  describe("POST /api/v1/auth/change-password", () => {
    it("should return 401 if unauthenticated", async () => {
      const response = await request(app)
        .post("/api/v1/auth/change-password")
        .send({ oldPassword: "oldPassword123", newPassword: "newPassword123" });

      expect(response.status).toBe(401);
    });

    it("should return 200 when authenticated and valid passwords provided", async () => {
      vi.mocked(jwtHelpers.verifyToken).mockReturnValue({
        id: "user-123",
        email: "user@example.com",
        role: "USER",
      });

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user-123",
        email: "user@example.com",
        role: "USER",
        status: "ACTIVE",
      } as any);

      vi.mocked(AuthServices.changePassword).mockResolvedValue(undefined);

      const response = await request(app)
        .post("/api/v1/auth/change-password")
        .set("Authorization", "Bearer valid-jwt-token")
        .send({ oldPassword: "oldPassword123", newPassword: "newPassword123" });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(AuthServices.changePassword).toHaveBeenCalledWith(
        "user-123",
        { oldPassword: "oldPassword123", newPassword: "newPassword123" },
        expect.any(Object)
      );
    });
  });

  // ── 8. POST /api/v1/auth/logout ─────────────────────────────────────────────
  describe("POST /api/v1/auth/logout", () => {
    it("should return 401 if unauthenticated", async () => {
      const response = await request(app).post("/api/v1/auth/logout");

      expect(response.status).toBe(401);
    });

    it("should return 200, clear token cookie, and invoke logOutUser when authenticated", async () => {
      vi.mocked(jwtHelpers.verifyToken).mockReturnValue({
        id: "user-123",
        email: "user@example.com",
        role: "USER",
      });

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user-123",
        email: "user@example.com",
        role: "USER",
        status: "ACTIVE",
      } as any);

      vi.mocked(AuthServices.logOutUser).mockResolvedValue(undefined);

      const response = await request(app)
        .post("/api/v1/auth/logout")
        .set("Authorization", "Bearer valid-jwt-token")
        .set("Cookie", ["token=mock-refresh-token"]);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(AuthServices.logOutUser).toHaveBeenCalledWith(
        "user-123",
        "mock-refresh-token",
        expect.any(Object)
      );
    });
  });
});
