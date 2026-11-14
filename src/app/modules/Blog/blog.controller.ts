import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { BlogService, IBlogFiles } from "./blog.service";
import { BlogValidation } from "./blog.validation";

const getPublicPosts = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } = BlogValidation.publicListQuerySchema.parse(req.query);
  const result = await BlogService.getPublicPosts(filter, { page, limit });

  res.set("Cache-Control", "public, max-age=10, stale-while-revalidate=30");
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Blog posts retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const getAdminPosts = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } = BlogValidation.adminListQuerySchema.parse(req.query);
  const result = await BlogService.getAdminPosts(filter, { page, limit });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Blog posts retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const filesOf = (req: Request): IBlogFiles => {
  const files = req.files as { [field: string]: Express.Multer.File[] } | undefined;
  return { cover: files?.cover?.[0], media: files?.media?.[0] };
};

const createBlogPost = catchAsync(async (req: Request, res: Response) => {
  const payload = BlogValidation.createBlogPostValidationSchema.parse(req.body);
  const result = await BlogService.createBlogPost(payload, filesOf(req));

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Blog post created successfully",
    data: result,
  });
});

const updateBlogPost = catchAsync(async (req: Request, res: Response) => {
  const payload = BlogValidation.updateBlogPostValidationSchema.parse(req.body);
  const result = await BlogService.updateBlogPost(req.params.id, payload, filesOf(req));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Blog post updated successfully",
    data: result,
  });
});

const deleteBlogPost = catchAsync(async (req: Request, res: Response) => {
  await BlogService.deleteBlogPost(req.params.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Blog post deleted successfully",
    data: null,
  });
});

export const BlogController = {
  getPublicPosts,
  getAdminPosts,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
};
