import express, { NextFunction, Request, RequestHandler, Response } from "express";
import path from "path";
import { SERVABLE_EXTENSIONS } from "../../helpers/file/fileTypes";

/**
 * Serves /uploads safely:
 *  - only known media extensions are served, so an old .html or .svg that is still on disk is a 404
 *  - nosniff stops the browser from guessing a different type
 *  - a sandboxing CSP means that even a hostile file cannot run script on our origin
 *  - no directory listing, no dotfiles
 * For a larger system put uploads on object storage or a separate cookieless domain.
 */
const onlyMedia: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  if (SERVABLE_EXTENSIONS.test(req.path)) return next();
  res.status(404).json({ success: false, message: "Not found" });
};

export const serveUploads: RequestHandler[] = [
  onlyMedia,
  express.static(path.join(process.cwd(), "uploads"), {
    dotfiles: "deny",
    index: false,
    redirect: false,
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  }),
];
