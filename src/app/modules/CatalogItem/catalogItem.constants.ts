import { Prisma } from "@prisma/client";

const categorySummarySelect = {
  id: true,
  name: true,
  slug: true,
  subdivision: true,
} satisfies Prisma.CategorySelect;

/**
 * Fields the public shop is allowed to see. This is an allowlist on purpose:
 * `buyUrl` (the paid delivery link) and `isPublished` are never part of it, and a
 * column added to the model later stays private until it is listed here.
 */
export const PUBLIC_CATALOG_ITEM_SELECT = {
  id: true,
  categoryId: true,
  itemNumber: true,
  title: true,
  slug: true,
  mediaType: true,
  subtitle: true,
  description: true,
  imageUrl: true,
  price: true,
  isOnSale: true,
  salePrice: true,
  length: true,
  displayOrder: true,
  category: { select: categorySummarySelect },
} satisfies Prisma.CatalogItemSelect;

/** Admin sees every column, including the delivery link and the publish flag. */
export const ADMIN_CATALOG_ITEM_INCLUDE = {
  category: { select: categorySummarySelect },
} satisfies Prisma.CatalogItemInclude;

export const CATALOG_DEFAULT_PAGE_SIZE = 20;
export const CATALOG_MAX_PAGE_SIZE = 100;
