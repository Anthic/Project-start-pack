import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import pick from "../../../shared/pick";
import sendResponse from "../../../shared/sendResponse";
import { CatalogItemService } from "./catalogItem.service";

const getAllCatalogItems = catchAsync(async (req: Request, res: Response) => {
  const filters = pick(req.query, [
    "searchTerm",
    "categoryId",
    "categorySlug",
    "mediaType",
    "isPublished",
  ]);

  const result = await CatalogItemService.getAllCatalogItems(filters);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog items retrieved successfully",
    data: result,
  });
});

const getSingleCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const result = await CatalogItemService.getSingleCatalogItem(id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Catalog item retrieved successfully",
    data: result,
  });
});
const createCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const payload = req.body.data ? JSON.parse(req.body.data) : req.body;
  const file = req.file;

  const result = await CatalogItemService.createCatalogItem(payload, file);

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Catalog item created successfully",
    data: result,
  });
});

const updateCatalogItem = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const payload = req.body.data ? JSON.parse(req.body.data) : req.body;
  const file = req.file;

  const result = await CatalogItemService.updateCatalogItem(id, payload, file);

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
  createCatalogItem,
  updateCatalogItem,
  deleteCatalogItem,
};
