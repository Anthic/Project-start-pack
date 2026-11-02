import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import pick from "../../../shared/pick";
import sendResponse from "../../../shared/sendResponse";
import { CategoryService } from "./category.service";


const getAllCategories = catchAsync(async (req: Request, res: Response) => {

  const filters = pick(req.query, ["searchTerm", "subdivision"]);

  const result = await CategoryService.getAllCategories(filters);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Categories retrieved successfully",
    data: result,
  });
});


const getCategoryBySlug = catchAsync(async (req: Request, res: Response) => {
  const { slug } = req.params;

  const result = await CategoryService.getCategoryBySlug(slug);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Category retrieved successfully",
    data: result,
  });
});


const createCategory = catchAsync(async (req: Request, res: Response) => {

  const payload = req.body.data ? JSON.parse(req.body.data) : req.body;
  const file = req.file;

  const result = await CategoryService.createCategory(payload, file);

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Category created successfully",
    data: result,
  });
});


const updateCategory = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const payload = req.body.data ? JSON.parse(req.body.data) : req.body;
  const file = req.file;

  const result = await CategoryService.updateCategory(id, payload, file);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Category updated successfully",
    data: result,
  });
});

const deleteCategory = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const result = await CategoryService.deleteCategory(id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Category deleted successfully",
    data: result,
  });
});

export const CategoryController = {
  getAllCategories,
  getCategoryBySlug,
  createCategory,
  updateCategory,
  deleteCategory,
};
