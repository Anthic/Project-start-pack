import { OrderEventType, Prisma } from "@prisma/client";

type Client = Prisma.TransactionClient;

/** Writes one line of an order's timeline. actorId is null when the system did it. */
export const recordOrderEvent = (
  client: Client,
  orderId: string,
  type: OrderEventType,
  actorId?: string | null,
  meta?: Prisma.InputJsonValue
) =>
  client.orderEvent.create({
    data: { orderId, type, actorId: actorId ?? null, meta },
  });
