import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app";
import prisma from "../src/shared/prisma";
import { SubdivisionType, MediaType } from "@prisma/client";

// Mock rate limiters so consecutive test requests are never blocked
vi.mock("../src/app/middlewares/rateLimiter", () => ({
  loginLimiter: (_req: any, _res: any, next: any) => next(),
  otpLimiter: (_req: any, _res: any, next: any) => next(),
  registerLimiter: (_req: any, _res: any, next: any) => next(),
  freeGiftLimiter: (_req: any, _res: any, next: any) => next(),
  apiLimiter: (_req: any, _res: any, next: any) => next(),
  checkoutRateLimiter: (_req: any, _res: any, next: any) => next(),
  orderStatusRateLimiter: (_req: any, _res: any, next: any) => next(),
  downloadRateLimiter: (_req: any, _res: any, next: any) => next(),
}));

// Mock S3 upload/delete helpers so tests run offline without network calls
vi.mock("../src/helpers/s3Bucket/fileUploadToS3", () => ({
  fileUploadToS3: vi.fn().mockResolvedValue("https://mock-bucket.nyc3.digitaloceanspaces.com/categories/mock.png"),
  s3Uploader: {
    single: () => (_req: any, _res: any, next: any) => next(),
  },
}));

vi.mock("../src/helpers/s3Bucket/fileDeleteFromS3", () => ({
  deleteFromS3ByUrl: vi.fn().mockResolvedValue(true),
}));

