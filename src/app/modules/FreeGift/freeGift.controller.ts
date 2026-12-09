import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { FreeGiftService } from "./freeGift.service";
import { FreeGiftValidation } from "./freeGift.validation";

const signup = catchAsync(async (req: Request, res: Response) => {
  await FreeGiftService.signup(req.body);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Thank you for signing up",
    data: null,
  });
});

const getAdminList = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } = FreeGiftValidation.adminListQuerySchema.parse(req.query);
  const result = await FreeGiftService.getAdminList(filter, { page, limit });
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Free gift sign-ups retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const exportCsv = catchAsync(async (req: Request, res: Response) => {
  const { status } = FreeGiftValidation.adminListQuerySchema.pick({ status: true }).parse(req.query);
  const csv = await FreeGiftService.exportCsv(status);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="galexis-free-gifts.csv"');
  res.setHeader("Cache-Control", "no-store");
  res.status(httpStatus.OK).send(csv);
});

const getSummary = catchAsync(async (_req: Request, res: Response) => {
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Free gift summary retrieved successfully",
    data: await FreeGiftService.getSummary(),
  });
});

const sendOne = catchAsync(async (req: Request, res: Response) => {
  await FreeGiftService.sendSingle(req.params.id, req.user?.email ?? "admin");
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Gift email sent",
    data: null,
  });
});

const sendMany = catchAsync(async (req: Request, res: Response) => {
  const results = await FreeGiftService.sendMany(req.body.ids, req.user?.email ?? "admin");
  const sent = results.filter((r) => r.ok).length;
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Sent ${sent} of ${results.length}`,
    data: results,
  });
});

export const FreeGiftController = { signup, exportCsv, getAdminList, getSummary, sendOne, sendMany };
