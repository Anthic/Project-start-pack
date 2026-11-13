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

const getOverview = catchAsync(async (req: Request, res: Response) => {
  const { days } = OrderValidation.adminOverviewQuerySchema.parse(req.query);
  const result = await OrderAdminService.getOverview(days);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Overview retrieved successfully",
    data: result,
  });
});

const getCustomers = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } =
    OrderValidation.adminCustomerListQuerySchema.parse(req.query);
  const result = await OrderAdminService.getCustomers(filter, { page, limit });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customers retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const getEmails = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } = OrderValidation.adminEmailListQuerySchema.parse(req.query);
  const result = await OrderAdminService.getEmails(filter, { page, limit });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Emails retrieved successfully",
    meta: { ...result.meta, counts: result.counts } as typeof result.meta,
    data: result.data,
  });
});

const retryEmail = catchAsync(async (req: Request, res: Response) => {
  await OrderAdminService.retryEmail(req.params.id);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Email queued to be sent again",
    data: null,
  });
});

const exportCustomers = catchAsync(async (_req: Request, res: Response) => {
  const csv = await OrderAdminService.exportCustomersCsv();
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="galexis-customers.csv"');
  res.setHeader("Cache-Control", "no-store");
  res.status(httpStatus.OK).send(csv);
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
  getCustomers,
  getEmails,
  retryEmail,
  exportCustomers,
  getOverview,
  getOrders,
  getOrderById,
  markLinksSent,
  markLinksNotSent,
};
