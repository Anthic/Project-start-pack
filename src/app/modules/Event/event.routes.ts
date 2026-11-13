import { UserRole } from "@prisma/client";
import express from "express";
import auth from "../../middlewares/auth";
import validateRequest from "../../middlewares/validateRequest";
import { EventController } from "./event.controller";
import { EventValidation } from "./event.validation";

const router = express.Router();

// Public: published events only.
router.get("/", EventController.getPublicEvents);
// Declared before "/:slug" so "calendar.ics" and "admin" are never read as a slug.
router.get("/calendar.ics", EventController.getCalendar);

// Admin: every event, drafts included.
router.get("/admin/all", auth(UserRole.ADMIN), EventController.getAdminEvents);
router.post(
  "/",
  auth(UserRole.ADMIN),
  validateRequest(EventValidation.createEventValidationSchema),
  EventController.createEvent
);
router.patch(
  "/:id",
  auth(UserRole.ADMIN),
  validateRequest(EventValidation.updateEventValidationSchema),
  EventController.updateEvent
);
router.delete("/:id", auth(UserRole.ADMIN), EventController.deleteEvent);

router.get("/:slug", EventController.getPublicEvent);

export const EventRoutes = router;
