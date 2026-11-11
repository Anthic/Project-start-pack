import { OrderStatus, Prisma } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";

export interface IAdminOrderFilter {
  status?: OrderStatus;
  searchTerm?: string;
}

// What the admin needs to email the buyer their links: who bought, which item numbers,
// and the delivery link stored on each line at purchase time.
const ADMIN_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  customerEmail: true,
  customerName: true,
  totalAmount: true,
  currency: true,
  provider: true,
  paidAt: true,
  createdAt: true,
  updatedAt: true,
  items: {
    select: {
      id: true,
      itemNumber: true,
      itemTitle: true,
      quantity: true,
      unitPrice: true,
      deliveryUrl: true,
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.OrderSelect;

const getOrders = async (
  filter: IAdminOrderFilter,
  pagination: { page: number; limit: number }
) => {
  const conditions: Prisma.OrderWhereInput[] = [];

  if (filter.status) {
    conditions.push({ status: filter.status });
  }

  if (filter.searchTerm) {
    const search: Prisma.OrderWhereInput[] = [
      { customerEmail: { contains: filter.searchTerm, mode: "insensitive" } },
      { customerName: { contains: filter.searchTerm, mode: "insensitive" } },
    ];
    // "10,001" or "10001" also finds the order by its number.
    const asNumber = Number(filter.searchTerm.replace(/,/g, ""));
    if (Number.isInteger(asNumber) && asNumber > 0 && asNumber < 2147483647) {
      search.push({ orderNumber: asNumber });
    }
    conditions.push({ OR: search });
  }

  const where: Prisma.OrderWhereInput =
    conditions.length > 0 ? { AND: conditions } : {};
  const { page, limit } = pagination;

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      select: ADMIN_ORDER_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.order.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: orders };
};

const getOrderById = async (orderId: string) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: ADMIN_ORDER_SELECT,
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, "Order not found");
  }

  return order;
};

/**
 * Moves an order between PAID ("links not sent yet") and FULFILLED ("links sent").
 * The status only changes if the order is still in the expected state, so two
 * admins clicking at once, or a double click, cannot corrupt it; repeating the
 * same action is a no-op. Every real change is written to the audit log.
 */
const changeDeliveryState = async (
  orderId: string,
  adminUserId: string,
  from: OrderStatus,
  to: OrderStatus,
  auditAction: string
) => {
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: { id: orderId, status: from },
      data: { status: to },
    });

    if (updated.count === 1) {
      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          action: auditAction,
          details: `order=${orderId}`,
        },
      });
      return true;
    }
    return false;
  });

  const order = await getOrderById(orderId);

  if (!changed && order.status !== to) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `This order is ${order.status} and cannot be changed to ${to}`
    );
  }

  if (changed) {
    logger.info(`Order ${orderId} ${from} -> ${to} by admin ${adminUserId}`);
  }

  return order;
};

const markLinksSent = (orderId: string, adminUserId: string) =>
  changeDeliveryState(
    orderId,
    adminUserId,
    OrderStatus.PAID,
    OrderStatus.FULFILLED,
    "ORDER_LINKS_SENT"
  );

/** Undo for a mis-click. */
const markLinksNotSent = (orderId: string, adminUserId: string) =>
  changeDeliveryState(
    orderId,
    adminUserId,
    OrderStatus.FULFILLED,
    OrderStatus.PAID,
    "ORDER_LINKS_SENT_UNDONE"
  );

export const OrderAdminService = {
  getOrders,
  getOrderById,
  markLinksSent,
  markLinksNotSent,
};
