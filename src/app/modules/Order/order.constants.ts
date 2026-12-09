import { OrderStatus } from "@prisma/client";

// Provider e taka kete gele order ei state gula theke PAID hote parbe
export const PAYABLE_STATES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.PROCESSING,
  OrderStatus.FAILED,
  OrderStatus.EXPIRED,
];