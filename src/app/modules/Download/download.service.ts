import { OrderStatus, Prisma } from "@prisma/client";
import crypto from "crypto";
import ApiError from "../../../errors/ApiErrors";
import httpStatus from "http-status";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";

const TOKEN_TTL_HOURS = Number(process.env.DOWNLOAD_TOKEN_TTL_HOURS) || 72;
const MAX_DOWNLOADS = Number(process.env.DOWNLOAD_MAX_COUNT) || 5;
const hashToken = (rawToken: string) =>
  crypto.createHash("sha256").update(rawToken).digest("hex");

const createTokensForOrderItems = async (
  tx: Prisma.TransactionClient,
  orderId: string,
  orderItemIds: string[]
): Promise<Map<string, string>> => {
  const rawTokens = new Map<string, string>();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_HOURS * 60 * 60 * 1000);

  for (const orderItemId of orderItemIds) {
    const rawToken = crypto.randomBytes(32).toString("hex");

    await tx.downloadToken.create({
      data: {
        orderId,
        orderItemId,
        tokenHash: hashToken(rawToken),
        expiresAt,
        downloadsLeft: MAX_DOWNLOADS,
      },
    });
    rawTokens.set(orderItemId, rawToken);
  }
  return rawTokens;
};

const redeemDownloadToken = async (rawToken: string): Promise<string> => {
  if (!/^[a-f0-9]{64}$/.test(rawToken)) {
    throw new ApiError(httpStatus.NOT_FOUND, "Invalid download link");
  }

  const tokenHash = hashToken(rawToken);
  const claimed = await prisma.downloadToken.updateMany({
    where: {
      tokenHash,
      expiresAt: { gt: new Date() },
      downloadsLeft: { gt: 0 },
      order: { status: { in: [OrderStatus.PAID, OrderStatus.FULFILLED] } },
    },
    data: { downloadsLeft: { decrement: 1 } },
  });
  if (claimed.count === 0) {
    throw new ApiError(
      httpStatus.GONE,
      "This download link is invalid, expired, or has no downloads left"
    );
  }

  const token = await prisma.downloadToken.findUnique({
    where: { tokenHash },
    include: { orderItem: { select: { deliveryUrl: true } } },
  });

  const deliveryUrl = token?.orderItem?.deliveryUrl;

  if (!deliveryUrl) {
    await prisma.downloadToken.updateMany({
      where: { tokenHash },
      data: { downloadsLeft: { increment: 1 } },
    });
    logger.error(`Download token has no delivery URL: order=${token?.orderId}`);
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Download is not available right now"
    );
  }

  return deliveryUrl;
};

export const DownloadService = {
  createTokensForOrderItems,
  redeemDownloadToken,
};
