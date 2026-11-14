import { UserRole } from "@prisma/client";
import express from "express";
import auth from "../../middlewares/auth";
import { AlertController } from "./alert.controller";

const router = express.Router();

router.get("/summary", auth(UserRole.ADMIN), AlertController.summary);
router.get("/settings", auth(UserRole.ADMIN), AlertController.getSettings);
router.put("/settings", auth(UserRole.ADMIN), AlertController.updateSettings);
router.get("/", auth(UserRole.ADMIN), AlertController.list);
router.post("/:id/acknowledge", auth(UserRole.ADMIN), AlertController.acknowledge);

export const AlertRoutes = router;
