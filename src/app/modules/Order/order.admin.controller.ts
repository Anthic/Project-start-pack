import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { OrderAdminService } from "./order.admin.service";
import { OrderInsightsService } from "./order.insights.service";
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

const abandonEmail = catchAsync(async (req: Request, res: Response) => {
  await OrderAdminService.abandonEmail(req.params.id);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Email dismissed",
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
  const { note } = OrderValidation.adminOptionalNoteBodySchema.parse(req.body ?? {});
  const result = await OrderAdminService.markLinksSent(
    req.params.id,
    req.user.id,
    note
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

const markLinksSentBulk = catchAsync(async (req: Request, res: Response) => {
  const { orderIds } = OrderValidation.adminBulkFulfillBodySchema.parse(req.body);
  const result = await OrderAdminService.markLinksSentBulk(orderIds, req.user.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `${result.updated} orders marked as links sent`,
    data: result,
  });
});

const markRefunded = catchAsync(async (req: Request, res: Response) => {
  const { note } = OrderValidation.adminOptionalNoteBodySchema.parse(req.body ?? {});
  const result = await OrderAdminService.markRefunded(req.params.id, req.user.id, note);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order marked as refunded",
    data: result,
  });
});

const getOrderEvents = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderAdminService.getOrderEvents(req.params.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order timeline retrieved successfully",
    data: result,
  });
});

const addOrderNote = catchAsync(async (req: Request, res: Response) => {
  const { note } = OrderValidation.adminNoteBodySchema.parse(req.body);
  const result = await OrderAdminService.addOrderNote(req.params.id, req.user.id, note);

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Note added",
    data: result,
  });
});

const getCustomerDetail = catchAsync(async (req: Request, res: Response) => {
  const { page, limit } = OrderValidation.adminCustomerOrdersQuerySchema.parse(req.query);
  const { meta, ...data } = await OrderInsightsService.getCustomerDetail(req.params.key, page, limit);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Customer retrieved successfully", meta, data });
});

const getCustomerEvents = catchAsync(async (req: Request, res: Response) => {
  const data = await OrderInsightsService.getCustomerEvents(req.params.key);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Customer activity retrieved successfully", data });
});

const setCustomerNote = catchAsync(async (req: Request, res: Response) => {
  const { note } = OrderValidation.adminCustomerNoteBodySchema.parse(req.body);
  const data = await OrderInsightsService.setCustomerNote(req.params.key, note, req.user.id);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Note saved", data });
});

const getSalesReport = catchAsync(async (req: Request, res: Response) => {
  const { block: _block, ...input } = OrderValidation.adminSalesReportQuerySchema.parse(req.query);
  const data = await OrderInsightsService.getSalesReport(input);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Sales report retrieved successfully", data });
});

const exportSalesReport = catchAsync(async (req: Request, res: Response) => {
  const { block, ...input } = OrderValidation.adminSalesReportQuerySchema.parse(req.query);
  const report = await OrderInsightsService.getSalesReport(input);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="sales-${block}-${input.from}_${input.to}.csv"`);
  res.send(OrderInsightsService.reportCsv(report, block));
});

export const OrderAdminController = {
  getCustomerDetail,
  getCustomerEvents,
  setCustomerNote,
  getSalesReport,
  exportSalesReport,
  markLinksSentBulk,
  markRefunded,
  getOrderEvents,
  addOrderNote,
  getCustomers,
  getEmails,
  retryEmail,
  abandonEmail,
  exportCustomers,
  getOverview,
  getOrders,
  getOrderById,
  markLinksSent,
  markLinksNotSent,
};
