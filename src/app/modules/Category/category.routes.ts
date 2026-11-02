import { UserRole } from "@prisma/client";
import express, { NextFunction, Request, Response } from "express";
import { s3Uploader } from "../../../helpers/s3Bucket/fileUploadToS3";
import auth from "../../middlewares/auth";
import validateRequest from "../../middlewares/validateRequest";
import { CategoryController } from "./category.controller";
import { CategoryValidation } from "./category.validation";

const router = express.Router();

const uploadCategoryImage = s3Uploader.single("image");

const parseFormDataJson = (req: Request, res: Response, next: NextFunction) => {
  if (req.body.data) {
    try {
      req.body = JSON.parse(req.body.data);
    } catch (error) {
      return next(error);
    }
  }
  next();
};


router.get("/", CategoryController.getAllCategories);

router.get("/:slug", CategoryController.getCategoryBySlug);


router.post(
  "/",
  auth(UserRole.ADMIN),
  uploadCategoryImage,
  parseFormDataJson,
  validateRequest(CategoryValidation.createCategoryValidationSchema),
  CategoryController.createCategory
);


router.patch(
  "/:id",
  auth(UserRole.ADMIN),
  uploadCategoryImage,
  parseFormDataJson,
  validateRequest(CategoryValidation.updateCategoryValidationSchema),
  CategoryController.updateCategory
);


router.delete("/:id", auth(UserRole.ADMIN), CategoryController.deleteCategory);

export const CategoryRoutes = router;
