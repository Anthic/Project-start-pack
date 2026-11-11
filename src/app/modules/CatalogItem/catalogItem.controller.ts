import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { CatalogItemService } from "./catalogItem.service";
import { CatalogItemValidation } from "./catalogItem.validation";

const getAllCatalogItems = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filters } =
    CatalogItemValidation.publicListQuerySchema.parse(req.query);

  const result = await CatalogItemService.getPublicCatalogItems(filters, {
    page,
    limit,
  });

  // The public list rarely changes: let the browser reuse it for a short while.
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog items retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const getSingleCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const result = await CatalogItemService.getPublicCatalogItem(id);

  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog item retrieved successfully",
    data: result,
  });
});

const getAdminCatalogItems = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filters } =
    CatalogItemValidation.adminListQuerySchema.parse(req.query);

  const result = await CatalogItemService.getAdminCatalogItems(filters, {
    page,
    limit,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog items retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const getAdminCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const result = await CatalogItemService.getAdminCatalogItem(req.params.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog item retrieved successfully",
    data: result,
  });
});

// req.body is already parsed and validated by the route middlewares
// (parseFormDataJson + validateRequest), so only allowed fields are left in it.
const createCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const result = await CatalogItemService.createCatalogItem(req.body, req.file);

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Catalog item created successfully",
    data: result,
  });
});

const updateCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const result = await CatalogItemService.updateCatalogItem(id, req.body, req.file);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog item updated successfully",
    data: result,
  });
});

const deleteCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const result = await CatalogItemService.deleteCatalogItem(id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog item deleted successfully",
    data: result,
  });
});

export const CatalogItemController = {
  getAllCatalogItems,
  getSingleCatalogItem,
  getAdminCatalogItems,
  getAdminCatalogItem,
  createCatalogItem,
  updateCatalogItem,
  deleteCatalogItem,
};
