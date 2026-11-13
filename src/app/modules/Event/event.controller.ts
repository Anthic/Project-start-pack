import { Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../../config";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { EventService } from "./event.service";
import { EventValidation } from "./event.validation";

const getPublicEvents = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } = EventValidation.publicListQuerySchema.parse(req.query);
  const result = await EventService.getPublicEvents(filter, { page, limit });

  res.set("Cache-Control", "public, max-age=10, stale-while-revalidate=30");
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Events retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const getPublicEvent = catchAsync(async (req: Request, res: Response) => {
  const result = await EventService.getPublicEvent(req.params.slug);
  res.set("Cache-Control", "public, max-age=10, stale-while-revalidate=30");
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Event retrieved successfully",
    data: result,
  });
});

const getCalendar = catchAsync(async (_req: Request, res: Response) => {
  const ics = await EventService.buildCalendar(config.url.frontend_url || "");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="galexis-events.ics"');
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(httpStatus.OK).send(ics);
});

const getAdminEvents = catchAsync(async (req: Request, res: Response) => {
  const { page, limit, ...filter } = EventValidation.adminListQuerySchema.parse(req.query);
  const result = await EventService.getAdminEvents(filter, { page, limit });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Events retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const createEvent = catchAsync(async (req: Request, res: Response) => {
  const result = await EventService.createEvent(req.body);
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Event created successfully",
    data: result,
  });
});

const updateEvent = catchAsync(async (req: Request, res: Response) => {
  const result = await EventService.updateEvent(req.params.id, req.body);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Event updated successfully",
    data: result,
  });
});

const deleteEvent = catchAsync(async (req: Request, res: Response) => {
  await EventService.deleteEvent(req.params.id);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Event deleted successfully",
    data: null,
  });
});

export const EventController = {
  getPublicEvents,
  getPublicEvent,
  getCalendar,
  getAdminEvents,
  createEvent,
  updateEvent,
  deleteEvent,
};
