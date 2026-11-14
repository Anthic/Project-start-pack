import { UserRole } from "@prisma/client";
import express, { NextFunction, Request, Response } from "express";
import auth from "../../middlewares/auth";
import { BlogController } from "./blog.controller";
import { uploadBlogFiles } from "./blog.upload";

const router = express.Router();

// The form sends the text fields as one JSON string called "data" next to the files.
const parseFormDataJson = (req: Request, _res: Response, next: NextFunction) => {
  if (typeof req.body?.data === "string") {
    try {
      req.body = JSON.parse(req.body.data);
    } catch {
      return next(new Error("The form data is not valid"));
    }
  }
  next();
};

// Public: published posts only.
router.get("/", BlogController.getPublicPosts);

// Admin: every post, drafts included.
router.get("/admin/all", auth(UserRole.ADMIN), BlogController.getAdminPosts);
router.post("/", auth(UserRole.ADMIN), uploadBlogFiles, parseFormDataJson, BlogController.createBlogPost);
router.patch("/:id", auth(UserRole.ADMIN), uploadBlogFiles, parseFormDataJson, BlogController.updateBlogPost);
router.delete("/:id", auth(UserRole.ADMIN), BlogController.deleteBlogPost);

export const BlogRoutes = router;
