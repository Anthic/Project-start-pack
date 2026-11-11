import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { OrderAdminService } from "./order.admin.service";
import { OrderValidation } from "./order.validation";

const getOrders = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } =
    OrderValidation.adminOrderListQuerySchema.parse(req.query);

  const result = await OrderAdminService.getOrders(filter, { page, limit });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Orders retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const getOrderById = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderAdminService.getOrderById(req.params.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order retrieved successfully",
    data: result,
  });
});

const markLinksSent = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderAdminService.markLinksSent(
    req.params.id,
    req.user.id
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order marked as links sent",
    data: result,
  });
});

const markLinksNotSent = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderAdminService.markLinksNotSent(
    req.params.id,
    req.user.id
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order marked as links not sent",
    data: result,
  });
});

export const OrderAdminController = {
  getOrders,
  getOrderById,
  markLinksSent,
  markLinksNotSent,
};
