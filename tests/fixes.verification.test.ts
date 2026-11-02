import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../src/app";
import prisma from "../src/shared/prisma";
import redisClient from "../src/config/redis";
import config from "../src/config";
import stripe from "../src/helpers/stripe/stripe";
import emailSender from "../src/helpers/emailSender/emailSender";
import { UserService } from "../src/app/modules/User/user.service";
import { AuthServices } from "../src/app/modules/Auth/auth.service";

// Mock dependencies
vi.mock("../src/shared/prisma", () => ({
  default: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    session: {
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

vi.mock("../src/config/redis", () => ({
  default: {
    set: vi.fn().mockResolvedValue("OK"),
    get: vi.fn(),
    del: vi.fn().mockResolvedValue(1),
  },
}));

vi.mock("../src/helpers/stripe/stripe", () => ({
  default: {
    customers: {
      create: vi.fn(),
    },
  },
}));

vi.mock("../src/helpers/emailSender/emailSender", () => ({
  default: vi.fn().mockResolvedValue(true),
}));

describe("Bug Fixes Verification Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    config.stripe.stripe_secret_key = "sk_test_mock_secret_key";
  });

  // ── Fix 1: Bearer Token Parsing & GlobalErrorHandler ─────────────────────────
  describe("Fix 1: Bearer Token Parsing & 401 Error Handling", () => {
    it("should successfully verify standard 'Bearer <token>' without malformed error", async () => {
      const payload = { id: "user_test_1", email: "user@example.com", role: "USER" };
      const rawToken = jwt.sign(payload, config.jwt.jwt_secret as string, { expiresIn: "1h" });

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user_test_1",
        email: "user@example.com",
        role: "USER",
        status: "ACTIVE",
      } as any);

      const response = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${rawToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.email).toBe("user@example.com");
    });

    it("should return 401 (not 500) when an invalid token is provided", async () => {
      const response = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", "Bearer invalid-tampered-token");

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain("Invalid or malformed authentication token");
    });
  });

  // ── Fix 2: OTP Verification & Redis Integration ──────────────────────────────
  describe("Fix 2: User Registration and OTP Verification via Redis", () => {
    it("should store OTP in Redis during createUser and send email", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.user.create).mockResolvedValue({
        id: "user_new_123",
        firstName: "Test",
        lastName: "User",
        email: "newuser@example.com",
        role: "USER",
      } as any);

      const result = await UserService.createUser({
        firstName: "Test",
        lastName: "User",
        email: "newuser@example.com",
        password: "securePassword123",
        privacyPolicyAccepted: true,
      });

      expect(result.email).toBe("newuser@example.com");
      // Verify OTP was stored in Redis with 300s TTL
      expect(redisClient.set).toHaveBeenCalledWith(
        "otp:newuser@example.com",
        expect.stringMatching(/^\d{6}$/),
        "EX",
        300
      );
      // Verify emailSender was triggered
      expect(emailSender).toHaveBeenCalledWith(
        "Verify Your Account",
        "newuser@example.com",
        expect.stringContaining("OTP Verification")
      );
    });

    it("should successfully verify OTP from Redis in verifyUserByOTP", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user_new_123",
        email: "newuser@example.com",
        role: "USER",
        status: "ACTIVE",
        isVerified: false,
      } as any);

      vi.mocked(prisma.user.update).mockResolvedValue({
        id: "user_new_123",
        isVerified: true,
      } as any);

      vi.mocked(redisClient.get).mockResolvedValue("123456");

      const result = await AuthServices.verifyUserByOTP("newuser@example.com", "123456");

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(redisClient.del).toHaveBeenCalledWith("otp:newuser@example.com");
    });
  });

  // ── Fix 3: On-Demand / Lazy Stripe Customer Creation ───────────────────────
  describe("On-Demand / Lazy Stripe Customer Creation", () => {
    it("should create user without calling Stripe during registration (decoupled)", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.user.create).mockResolvedValue({
        id: "user_fast_reg",
        firstName: "Fast",
        lastName: "Register",
        email: "fastreg@example.com",
        role: "USER",
      } as any);

      const result = await UserService.createUser({
        firstName: "Fast",
        lastName: "Register",
        email: "fastreg@example.com",
        password: "securePassword123",
        privacyPolicyAccepted: true,
      });

      expect(result.email).toBe("fastreg@example.com");
      // Stripe API is never called during user signup!
      expect(stripe.customers.create).not.toHaveBeenCalled();
    });

    it("should create Stripe customer on-demand when getOrCreateStripeCustomer is called", async () => {
      const { getOrCreateStripeCustomer } = await import(
        "../src/helpers/stripe/stripeCustomer"
      );

      // Simulate user in DB without stripeCustomerId
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user_buyer_123",
        email: "buyer@example.com",
        firstName: "Buyer",
        lastName: "One",
        stripeCustomerId: null,
      } as any);

      vi.mocked(stripe.customers.create).mockResolvedValue({
        id: "cus_stripe_on_demand_999",
      } as any);

      vi.mocked(prisma.user.update).mockResolvedValue({
        id: "user_buyer_123",
        stripeCustomerId: "cus_stripe_on_demand_999",
      } as any);

      const customerId = await getOrCreateStripeCustomer("user_buyer_123");

      expect(customerId).toBe("cus_stripe_on_demand_999");
      expect(stripe.customers.create).toHaveBeenCalledWith({
        email: "buyer@example.com",
        name: "Buyer One",
        metadata: {
          userId: "user_buyer_123",
          email: "buyer@example.com",
        },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: "user_buyer_123" },
        data: { stripeCustomerId: "cus_stripe_on_demand_999" },
      });
    });

    it("should return cached stripeCustomerId without calling Stripe if already exists", async () => {
      const { getOrCreateStripeCustomer } = await import(
        "../src/helpers/stripe/stripeCustomer"
      );

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "user_already_paid",
        email: "existing@example.com",
        firstName: "Existing",
        lastName: "Customer",
        stripeCustomerId: "cus_already_cached_111",
      } as any);

      const customerId = await getOrCreateStripeCustomer("user_already_paid");

      expect(customerId).toBe("cus_already_cached_111");
      // Fast path: Stripe API is NOT called
      expect(stripe.customers.create).not.toHaveBeenCalled();
    });
  });

  // ── Fix 4: User Routes Validation & /api/v1/auth/register ────────────────────
  describe("Fix 4: User Routes Validation & /api/v1/auth/register Endpoint", () => {
    it("POST /api/v1/auth/register should fail validation if required fields are missing", async () => {
      const response = await request(app)
        .post("/api/v1/auth/register")
        .send({
          email: "invalid-email",
          password: "short",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("POST /api/v1/auth/register should succeed with valid registration payload", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.user.create).mockResolvedValue({
        id: "user_reg_99",
        firstName: "Valid",
        lastName: "Register",
        email: "valid@example.com",
        role: "USER",
      } as any);

      const response = await request(app)
        .post("/api/v1/auth/register")
        .send({
          firstName: "Valid",
          lastName: "Register",
          email: "valid@example.com",
          password: "Password@1234",
          privacyPolicyAccepted: true,
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain("Check your email for OTP");
    });

    it("POST /api/v1/user/create-user should also reject invalid body with 400", async () => {
      const response = await request(app)
        .post("/api/v1/user/create-user")
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });
  });
});
