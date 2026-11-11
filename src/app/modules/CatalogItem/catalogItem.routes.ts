import { UserRole } from "@prisma/client";
import express, { NextFunction, Request, Response } from "express";
import { s3Uploader } from "../../../helpers/s3Bucket/fileUploadToS3";
import auth from "../../middlewares/auth";
import validateRequest from "../../middlewares/validateRequest";
import { CatalogItemController } from "./catalogItem.controller";
import { CatalogItemValidation } from "./catalogItem.validation";

const router = express.Router();


const uploadItemImage = s3Uploader.single("image");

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

// Public shop: published items only, without the delivery link.
router.get("/", CatalogItemController.getAllCatalogItems);

// Admin: every item with all columns. Declared before "/:id" so "admin" is not read as an id.
router.get("/admin/all", auth(UserRole.ADMIN), CatalogItemController.getAdminCatalogItems);
router.get("/admin/:id", auth(UserRole.ADMIN), CatalogItemController.getAdminCatalogItem);

router.get("/:id", CatalogItemController.getSingleCatalogItem);

router.post(
  "/",
  auth(UserRole.ADMIN),
  uploadItemImage,
  parseFormDataJson,
  validateRequest(CatalogItemValidation.createCatalogItemValidationSchema),
  CatalogItemController.createCatalogItem
);


router.patch(
  "/:id",
  auth(UserRole.ADMIN),
  uploadItemImage,
  parseFormDataJson,
  validateRequest(CatalogItemValidation.updateCatalogItemValidationSchema),
  CatalogItemController.updateCatalogItem
);


router.delete("/:id", auth(UserRole.ADMIN), CatalogItemController.deleteCatalogItem);

export const CatalogItemRoutes = router;
