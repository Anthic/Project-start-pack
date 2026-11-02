import { Category, Prisma } from "@prisma/client";
import {
  ICategoryFilterRequest,
  ICreateCategoryPayload,
  IUpdateCategoryPayload,
} from "./category.interface";
import prisma from "../../../shared/prisma";
import ApiError from "../../../errors/ApiErrors";
import httpStatus from "http-status";
import { fileUploadToS3 } from "../../../helpers/s3Bucket/fileUploadToS3";
import { deleteFromS3ByUrl } from "../../../helpers/s3Bucket/fileDeleteFromS3";

const generateSlug = (text: string): string => {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

const getAllCategories = async (filter: ICategoryFilterRequest) => {
  const { searchTerm, subdivision } = filter;
  const andConditions: Prisma.CategoryWhereInput[] = [];
  if (subdivision) {
    andConditions.push({
      subdivision,
    });
  }
  if (searchTerm) {
    andConditions.push({
      OR: [
        { name: { contains: searchTerm, mode: "insensitive" } },
        { subtitle: { contains: searchTerm, mode: "insensitive" } },
        { description: { contains: searchTerm, mode: "insensitive" } },
      ],
    });
  }

  const whereConditions: Prisma.CategoryWhereInput =
    andConditions.length > 0 ? { AND: andConditions } : {};
  const categories = await prisma.category.findMany({
    where: whereConditions,
    select: {
      id: true,
      name: true,
      slug: true,
      subdivision: true,
      subtitle: true,
      description: true,
      imageUrl: true,
      displayOrder: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: {
          items: {
            where: { isPublished: true },
          },
        },
      },
    },
    orderBy: [{ subdivision: "asc" }, { displayOrder: "asc" }, { createdAt: "desc" }],
  });

  return categories.map((cat) => ({
    ...cat,
    totalItems: cat._count.items,
    _count: undefined,
  }));
};

const getCategoryBySlug = async (slug: string): Promise<Category> => {
  const category = await prisma.category.findUnique({
    where: {
      slug,
    },
  });
  if (!category) {
    throw new ApiError(httpStatus.NOT_FOUND, `Category with slug '${slug}' not found`);
  }
  return category;
};

const createCategory = async (
  payload: ICreateCategoryPayload,
  file?: Express.Multer.File
): Promise<Category> => {
  const slug = payload.slug ? generateSlug(payload.slug) : generateSlug(payload.name);
  const existingCategory = await prisma.category.findUnique({
    where: { slug },
  });
  if (existingCategory) {
    throw new ApiError(
      httpStatus.NOT_FOUND,
      `Category with slug '${slug}' already exist`
    );
  }
  let imageUrl: string | undefined = payload.imageUrl;
  if (file) {
    imageUrl = await fileUploadToS3(
      slug,
      "categories",
      file.originalname,
      file.mimetype,
      file.path
    );
  }
  const result = await prisma.category.create({
    data: {
      name: payload.name,
      slug,
      subdivision: payload.subdivision,
      subtitle: payload.subtitle,
      description: payload.description,
      imageUrl,
      displayOrder: payload.displayOrder ?? 0,
    },
  });
  return result;
};

const updateCategory = async (
  id: string,
  payload: IUpdateCategoryPayload,
  file?: Express.Multer.File
): Promise<Category> => {
  const isExist = await prisma.category.findUnique({
    where: { id },
  });
  if (!isExist) {
    throw new ApiError(httpStatus.NOT_FOUND, "Category not found to update");
  }
  let imageUrl = isExist.imageUrl;
  if (file) {
    const slug = payload.slug || isExist.slug;
    const newImageUrl = await fileUploadToS3(
      slug,
      "categories",
      file.originalname,
      file.mimetype,
      file.path
    );

    if (isExist.imageUrl && isExist.imageUrl.includes("digitaloceanspaces.com")) {
      try {
        await deleteFromS3ByUrl(isExist.imageUrl);
      } catch (err) {
        console.error("Old S3 image cleanup error:", err);
      }
    }
    imageUrl = newImageUrl;
  }

  let slug = isExist.slug;
  if (payload.name && payload.name !== isExist.name) {
    slug = payload.slug ? generateSlug(payload.slug) : generateSlug(payload.name);
  }

  const result = await prisma.category.update({
    where: { id },
    data: {
      ...payload,
      displayOrder: payload.displayOrder !== undefined ? Number(payload.displayOrder) : undefined,
      slug,
      imageUrl: imageUrl ?? undefined,
    },
  });
  return result;
};

const deleteCategory = async (id: string): Promise<Category> => {
  const category = await prisma.category.findUnique({
    where: { id },
  });
  if (!category) {
    throw new ApiError(httpStatus.NOT_FOUND, "Category not found to delete");
  }

  const result = await prisma.category.delete({
    where: { id },
  });
 
  if (category.imageUrl && category.imageUrl.includes("digitaloceanspaces.com")) {
    try {
      await deleteFromS3ByUrl(category.imageUrl);
    } catch (err) {
      console.error("S3 image cleanup error on delete:", err);
    }
  }
  return result;
};


export const CategoryService = {
  getAllCategories,
  getCategoryBySlug,
  createCategory,
  updateCategory,
  deleteCategory,
};