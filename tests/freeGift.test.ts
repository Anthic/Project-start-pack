import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "../src/shared/prisma";
import { FreeGiftValidation } from "../src/app/modules/FreeGift/freeGift.validation";
import { FreeGiftService } from "../src/app/modules/FreeGift/freeGift.service";
import { sendMail } from "../src/emails/sendMail";

vi.mock("../src/shared/prisma", () => ({
  default: {
    freeGiftSignup: {
      upsert: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    mailingListSubscriber: { upsert: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
  },
}));
vi.mock("../src/emails/sendMail", () => ({ sendMail: vi.fn() }));

const db = (prisma as unknown as { freeGiftSignup: Record<string, ReturnType<typeof vi.fn>> }).freeGiftSignup;
const mail = sendMail as unknown as ReturnType<typeof vi.fn>;

describe("free gift sign-up validation", () => {
  const parse = (body: unknown) => FreeGiftValidation.signupValidationSchema.safeParse({ body });

  it("lower-cases and trims the email and drops unknown fields", () => {
    const r = parse({ firstName: " Jane ", lastName: "Doe", email: "  Jane@Example.COM ", sentAt: "2020-01-01" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.body).toEqual({ firstName: "Jane", lastName: "Doe", email: "jane@example.com" });
    }
  });

  it("rejects a missing name or a bad email", () => {
    expect(parse({ firstName: " ", lastName: "Doe", email: "a@b.com" }).success).toBe(false);
    expect(parse({ firstName: "A", lastName: "", email: "a@b.com" }).success).toBe(false);
    expect(parse({ firstName: "A", lastName: "B", email: "nope" }).success).toBe(false);
  });

  it("limits a bulk send to 25 people", () => {
    const ids = Array.from({ length: 26 }, (_, i) => `id${i}`);
    expect(FreeGiftValidation.bulkSendValidationSchema.safeParse({ body: { ids } }).success).toBe(false);
    expect(FreeGiftValidation.bulkSendValidationSchema.safeParse({ body: { ids: [] } }).success).toBe(false);
    expect(FreeGiftValidation.bulkSendValidationSchema.safeParse({ body: { ids: ["a"] } }).success).toBe(true);
  });
});

describe("free gift service", () => {
  beforeEach(() => vi.clearAllMocks());

  it("signing up twice never changes an existing row", async () => {
    db.upsert.mockResolvedValue({});
    await FreeGiftService.signup({ firstName: "A", lastName: "B", email: "a@b.com" });
    expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "a@b.com" }, update: {} }));
  });

  it("also adds the person to the mailing list without overwriting an existing subscriber", async () => {
    const list = (prisma as unknown as { mailingListSubscriber: { upsert: ReturnType<typeof vi.fn> } }).mailingListSubscriber;
    db.upsert.mockResolvedValue({});
    await FreeGiftService.signup({ firstName: "A", lastName: "B", email: "a@b.com" });
    expect(list.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "a@b.com" },
        update: {},
        create: expect.objectContaining({ email: "a@b.com", source: "free-gift" }),
      })
    );
  });

  it("exports a CSV with a header, defusing spreadsheet formulas", async () => {
    db.findMany.mockResolvedValue([
      { email: "a@b.com", firstName: "=cmd", lastName: 'O"Neil', createdAt: new Date("2026-12-01T00:00:00Z"), sentAt: null, sentByEmail: null },
    ]);
    const csv = await FreeGiftService.exportCsv("all");
    const [header, row] = csv.replace("\uFEFF", "").trim().split("\r\n");
    expect(header).toBe('"Email","First name","Last name","Signed up","Gift sent","Sent by"');
    expect(row).toContain("\"'=cmd\"");
    expect(row).toContain('"O""Neil"');
  });

  it("marks a person as sent only after the email went out", async () => {
    db.updateMany.mockResolvedValue({ count: 1 });
    db.findUniqueOrThrow.mockResolvedValue({ email: "a@b.com", firstName: "Ann" });
    db.update.mockResolvedValue({});
    mail.mockResolvedValue(undefined);

    const results = await FreeGiftService.sendMany(["x1"], "admin@x.com");

    expect(results).toEqual([{ id: "x1", ok: true }]);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0].to).toBe("a@b.com");
    expect(db.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sentByEmail: "admin@x.com", sendingAt: null }) })
    );
  });

  it("leaves a person as not sent when the email fails", async () => {
    db.updateMany.mockResolvedValue({ count: 1 });
    db.findUniqueOrThrow.mockResolvedValue({ email: "a@b.com", firstName: "Ann" });
    db.update.mockResolvedValue({});
    mail.mockRejectedValue(new Error("smtp down"));

    const [r] = await FreeGiftService.sendMany(["x1"], "admin@x.com");

    expect(r.ok).toBe(false);
    const data = db.update.mock.calls[0][0].data;
    expect(data.sentAt).toBeUndefined();
    expect(data.lastError).toContain("smtp down");
  });

  it("does not send twice when the person was already claimed or sent", async () => {
    db.updateMany.mockResolvedValue({ count: 0 });
    db.findUnique.mockResolvedValue({ sentAt: new Date() });

    const [r] = await FreeGiftService.sendMany(["x1", "x1"], "admin@x.com");

    expect(r).toEqual({ id: "x1", ok: false, message: "Already sent" });
    expect(mail).not.toHaveBeenCalled();
  });
});