// Mock Prisma
vi.mock("../src/shared/prisma", () => ({
  default: {
    category: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    catalogItem: {
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    session: {
      findUnique: vi.fn(),
    },
  },
}));

describe("Galexis Shop: Category & CatalogItem Integration Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── 1. GET /api/v1/categories ──────────────────────────────────────────────
  describe("GET /api/v1/categories", () => {
    it("should return all categories with total items count", async () => {
      const mockCategories = [
        {
          id: "cat_1",
          name: "Living your Magical Life Seminars (Videos)",
          slug: "living-your-magical-life-videos",
          subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
          subtitle: "Foundational core pieces",
          description: "Heal your past, upgrade your present",
          imageUrl: "/images/Living Your Magical Life Videos-1.png",
          displayOrder: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { items: 12 },
        },
        {
          id: "cat_2",
          name: "The Magical Money Manifestation Seminar (Videos)",
          slug: "magical-money-manifestation",
          subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
          subtitle: "Prosperity series",
          description: "Connect with the vibration of money",
          imageUrl: "/images/Living Your Magical Life Videos-2.png",
          displayOrder: 2,
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { items: 5 },
        },
      ];

      vi.mocked(prisma.category.findMany).mockResolvedValue(mockCategories as any);

      const response = await request(app).get("/api/v1/categories");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[0].slug).toBe("living-your-magical-life-videos");
      expect(response.body.data[0].totalItems).toBe(12);
    });
  });

  // ── 2. GET /api/v1/categories/:slug ────────────────────────────────────────
  describe("GET /api/v1/categories/:slug", () => {
    it("should return single category details when slug exists", async () => {
      const mockCategory = {
        id: "cat_1",
        name: "Living your Magical Life Seminars (Videos)",
        slug: "living-your-magical-life-videos",
        subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
        description: "Great videos",
      };

      vi.mocked(prisma.category.findUnique).mockResolvedValue(mockCategory as any);

      const response = await request(app).get("/api/v1/categories/living-your-magical-life-videos");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.slug).toBe("living-your-magical-life-videos");
    });

    it("should return 404 when category slug does not exist", async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValue(null);

      const response = await request(app).get("/api/v1/categories/unknown-slug");

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
    });
  });

  // ── 3. POST /api/v1/categories (Security Check) ────────────────────────────
  describe("POST /api/v1/categories", () => {
    it("should reject unauthorized request with 401 when no admin token is provided", async () => {
      const response = await request(app)
        .post("/api/v1/categories")
        .send({
          name: "Hacker Category",
          subdivision: SubdivisionType.LIVE_EVENTS,
          description: "Illegal attempt",
        });

      expect(response.status).toBe(401);
    });
  });

  // ── 4. GET /api/v1/catalog-items (Subpage Column View) ─────────────────────
  describe("GET /api/v1/catalog-items", () => {
    it("should return catalog items filtered by categorySlug", async () => {
      const mockItems = [
        {
          id: "item_1",
          categoryId: "cat_1",
          title: "Session 1: Shadow Work",
          slug: "session-1-shadow-work",
          mediaType: MediaType.VIDEO,
          price: 49.99,
          category: {
            id: "cat_1",
            name: "Living your Magical Life Seminars (Videos)",
            slug: "living-your-magical-life-videos",
            subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
          },
        },
      ];

      vi.mocked(prisma.catalogItem.findMany).mockResolvedValue(mockItems as any);
      vi.mocked(prisma.catalogItem.count).mockResolvedValue(1);

      const response = await request(app).get(
        "/api/v1/catalog-items?categorySlug=living-your-magical-life-videos"
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].title).toBe("Session 1: Shadow Work");
      expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 1 });

      // The paid delivery link must never be selected for the public shop,
      // and only published items may be listed.
      const query = vi.mocked(prisma.catalogItem.findMany).mock.calls.at(-1)![0] as any;
      expect(query.select.buyUrl).toBeUndefined();
      expect(query.where.AND).toContainEqual({ isPublished: true });
    });

    it("should not let the public ask for unpublished items", async () => {
      vi.mocked(prisma.catalogItem.findMany).mockResolvedValue([]);
      vi.mocked(prisma.catalogItem.count).mockResolvedValue(0);

      const response = await request(app).get("/api/v1/catalog-items?isPublished=false");

      expect(response.status).toBe(200);
      const query = vi.mocked(prisma.catalogItem.findMany).mock.calls.at(-1)![0] as any;
      expect(query.where.AND).toContainEqual({ isPublished: true });
      expect(query.where.AND).not.toContainEqual({ isPublished: false });
    });

    it("should page the list and cap the page size", async () => {
      vi.mocked(prisma.catalogItem.findMany).mockResolvedValue([]);
      vi.mocked(prisma.catalogItem.count).mockResolvedValue(45);

      const response = await request(app).get("/api/v1/catalog-items?page=3&limit=20");

      expect(response.status).toBe(200);
      expect(response.body.meta).toEqual({ page: 3, limit: 20, total: 45 });
      const query = vi.mocked(prisma.catalogItem.findMany).mock.calls.at(-1)![0] as any;
      expect(query.skip).toBe(40);
      expect(query.take).toBe(20);

      const tooBig = await request(app).get("/api/v1/catalog-items?limit=5000");
      expect(tooBig.status).toBe(400);
    });

    it("should refuse the admin list without an admin token", async () => {
      const response = await request(app).get("/api/v1/catalog-items/admin/all");

      expect(response.status).toBe(401);
    });
  });

  // ── 5. GET /api/v1/catalog-items/:id ───────────────────────────────────────
  describe("GET /api/v1/catalog-items/:id", () => {
    it("should return single item detail by ID or Slug", async () => {
      const mockItem = {
        id: "item_123",
        title: "Session 1: Shadow Work",
        slug: "session-1-shadow-work",
        price: 40,
        isOnSale: true,
        salePrice: 25,
      };

      vi.mocked(prisma.catalogItem.findFirst).mockResolvedValue(mockItem as any);

      const response = await request(app).get("/api/v1/catalog-items/item_123");

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe("item_123");
      expect(response.body.data.effectivePrice).toBe(25);

      const query = vi.mocked(prisma.catalogItem.findFirst).mock.calls.at(-1)![0] as any;
      expect(query.select.buyUrl).toBeUndefined();
      expect(query.where.isPublished).toBe(true);
    });

    it("should return 404 when item does not exist", async () => {
      vi.mocked(prisma.catalogItem.findFirst).mockResolvedValue(null);

      const response = await request(app).get("/api/v1/catalog-items/non-existent-id");

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
    });
  });
});
