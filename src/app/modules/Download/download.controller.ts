import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import { DownloadService } from "./download.service";

const download = catchAsync(async (req: Request, res: Response) => {
  const deliveryUrl = await DownloadService.redeemDownloadToken(req.params.token);

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.redirect(httpStatus.FOUND, deliveryUrl);
});

export const DownloadController = { download };
