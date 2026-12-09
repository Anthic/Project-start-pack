import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";
import { ICreateCheckoutSessionPayload } from "./order.interface";

/** Buyer columns written on the order. customerName stays "First Last" for the admin screens and emails. */
export const buyerOrderFields = (payload: ICreateCheckoutSessionPayload) => {
  const customerName =
    [payload.firstName, payload.lastName].filter(Boolean).join(" ").trim() ||
    payload.customerName ||
    null;
  return {
    customerEmail: payload.customerEmail,
    customerName,
    firstName: payload.firstName || null,
    lastName: payload.lastName || null,
    phone: payload.phone || null,
    country: payload.country || null,
    city: payload.city || null,
    state: payload.state || null,
    postalCode: payload.postalCode || null,
    comment: payload.comment || null,
    mailingListOptIn: payload.mailingListOptIn === true,
  };
};

/**
 * Things that follow a new order but must never block it: add the buyer to the mailing list when
 * they ticked the box, and remember the billing details on a signed-in customer's account so the
 * next checkout form is filled for them. A failure here is logged and ignored.
 */
export const recordBuyerExtras = async (
  payload: ICreateCheckoutSessionPayload,
  userId?: string
): Promise<void> => {
  try {
    if (payload.mailingListOptIn === true) {
      await prisma.mailingListSubscriber.upsert({
        where: { email: payload.customerEmail },
        create: {
          email: payload.customerEmail,
          firstName: payload.firstName || null,
          lastName: payload.lastName || null,
          source: "checkout",
        },
        update: {},
      });
    }

    if (userId) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          ...(payload.firstName ? { firstName: payload.firstName } : {}),
          lastName: payload.lastName || null,
          phoneNumber: payload.phone || null,
          country: payload.country || null,
          city: payload.city || null,
          state: payload.state || null,
          postalCode: payload.postalCode || null,
          mailingListOptIn: payload.mailingListOptIn === true,
        },
      });
    }
  } catch (err) {
    logger.error("Could not save buyer details after checkout", err);
  }
};
