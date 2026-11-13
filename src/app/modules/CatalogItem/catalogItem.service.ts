import { CatalogItem, Prisma } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import { deleteFromS3ByUrl } from "../../../helpers/s3Bucket/fileDeleteFromS3";
import { fileUploadToS3 } from "../../../helpers/s3Bucket/fileUploadToS3";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";
import {
  ADMIN_CATALOG_ITEM_INCLUDE,
  PUBLIC_CATALOG_ITEM_SELECT,
} from "./catalogItem.constants";
import {
  IAdminCatalogItemFilterRequest,
  ICatalogItemFilterRequest,
  ICatalogPagination,
  ICreateCatalogItemPayload,
  IUpdateCatalogItemPayload,
} from "./catalogItem.interface";
import { getEffectivePrice } from "./catalogItem.utils";

const generateSlug = (text: string): string => {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

// Stable order so pages never repeat or skip an item: admin-chosen order first,
// then the item number, then the id as a final tie-breaker.
const LIST_ORDER: Prisma.CatalogItemOrderByWithRelationInput[] = [
  { displayOrder: "asc" },
  { itemNumber: { sort: "asc", nulls: "last" } },
  { id: "asc" },
];

const buildWhere = (
  filters: ICatalogItemFilterRequest
): Prisma.CatalogItemWhereInput[] => {
  const { searchTerm, categoryId, categorySlug, mediaType } = filters;
  const conditions: Prisma.CatalogItemWhereInput[] = [];

  if (categoryId) {
    conditions.push({ categoryId });
  }

  if (categorySlug) {
    conditions.push({ category: { slug: categorySlug } });
  }

  if (mediaType) {
    conditions.push({ mediaType });
  }

  if (searchTerm) {
    conditions.push({
      OR: [
        { title: { contains: searchTerm, mode: "insensitive" } },
        { subtitle: { contains: searchTerm, mode: "insensitive" } },
        { itemNumber: { contains: searchTerm, mode: "insensitive" } },
        { description: { contains: searchTerm, mode: "insensitive" } },
      ],
    });
  }

  return conditions;
};

/** Public shop list: published items only, never the delivery link. */
const getPublicCatalogItems = async (
  filters: ICatalogItemFilterRequest,
  pagination: ICatalogPagination
) => {
  const where: Prisma.CatalogItemWhereInput = {
    AND: [{ isPublished: true }, ...buildWhere(filters)],
  };
  const { page, limit } = pagination;

  const [items, total] = await Promise.all([
    prisma.catalogItem.findMany({
      where,
      select: PUBLIC_CATALOG_ITEM_SELECT,
      orderBy: LIST_ORDER,
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.catalogItem.count({ where }),
  ]);

  return {
    meta: { page, limit, total },
    data: items.map((item) => ({
      ...item,
      effectivePrice: getEffectivePrice(item),
    })),
  };
};

/** Public single item by id or slug. An unpublished item answers 404, like a missing one. */
const getPublicCatalogItem = async (identifier: string) => {
  const item = await prisma.catalogItem.findFirst({
    where: {
      isPublished: true,
      OR: [{ id: identifier }, { slug: identifier }],
    },
    select: PUBLIC_CATALOG_ITEM_SELECT,
  });

  if (!item) {
    throw new ApiError(httpStatus.NOT_FOUND, "Catalog item not found");
  }

  return { ...item, effectivePrice: getEffectivePrice(item) };
};

/** Admin list: every item (published or not) with all columns. */
const getAdminCatalogItems = async (
  filters: IAdminCatalogItemFilterRequest,
  pagination: ICatalogPagination
) => {
  const conditions = buildWhere(filters);
  if (typeof filters.isPublished === "boolean") {
    conditions.push({ isPublished: filters.isPublished });
  }
  const where: Prisma.CatalogItemWhereInput =
    conditions.length > 0 ? { AND: conditions } : {};
  const { page, limit } = pagination;

  const [items, total] = await Promise.all([
    prisma.catalogItem.findMany({
      where,
      include: ADMIN_CATALOG_ITEM_INCLUDE,
      // Same category order as the shop, so the first dashboard page matches the first shop category.
      orderBy: [{ category: { displayOrder: "asc" } }, ...LIST_ORDER],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.catalogItem.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: items };
};

const getAdminCatalogItem = async (id: string) => {
  const item = await prisma.catalogItem.findUnique({
    where: { id },
    include: ADMIN_CATALOG_ITEM_INCLUDE,
  });

  if (!item) {
    throw new ApiError(httpStatus.NOT_FOUND, "Catalog item not found");
  }

  return item;
};

// The database enforces the same rule with a CHECK constraint; this gives the admin a clear message first.
const assertSalePricing = (item: {
  price: number | null;
  isOnSale: boolean;
  salePrice: number | null;
}) => {
  if (!item.isOnSale) return;

  if (item.price === null || item.salePrice === null) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "An item on sale needs both a regular price and a sale price"
    );
  }

  if (item.salePrice >= item.price) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "Sale price must be lower than the regular price"
    );
  }
};

const assertItemNumberIsFree = async (itemNumber: string, exceptId?: string) => {
  const existing = await prisma.catalogItem.findUnique({
    where: { itemNumber },
    select: { id: true, title: true },
  });

  if (existing && existing.id !== exceptId) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `Item number ${itemNumber} is already used by "${existing.title}"`
    );
  }
};

const assertCategoryExists = async (categoryId: string) => {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });

  if (!category) {
    throw new ApiError(httpStatus.NOT_FOUND, "Target category not found");
  }
};

