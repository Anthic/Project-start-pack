import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/shared/prisma", () => ({
  default: {
    catalogItem: { findMany: vi.fn() },
  },
}));

// order.pricing imports the logger, which pulls in config/env (validates process.env and exits on failure).
vi.mock("../src/utils/logger", () => ({
  default: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import prisma from "../src/shared/prisma";
import { getEffectivePrice } from "../src/app/modules/CatalogItem/catalogItem.utils";
import {
  displayNameWithNumber,
  priceCart,
} from "../src/app/modules/Order/order.pricing";

const item = (overrides: Record<string, unknown> = {}) => ({
  id: "item_1",
  slug: "401kf",
  itemNumber: "401",
  title: "Bringing Your Fabulous Future Here and Now",
  price: 42.55,
  isOnSale: false,
  salePrice: null,
  buyUrl: "https://example.com/downloads/401kf.html",
  isPublished: true,
  ...overrides,
});

describe("Pricing: what a buyer is charged", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getEffectivePrice", () => {
    it("uses the regular price when the item is not on sale", () => {
      expect(getEffectivePrice({ price: 40, isOnSale: false, salePrice: 25 })).toBe(40);
    });

    it("uses the sale price while the sale is on", () => {
      expect(getEffectivePrice({ price: 40, isOnSale: true, salePrice: 25 })).toBe(25);
    });

    it("falls back to the regular price if the sale has no price", () => {
      expect(getEffectivePrice({ price: 40, isOnSale: true, salePrice: null })).toBe(40);
    });
  });

  describe("priceCart", () => {
    it("charges the sale price and snapshots number, title and link from the database", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([
        item({ isOnSale: true, salePrice: 19.99 }),
      ]);

      const cart = await priceCart([{ catalogItemId: "item_1", quantity: 2 }]);

      expect(cart.totalCents).toBe(3998);
      expect(cart.orderItemsData).toEqual([
        {
          catalogItemId: "item_1",
          itemTitle: "Bringing Your Fabulous Future Here and Now",
          itemNumber: "401",
          unitPrice: 19.99,
          quantity: 2,
          deliveryUrl: "https://example.com/downloads/401kf.html",
        },
      ]);
    });

    it("only looks at published items", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([item()]);

      await priceCart([{ catalogItemId: "item_1", quantity: 1 }]);

      const query = (prisma.catalogItem.findMany as any).mock.calls[0][0];
      expect(query.where.isPublished).toBe(true);
    });

    it("merges lines that reference the same item by id and by slug", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([item()]);

      const cart = await priceCart([
        { catalogItemId: "item_1", quantity: 1 },
        { catalogItemId: "401kf", quantity: 2 },
      ]);

      expect(cart.lines).toHaveLength(1);
      expect(cart.lines[0].quantity).toBe(3);
      expect(cart.totalCents).toBe(12765);
    });

    it("rejects a cart with an unknown or unpublished item", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([item()]);

      await expect(
        priceCart([
          { catalogItemId: "item_1", quantity: 1 },
          { catalogItemId: "gone", quantity: 1 },
        ])
      ).rejects.toThrow("no longer available");
    });

    it("rejects an item that has no price or a zero price", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([item({ price: null })]);
      await expect(
        priceCart([{ catalogItemId: "item_1", quantity: 1 }])
      ).rejects.toThrow("cannot be purchased");

      (prisma.catalogItem.findMany as any).mockResolvedValue([item({ price: 0 })]);
      await expect(
        priceCart([{ catalogItemId: "item_1", quantity: 1 }])
      ).rejects.toThrow("cannot be purchased");
    });
  });

  describe("displayNameWithNumber", () => {
    it("puts the item number before the title, when there is one", () => {
      expect(displayNameWithNumber({ itemNumber: "401", title: "Title" })).toBe("401 Title");
      expect(displayNameWithNumber({ itemNumber: null, title: "Free gift" })).toBe("Free gift");
    });
  });
});
