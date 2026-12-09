import { CatalogItem } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";
import { toCents } from "../../../utils/money";
import { getEffectivePrice } from "../CatalogItem/catalogItem.utils";
import { ICheckoutItemInput } from "./order.interface";

export interface IPricedCartLine {
  catalogItem: CatalogItem;
  quantity: number;
  unitPrice: number;
  unitCents: number;
}

export interface IOrderItemSnapshot {
  catalogItemId: string;
  itemTitle: string;
  itemNumber: string | null;
  unitPrice: number;
  quantity: number;
  deliveryUrl: string | null;
}

export interface IPricedCart {
  lines: IPricedCartLine[];
  totalCents: number;
  orderItemsData: IOrderItemSnapshot[];
}

/**
 * Turns the cart sent by the browser into priced lines, using only what is in the
 * database. The browser sends item ids (or slugs) and quantities; names, numbers
 * and prices never come from it. Stripe and PayPal checkout both go through here,
 * so a sale price is applied the same way on both.
 */
export const priceCart = async (
  items: ICheckoutItemInput[]
): Promise<IPricedCart> => {
  const requestedKeys = Array.from(
    new Set(items.map((item) => item.catalogItemId))
  );

  const dbItems = await prisma.catalogItem.findMany({
    where: {
      isPublished: true,
      OR: [{ id: { in: requestedKeys } }, { slug: { in: requestedKeys } }],
    },
  });

  // A cart line may reference an item by slug or by id; id wins if both exist.
  const byKey = new Map<string, CatalogItem>();
  for (const dbItem of dbItems) byKey.set(dbItem.slug, dbItem);
  for (const dbItem of dbItems) byKey.set(dbItem.id, dbItem);

  const missingKeys = requestedKeys.filter((key) => !byKey.has(key));
  if (missingKeys.length > 0) {
    logger.warn("Checkout rejected: unknown or unpublished catalog items", {
      missingKeys,
    });
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "One or more items in your cart are no longer available. Please remove them and try again."
    );
  }

  // Merge lines that point at the same item (same id twice, or id + slug).
  const quantityByItemId = new Map<string, number>();
  for (const item of items) {
    const dbItem = byKey.get(item.catalogItemId) as CatalogItem;
    quantityByItemId.set(
      dbItem.id,
      (quantityByItemId.get(dbItem.id) || 0) + item.quantity
    );
  }

  let totalCents = 0;
  const lines: IPricedCartLine[] = [];

  for (const [itemId, quantity] of quantityByItemId) {
    const catalogItem = byKey.get(itemId) as CatalogItem;
    const unitPrice = getEffectivePrice(catalogItem);

    if (unitPrice === null || unitPrice <= 0) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Item "${catalogItem.title}" cannot be purchased right now`
      );
    }

    const unitCents = toCents(unitPrice);
    totalCents += unitCents * quantity;
    lines.push({ catalogItem, quantity, unitPrice, unitCents });
  }

  // Snapshot stored on the order: later edits to the catalog never change a past order.
  const orderItemsData: IOrderItemSnapshot[] = lines.map(
    ({ catalogItem, quantity, unitPrice }) => ({
      catalogItemId: catalogItem.id,
      itemTitle: catalogItem.title,
      itemNumber: catalogItem.itemNumber,
      unitPrice,
      quantity,
      deliveryUrl: catalogItem.buyUrl || null,
    })
  );

  return { lines, totalCents, orderItemsData };
};

/** "401 Bringing Your Fabulous Future Here and Now" — the name shown on the payment page. */
export const displayNameWithNumber = (item: {
  itemNumber: string | null;
  title: string;
}) => (item.itemNumber ? `${item.itemNumber} ${item.title}` : item.title);
