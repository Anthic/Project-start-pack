import httpStatus from "http-status";
import { Prisma } from "@prisma/client";
import prisma from "../../../shared/prisma";
import ApiError from "../../../errors/ApiErrors";
import logger from "../../../utils/logger";
import { csvCell } from "../../../utils/csv";
import { sendMail } from "../../../emails/sendMail";
import {
  freeGiftSubject,
  freeGiftTemplate,
  freeGiftText,
} from "../../../helpers/email/freeGift.template";

// ASSUMPTION: the client's existing free gift page. Set FREE_GIFT_URL to change it.
const DEFAULT_GIFT_URL = "https://galexisspirit.com/downloads/freegift.html";
// A claim older than this is a crashed send, so it can be taken again.
const CLAIM_TIMEOUT_MS = 5 * 60 * 1000;

const giftUrl = () => {
  const url = (process.env.FREE_GIFT_URL || "").trim();
  return /^https?:\/\//i.test(url) ? url : DEFAULT_GIFT_URL;
};

interface ISignup {
  firstName: string;
  lastName: string;
  email: string;
}

/**
 * The same email twice is not an error and does not reveal that it was already there.
 * An existing row is left as it is, so signing up again never resets "sent".
 */
const signup = async (input: ISignup) => {
  // The sign-up page says people agree to the mailing list, so they join it in the same step.
  // Both writes are idempotent, and an existing subscriber keeps their current details.
  await prisma.$transaction([
    prisma.freeGiftSignup.upsert({
      where: { email: input.email },
      create: input,
      update: {},
    }),
    prisma.mailingListSubscriber.upsert({
      where: { email: input.email },
      create: { email: input.email, firstName: input.firstName, lastName: input.lastName, source: "free-gift" },
      update: {},
    }),
  ]);
};

const statusCondition = (status: "all" | "pending" | "sent"): Prisma.FreeGiftSignupWhereInput =>
  status === "pending" ? { sentAt: null } : status === "sent" ? { sentAt: { not: null } } : {};

const EXPORT_LIMIT = 50000;

/** Everyone on the list (or just those waiting / already sent) as CSV. */
const exportCsv = async (status: "all" | "pending" | "sent") => {
  const rows = await prisma.freeGiftSignup.findMany({
    where: statusCondition(status),
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: EXPORT_LIMIT,
    select: { email: true, firstName: true, lastName: true, createdAt: true, sentAt: true, sentByEmail: true },
  });
  const lines = [["Email", "First name", "Last name", "Signed up", "Gift sent", "Sent by"].map(csvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.email,
        r.firstName,
        r.lastName,
        r.createdAt.toISOString(),
        r.sentAt ? r.sentAt.toISOString() : "",
        r.sentByEmail ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
};

const getAdminList = async (
  filter: { status: "all" | "pending" | "sent"; searchTerm?: string },
  pagination: { page: number; limit: number }
) => {
  const conditions: Prisma.FreeGiftSignupWhereInput[] = [statusCondition(filter.status)];
  if (filter.searchTerm) {
    conditions.push({
      OR: [
        { email: { contains: filter.searchTerm, mode: "insensitive" } },
        { firstName: { contains: filter.searchTerm, mode: "insensitive" } },
        { lastName: { contains: filter.searchTerm, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.FreeGiftSignupWhereInput = { AND: conditions };

  const [rows, total] = await Promise.all([
    prisma.freeGiftSignup.findMany({
      where,
      // Oldest waiting first, so nobody is forgotten at the bottom.
      orderBy: [{ createdAt: filter.status === "sent" ? "desc" : "asc" }, { id: "asc" }],
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        createdAt: true,
        sentAt: true,
        sentByEmail: true,
        sendAttempts: true,
        lastError: true,
      },
    }),
    prisma.freeGiftSignup.count({ where }),
  ]);

  return {
    data: rows,
    meta: { page: pagination.page, limit: pagination.limit, total },
  };
};

const getSummary = async () => {
  const [pending, sent] = await Promise.all([
    prisma.freeGiftSignup.count({ where: { sentAt: null } }),
    prisma.freeGiftSignup.count({ where: { sentAt: { not: null } } }),
  ]);
  return { pending, sent, total: pending + sent };
};

export interface ISendResult {
  id: string;
  ok: boolean;
  message?: string;
}

const shortError = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** Sends the gift email to one person and marks them as sent only if the email went out. */
const sendOne = async (id: string, adminEmail: string): Promise<ISendResult> => {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - CLAIM_TIMEOUT_MS);

  // Claim the row first: of two clicks at the same moment, only one gets count 1.
  const claim = await prisma.freeGiftSignup.updateMany({
    where: {
      id,
      sentAt: null,
      OR: [{ sendingAt: null }, { sendingAt: { lt: staleBefore } }],
    },
    data: { sendingAt: now, sendAttempts: { increment: 1 } },
  });

  if (claim.count === 0) {
    const row = await prisma.freeGiftSignup.findUnique({ where: { id }, select: { sentAt: true } });
    if (!row) return { id, ok: false, message: "Not found" };
    if (row.sentAt) return { id, ok: false, message: "Already sent" };
    return { id, ok: false, message: "A send is already in progress" };
  }

  const person = await prisma.freeGiftSignup.findUniqueOrThrow({
    where: { id },
    select: { email: true, firstName: true },
  });

  try {
    const url = giftUrl();
    await sendMail({
      to: person.email,
      subject: freeGiftSubject,
      html: freeGiftTemplate(person.firstName, url),
      text: freeGiftText(person.firstName, url),
    });
  } catch (error) {
    logger.error(`Free gift email failed for signup ${id}: ${shortError(error)}`);
    await prisma.freeGiftSignup.update({
      where: { id },
      data: { sendingAt: null, lastError: shortError(error) },
    });
    return { id, ok: false, message: "The email could not be sent. Try again." };
  }

  await prisma.freeGiftSignup.update({
    where: { id },
    data: { sentAt: new Date(), sentByEmail: adminEmail, sendingAt: null, lastError: null },
  });
  logger.info(`Free gift email sent for signup ${id} by ${adminEmail}`);
  return { id, ok: true };
};

const sendMany = async (ids: string[], adminEmail: string) => {
  const unique = Array.from(new Set(ids));
  const results: ISendResult[] = [];
  // One by one: keeps the mail server happy and a failure never stops the rest.
  for (const id of unique) results.push(await sendOne(id, adminEmail));
  return results;
};

const sendSingle = async (id: string, adminEmail: string) => {
  const result = await sendOne(id, adminEmail);
  if (!result.ok) {
    const code = result.message === "Not found" ? httpStatus.NOT_FOUND : httpStatus.CONFLICT;
    throw new ApiError(
      result.message?.startsWith("The email") ? httpStatus.BAD_GATEWAY : code,
      result.message || "Could not send"
    );
  }
  return result;
};

export const FreeGiftService = { signup, exportCsv, getAdminList, getSummary, sendSingle, sendMany };
