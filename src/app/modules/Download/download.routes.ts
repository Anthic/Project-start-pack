import express from "express";

import { DownloadController } from "./download.controller";
import { downloadRateLimiter } from "../../middlewares/rateLimiter";

const router = express.Router();

router.get("/:token", downloadRateLimiter, DownloadController.download);

export const DownloadRoutes = router;