const createCatalogItem = async (
  payload: ICreateCatalogItemPayload,
  file?: Express.Multer.File
): Promise<CatalogItem> => {
  await assertCategoryExists(payload.categoryId);

  const price = payload.price ?? null;
  const isOnSale = payload.isOnSale ?? false;
  const salePrice = payload.salePrice ?? null;
  assertSalePricing({ price, isOnSale, salePrice });

  const itemNumber = payload.itemNumber ?? null;
  if (itemNumber) {
    await assertItemNumberIsFree(itemNumber);
  }

  let slug = payload.slug ? generateSlug(payload.slug) : generateSlug(payload.title);

  // Check unique slug (avoid collision)
  const existingItem = await prisma.catalogItem.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (existingItem) {
    slug = `${slug}-${Date.now()}`;
  }

  let imageUrl: string | undefined = payload.imageUrl;

  if (file) {
    imageUrl = await fileUploadToS3(
      slug,
      "items",
      file.originalname,
      file.mimetype,
      file.path
    );
  }

  // Every column is named explicitly: nothing from the request reaches the database by accident.
  const result = await prisma.catalogItem.create({
    data: {
      categoryId: payload.categoryId,
      title: payload.title,
      slug,
      itemNumber,
      mediaType: payload.mediaType,
      subtitle: payload.subtitle,
      description: payload.description,
      imageUrl,
      price,
      isOnSale,
      salePrice,
      length: payload.length ?? null,
      buyUrl: payload.buyUrl || null,
      displayOrder: payload.displayOrder ?? 0,
      isPublished: payload.isPublished ?? true,
    },
    include: ADMIN_CATALOG_ITEM_INCLUDE,
  });

  return result;
};

const updateCatalogItem = async (
  id: string,
  payload: IUpdateCatalogItemPayload,
  file?: Express.Multer.File
): Promise<CatalogItem> => {
  const isExist = await prisma.catalogItem.findUnique({
    where: { id },
  });

  if (!isExist) {
    throw new ApiError(httpStatus.NOT_FOUND, "Catalog item not found to update");
  }

  if (payload.categoryId && payload.categoryId !== isExist.categoryId) {
    await assertCategoryExists(payload.categoryId);
  }

  // Check the sale rule on the item as it will be after this update, not only on the fields sent.
  assertSalePricing({
    price: payload.price !== undefined ? payload.price : isExist.price,
    isOnSale: payload.isOnSale !== undefined ? payload.isOnSale : isExist.isOnSale,
    salePrice: payload.salePrice !== undefined ? payload.salePrice : isExist.salePrice,
  });

  if (payload.itemNumber && payload.itemNumber !== isExist.itemNumber) {
    await assertItemNumberIsFree(payload.itemNumber, id);
  }

  // The slug is part of the public item URL, so it only changes when a new slug is
  // sent on purpose. Renaming the title alone keeps existing links working.
  let slug = isExist.slug;
  if (payload.slug) {
    const requestedSlug = generateSlug(payload.slug);
    if (requestedSlug && requestedSlug !== isExist.slug) {
      const slugOwner = await prisma.catalogItem.findUnique({
        where: { slug: requestedSlug },
        select: { id: true },
      });
      if (slugOwner) {
        throw new ApiError(
          httpStatus.CONFLICT,
          "Another item already uses this slug"
        );
      }
      slug = requestedSlug;
    }
  }

  let imageUrl = isExist.imageUrl;

  if (file) {
    const newImageUrl = await fileUploadToS3(
      slug,
      "items",
      file.originalname,
      file.mimetype,
      file.path
    );

    if (isExist.imageUrl && isExist.imageUrl.includes("digitaloceanspaces.com")) {
      try {
        await deleteFromS3ByUrl(isExist.imageUrl);
      } catch (err) {
        logger.error("Old S3 item image cleanup error:", err);
      }
    }

    imageUrl = newImageUrl;
  }

  // `undefined` leaves a column untouched; an explicit `null` clears it.
  const result = await prisma.catalogItem.update({
    where: { id },
    data: {
      categoryId: payload.categoryId,
      title: payload.title,
      slug,
      itemNumber: payload.itemNumber,
      mediaType: payload.mediaType,
      subtitle: payload.subtitle,
      description: payload.description,
      imageUrl: imageUrl ?? undefined,
      price: payload.price,
      isOnSale: payload.isOnSale,
      salePrice: payload.salePrice,
      length: payload.length,
      buyUrl: payload.buyUrl === undefined ? undefined : payload.buyUrl || null,
      displayOrder: payload.displayOrder,
      isPublished: payload.isPublished,
    },
    include: ADMIN_CATALOG_ITEM_INCLUDE,
  });

  return result;
};

const deleteCatalogItem = async (id: string): Promise<CatalogItem> => {
  const item = await prisma.catalogItem.findUnique({
    where: { id },
  });

  if (!item) {
    throw new ApiError(httpStatus.NOT_FOUND, "Catalog item not found to delete");
  }

  const result = await prisma.catalogItem.delete({
    where: { id },
  });

  if (item.imageUrl && item.imageUrl.includes("digitaloceanspaces.com")) {
    try {
      await deleteFromS3ByUrl(item.imageUrl);
    } catch (err) {
      logger.error("S3 item image cleanup error on delete:", err);
    }
  }

  return result;
};

export const CatalogItemService = {
  getPublicCatalogItems,
  getPublicCatalogItem,
  getAdminCatalogItems,
  getAdminCatalogItem,
  createCatalogItem,
  updateCatalogItem,
  deleteCatalogItem,
};
