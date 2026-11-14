import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { AlertService } from "./alert.service";
import { AlertValidation } from "./alert.validation";

const list = catchAsync(async (req: Request, res: Response) => {
  const { status, page, limit } = AlertValidation.listQuerySchema.parse(req.query);
  const result = await AlertService.list(status, page, limit);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Alerts retrieved successfully", meta: result.meta, data: result.data });
});

const summary = catchAsync(async (_req: Request, res: Response) => {
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Alert summary retrieved successfully", data: await AlertService.summary() });
});

const acknowledge = catchAsync(async (req: Request, res: Response) => {
  const data = await AlertService.acknowledge(req.params.id, req.user.id);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Alert acknowledged", data });
});

const getSettings = catchAsync(async (_req: Request, res: Response) => {
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Alert settings retrieved successfully", data: await AlertService.getSettings() });
});

const updateSettings = catchAsync(async (req: Request, res: Response) => {
  const body = AlertValidation.settingsBodySchema.parse(req.body);
  const data = await AlertService.updateSettings({ ...body, notifyEmail: body.notifyEmail === undefined ? undefined : body.notifyEmail || null });
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Alert settings saved", data });
});

export const AlertController = { list, summary, acknowledge, getSettings, updateSettings };
