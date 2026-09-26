import httpStatus from "http-status";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";
import prisma from "../../shared/prisma";
import logger from "../../utils/logger";
import stripe from "./stripe";

/**
 * Lazy / On-Demand Stripe Customer Resolver:
 * Ensures a user has a Stripe Customer ID.
 * - If already exists in DB, returns it immediately (0 external latency).
 * - If not, creates the customer in Stripe on-demand, links it in DB atomically, and returns it.
 */
export const getOrCreateStripeCustomer = async (userId: string): Promise<string> => {
  if (!config.stripe.stripe_secret_key) {
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Stripe is not configured on this server. Please set STRIPE_SECRET_KEY in your environment."
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      stripeCustomerId: true,
    },
  });

  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, "User not found");
  }

  // 1. Fast path: return existing customer ID
  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  // 2. On-demand path: create customer in Stripe
  try {
    const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ");
    const customer = await stripe.customers.create({
      email: user.email,
      name: fullName || undefined,
      metadata: {
        userId: user.id,
        email: user.email,
      },
    });

    // 3. Persist customer ID to user record
    await prisma.user.update({
      where: { id: user.id },
      data: { stripeCustomerId: customer.id },
    });

    logger.info(`Stripe customer created on-demand for user ${user.id}: ${customer.id}`);
    return customer.id;
  } catch (err: any) {
    logger.error(`Failed to create Stripe customer on-demand for user ${user.id}:`, err);
    throw new ApiError(
      httpStatus.BAD_GATEWAY,
      `Stripe customer creation failed: ${err.message}`
    );
  }
};
