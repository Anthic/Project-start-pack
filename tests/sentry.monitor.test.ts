import { describe, it, expect, vi, beforeEach } from "vitest";
import httpStatus from "http-status";
import * as Sentry from "@sentry/node";
import GlobalErrorHandler from "../src/app/middlewares/globalErrorHandler";
import ApiError from "../src/errors/ApiErrors";
import { initSentry } from "../src/utils/sentry";
import config from "../src/config";

// Mock Sentry methods to test monitoring without needing an actual remote network connection
vi.mock("@sentry/node", () => ({
  init: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@sentry/profiling-node", () => ({
  nodeProfilingIntegration: vi.fn(),
}));

describe("Sentry Error Tracking & APM Monitoring Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── 1. Sentry Initialization Verification ─────────────────────────────────
  describe("initSentry()", () => {
    it("should initialize Sentry when SENTRY_DSN is configured", () => {
      config.sentry.dsn = "https://examplePublicKey@o0.ingest.sentry.io/0";

      initSentry();

      expect(Sentry.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn: "https://examplePublicKey@o0.ingest.sentry.io/0",
          environment: config.env,
        })
      );
    });

    it("should gracefully disable Sentry when SENTRY_DSN is empty/missing", () => {
      config.sentry.dsn = undefined;

      initSentry();

      expect(Sentry.init).not.toHaveBeenCalled();
    });
  });

  // ── 2. GlobalErrorHandler - 500 Internal Server Error Monitoring ──────────
  describe("GlobalErrorHandler - Sentry Capture", () => {
    const mockRequest = (overrides = {}) =>
      ({
        originalUrl: "/api/v1/critical-endpoint",
        method: "POST",
        ip: "192.168.1.100",
        requestId: "req-trace-uuid-12345",
        ...overrides,
      } as any);

    const mockResponse = () => {
      const res: any = {};
      res.status = vi.fn().mockReturnValue(res);
      res.json = vi.fn().mockReturnValue(res);
      return res;
    };

    const next = vi.fn();

    it("should automatically capture 500 Internal Server Errors in Sentry with metadata", () => {
      const req = mockRequest();
      const res = mockResponse();
      const unexpectedError = new Error("Database connection pool exhausted!");

      GlobalErrorHandler(unexpectedError, req, res, next);

      expect(res.status).toHaveBeenCalledWith(httpStatus.INTERNAL_SERVER_ERROR);
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(Sentry.captureException).toHaveBeenCalledWith(
        unexpectedError,
        {
          extra: {
            path: "/api/v1/critical-endpoint",
            method: "POST",
            ip: "192.168.1.100",
            requestId: "req-trace-uuid-12345",
          },
        }
      );
    });

    it("should NOT capture client-side 401 Unauthorized errors in Sentry", () => {
      const req = mockRequest();
      const res = mockResponse();
      const authError = new ApiError(httpStatus.UNAUTHORIZED, "Invalid password");

      GlobalErrorHandler(authError, req, res, next);

      expect(res.status).toHaveBeenCalledWith(httpStatus.UNAUTHORIZED);
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("should NOT capture client-side 404 Not Found errors in Sentry", () => {
      const req = mockRequest();
      const res = mockResponse();
      const notFoundError = new ApiError(httpStatus.NOT_FOUND, "Resource not found");

      GlobalErrorHandler(notFoundError, req, res, next);

      expect(res.status).toHaveBeenCalledWith(httpStatus.NOT_FOUND);
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });
  });
});
