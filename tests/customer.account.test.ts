import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "../src/shared/prisma";
import { authValidation } from "../src/app/modules/Auth/auth.validation";
import { OrderAdminService } from "../src/app/modules/Order/order.admin.service";
import { OrderService } from "../src/app/modules/Order/order.service";

vi.mock("../src/shared/prisma", () => ({
  default: {
    order: { groupBy: vi.fn(), findMany: vi.fn() },
    user: { findMany: vi.fn() },
    mailingListSubscriber: { findMany: vi.fn() },
  },
}));
vi.mock("../src/helpers/stripe/stripe", () => ({ default: {} }));

const db = prisma as unknown as {
  order: { groupBy: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
  user: { findMany: ReturnType<typeof vi.fn> };
  mailingListSubscriber: { findMany: ReturnType<typeof vi.fn> };
};

describe("profile update validation", () => {
  const parse = (body: unknown) => authValidation.updateProfileValidationSchema.safeParse({ body });

  it("drops fields a customer must never change", () => {
    const r = parse({ firstName: "Jane", role: "ADMIN", email: "x@y.com", status: "ACTIVE", password: "hacked123" });
    expect(r.success).toBe(true);
    if (r.success) expect(Object.keys(r.data.body)).toEqual(["firstName"]);
  });

  it("turns a blank detail into null so it can be cleared, and leaves a missing one alone", () => {
    const r = parse({ phoneNumber: "   " });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.body.phoneNumber).toBeNull();
      expect(r.data.body.city).toBeUndefined();
    }
  });

  it("does not allow an empty name", () => {
    expect(parse({ firstName: "  " }).success).toBe(false);
  });
});

describe("admin customer list", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.groupBy.mockResolvedValue([
      {
        customerEmail: "buyer@example.com",
        _count: { _all: 2 },
        _sum: { totalAmount: 40 },
        _max: { createdAt: new Date("2026-12-01T00:00:00Z") },
      },
    ]);
    db.order.findMany.mockResolvedValue([{ customerEmail: "buyer@example.com", customerName: "Guest Buyer", phone: "555" }]);
    db.user.findMany.mockResolvedValue([
      { email: "new@example.com", firstName: "Nina", lastName: "New", phoneNumber: null, createdAt: new Date("2026-12-05T00:00:00Z"), mailingListOptIn: true },
      { email: "buyer@example.com", firstName: "Bea", lastName: "Buyer", phoneNumber: null, createdAt: new Date("2026-11-01T00:00:00Z"), mailingListOptIn: false },
    ]);
    db.mailingListSubscriber.findMany.mockResolvedValue([{ email: "buyer@example.com" }]);
  });

  it("lists buyers and account holders together, one row per email", async () => {
    const { data, meta } = await OrderAdminService.getCustomers({}, { page: 1, limit: 10 });
    expect(meta.total).toBe(2);
    expect(data.map((r) => r.email)).toEqual(["new@example.com", "buyer@example.com"]); // newest activity first

    const nina = data[0];
    expect(nina).toMatchObject({ hasAccount: true, orders: 0, totalSpent: 0, lastOrderAt: null, mailingList: true });

    const buyer = data[1];
    expect(buyer).toMatchObject({ hasAccount: true, orders: 2, totalSpent: 40, mailingList: true, phone: "555" });
  });

  it("marks a buyer without an account as a guest", async () => {
    db.user.findMany.mockResolvedValue([]);
    const { data } = await OrderAdminService.getCustomers({}, { page: 1, limit: 10 });
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ email: "buyer@example.com", hasAccount: false, name: "Guest Buyer" });
  });

  it("pages the merged list", async () => {
    const page2 = await OrderAdminService.getCustomers({}, { page: 2, limit: 1 });
    expect(page2.meta.total).toBe(2);
    expect(page2.data.map((r) => r.email)).toEqual(["buyer@example.com"]);
  });

  it("exports the new columns", async () => {
    const csv = await OrderAdminService.exportCustomersCsv();
    expect(csv).toContain('"Has account"');
    expect(csv).toContain('"Mailing list"');
    expect(csv).toContain('"new@example.com"');
  });
});

describe("my orders", () => {
  it("only ever asks for the signed-in account's own paid orders", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    (prisma as unknown as { order: { findMany: unknown } }).order.findMany = findMany;
    await OrderService.getMyOrders("user_1");

    const args = findMany.mock.calls[0][0];
    expect(args.where.userId).toBe("user_1");
    expect(args.where.customerEmail).toBeUndefined(); // never matched on email
    expect(args.where.status.in).not.toContain("PENDING");
    expect(args.select.items).toBeDefined();
    expect(JSON.stringify(args.select)).not.toMatch(/deliveryLink|downloadUrl|link/i);
  });
});
