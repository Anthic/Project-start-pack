import { UserRole } from "@prisma/client";
import express from "express";
import { imageUploadSingle } from "../../../helpers/file/fileUploader";
import auth from "../../middlewares/auth";
import { authIpLimiter, socialLoginLimiter } from "../../middlewares/rateLimiter";
import validateRequest from "../../middlewares/validateRequest";
import { UserController } from "./user.controller";
import { UserValidation } from "./user.validation";

const router = express.Router();

const singleUpload = imageUploadSingle("image");

router.post(
  "/create-user",
  authIpLimiter,
  validateRequest(UserValidation.createUserValidationSchema),
  UserController.createUser
);

router.post(
  "/create-social-user",
  socialLoginLimiter,
  validateRequest(UserValidation.createSocialUserValidationSchema),
  UserController.createSocialUser
);

router.patch("/update-user", auth(), singleUpload, UserController.updateUser);

router.patch(
  "/update-status/:id",
  auth(UserRole.ADMIN),
  validateRequest(UserValidation.updateStatusValidationSchema),
  UserController.updateStatus
);

router.get("/", auth(UserRole.ADMIN), UserController.allUsers);

export const UserRoutes = router;
