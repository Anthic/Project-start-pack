import { CatalogItem, Prisma } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import { deleteFromS3ByUrl } from "../../../helpers/s3Bucket/fileDeleteFromS3";
import { fileUploadToS3 } from "../../../helpers/s3Bucket/fileUploadToS3";
import prisma from "../../../shared/prisma";
import {
  ICatalogItemFilterRequest,
  ICreateCatalogItemPayload,
  IUpdateCatalogItemPayload,
} from "./catalogItem.interface";


const generateSlug = (text: string): string => {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

const getAllCatalogItems = async (filters: ICatalogItemFilterRequest) => {
  const { searchTerm, categoryId, categorySlug, mediaType, isPublished } = filters;
  const andConditions: Prisma.CatalogItemWhereInput[] = [];

  if (categoryId) {
    andConditions.push({ categoryId });
  }

  if (categorySlug) {
    andConditions.push({
      category: { slug: categorySlug },
    });
  }

 
  if (mediaType) {
    andConditions.push({ mediaType });
  }

  if (typeof isPublished === "boolean") {
    andConditions.push({ isPublished });
  } else {
    andConditions.push({ isPublished: true });
  }

  if (searchTerm) {
    andConditions.push({
      OR: [
        { title: { contains: searchTerm, mode: "insensitive" } },
        { subtitle: { contains: searchTerm, mode: "insensitive" } },
        { description: { contains: searchTerm, mode: "insensitive" } },
      ],
    });
  }

  const whereConditions: Prisma.CatalogItemWhereInput =
    andConditions.length > 0 ? { AND: andConditions } : {};

  const items = await prisma.catalogItem.findMany({
    where: whereConditions,
    include: {
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
          subdivision: true,
        },
      },
    },
    orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
  });

  return items;
};


const getSingleCatalogItem = async (identifier: string): Promise<CatalogItem> => {
  const item = await prisma.catalogItem.findFirst({
    where: {
      OR: [{ id: identifier }, { slug: identifier }],
    },
    include: {
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
          subdivision: true,
        },
      },
    },
  });

  if (!item) {
    throw new ApiError(httpStatus.NOT_FOUND, "Catalog item not found");
  }

  return item;
};

const createCatalogItem = async (
  payload: ICreateCatalogItemPayload,
  file?: Express.Multer.File
): Promise<CatalogItem> => {

  const category = await prisma.category.findUnique({
    where: { id: payload.categoryId },
  });

  if (!category) {
    throw new ApiError(httpStatus.NOT_FOUND, "Target category not found");
  }

  let slug = payload.slug ? generateSlug(payload.slug) : generateSlug(payload.title);

  // Check unique slug (avoid collision)
  const existingItem = await prisma.catalogItem.findUnique({
    where: { slug },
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

  const result = await prisma.catalogItem.create({
    data: {
      ...payload,
      slug,
      imageUrl,
      displayOrder: payload.displayOrder ?? 0,
      isPublished: payload.isPublished ?? true,
    },
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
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

  let imageUrl = isExist.imageUrl;

 
  if (file) {
    const slug = payload.slug || isExist.slug;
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
        console.error("Old S3 item image cleanup error:", err);
      }
    }

    imageUrl = newImageUrl;
  }


  let slug = isExist.slug;
  if (payload.title && payload.title !== isExist.title) {
    slug = payload.slug ? generateSlug(payload.slug) : generateSlug(payload.title);
  }

  const result = await prisma.catalogItem.update({
    where: { id },
    data: {
      ...payload,
      slug,
      imageUrl: imageUrl ?? undefined,
    },
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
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
      console.error("S3 item image cleanup error on delete:", err);
    }
  }

  return result;
};

export const CatalogItemService = {
  getAllCatalogItems,
  getSingleCatalogItem,
  createCatalogItem,
  updateCatalogItem,
  deleteCatalogItem,
};
