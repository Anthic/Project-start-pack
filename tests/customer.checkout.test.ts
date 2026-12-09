import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "../src/shared/prisma";
import { OrderValidation } from "../src/app/modules/Order/order.validation";
import { authValidation } from "../src/app/modules/Auth/auth.validation";
import {
  buyerOrderFields,
  recordBuyerExtras,
} from "../src/app/modules/Order/order.buyer";

vi.mock("../src/shared/prisma", () => ({
  default: {
    mailingListSubscriber: { upsert: vi.fn() },
    user: { update: vi.fn() },
  },
}));

const base = {
  customerEmail: "Buyer@Example.com",
  firstName: "Jane",
  lastName: "Doe",
  items: [{ catalogItemId: "item_1", quantity: 1 }],
};

describe("checkout form validation", () => {
  const parse = (body: unknown) =>
    OrderValidation.createCheckoutSessionZodSchema.safeParse({ body });

  it("accepts a guest with only the required fields and lower-cases the email", () => {
    const r = parse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.body.customerEmail).toBe("buyer@example.com");
      expect(r.data.body.mailingListOptIn).toBe(false);
    }
  });

  it("requires a first and a last name", () => {
    expect(parse({ ...base, firstName: "  " }).success).toBe(false);
    expect(parse({ ...base, lastName: undefined }).success).toBe(false);
  });

  it("treats an empty optional box as not given", () => {
    const r = parse({ ...base, phone: "", city: " ", comment: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.body.phone).toBeUndefined();
      expect(r.data.body.city).toBeUndefined();
      expect(r.data.body.comment).toBeUndefined();
    }
  });
});

describe("customer sign-up validation", () => {
  const parse = (body: unknown) =>
    authValidation.registerValidationSchema.safeParse({ body });
  const good = { firstName: "Jane", lastName: "Doe", email: "J@X.com", password: "abcdefgh" };

  it("has no rule on the password except its length", () => {
    expect(parse(good).success).toBe(true);
    expect(parse({ ...good, password: "aaaaaaaa" }).success).toBe(true);
    expect(parse({ ...good, password: "short" }).success).toBe(false);
  });

  it("cannot be used to ask for the admin role", () => {
    const r = parse({ ...good, role: "ADMIN" });
    expect(r.success).toBe(true);
    if (r.success) expect("role" in r.data.body).toBe(false);
  });
});

describe("buyerOrderFields", () => {
  it("builds customerName from the two name fields", () => {
    const f = buyerOrderFields({ ...base, customerEmail: "a@b.com" });
    expect(f.customerName).toBe("Jane Doe");
    expect(f.phone).toBeNull();
    expect(f.mailingListOptIn).toBe(false);
  });
});

describe("recordBuyerExtras", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does nothing for a guest who did not opt in", async () => {
    await recordBuyerExtras({ ...base, customerEmail: "a@b.com" });
    expect(prisma.mailingListSubscriber.upsert).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("adds an opted-in buyer to the mailing list once", async () => {
    await recordBuyerExtras({ ...base, customerEmail: "a@b.com", mailingListOptIn: true });
    expect(prisma.mailingListSubscriber.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: "a@b.com" }, update: {} })
    );
  });

  it("saves the billing details on a signed-in customer's account", async () => {
    await recordBuyerExtras({ ...base, customerEmail: "a@b.com", city: "Austin" }, "user_1");
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "user_1" },
        data: expect.objectContaining({ city: "Austin", firstName: "Jane" }),
      })
    );
  });

  it("never lets a failure here break the checkout", async () => {
    (prisma.mailingListSubscriber.upsert as any).mockRejectedValue(new Error("db down"));
    await expect(
      recordBuyerExtras({ ...base, customerEmail: "a@b.com", mailingListOptIn: true })
    ).resolves.toBeUndefined();
  });
});
