import fs from "fs";
import { Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../../config";
import { paginationFields } from "../../../constants/pagination";
import catchAsync from "../../../shared/catchAsync";
import pick from "../../../shared/pick";
import sendResponse from "../../../shared/sendResponse";
import ApiError from "../../../errors/ApiErrors";
import { deleteFile } from "../../../helpers/file/fileDelete";
import { UserService } from "./user.service";
import { UserValidation } from "./user.validation";

/** Remove an uploaded file that ended up unused (bad request, failed update). Never throws. */
const discardUpload = async (file?: Express.Multer.File) => {
  if (file?.path) {
    await fs.promises.unlink(file.path).catch(() => undefined);
  }
};

const createUser = catchAsync(async (req: Request, res: Response) => {
  const result = await UserService.createUser(req.body);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "If this email can be registered, check your inbox for the next step.",
    data: result,
  });
});

const createSocialUser = catchAsync(async (req: Request, res: Response) => {
  const meta = {
    ip: req.ip || req.socket.remoteAddress,
    userAgent: req.headers["user-agent"],
  };

  const result = await UserService.createSocialUser(req.body, meta);

  // Same cookie policy as the password login: the refresh token never appears in the response body.
  res.cookie("token", result.refreshToken, {
    secure: config.env === "production",
    httpOnly: true,
    sameSite: config.env === "production" ? "strict" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Social login successful",
    data: { accessToken: result.accessToken, user: result.user },
  });
});

const updateUser = catchAsync(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const file = req.file;

  // multipart sends the fields as a JSON string in `data`; plain JSON sends them directly.
  let raw: unknown = req.body;
  if (typeof req.body?.data === "string") {
    try {
      raw = JSON.parse(req.body.data);
    } catch {
      await discardUpload(file);
      throw new ApiError(httpStatus.BAD_REQUEST, "`data` must be valid JSON.");
    }
  }

  const parsed = UserValidation.updateUserPayloadSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    await discardUpload(file);
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      parsed.error.issues.map((i) => i.message).join(", ")
    );
  }

  const payload = {
    ...parsed.data,
    image: file ? `${config.url.image_url}/${file.filename}` : undefined,
  };

  let previousImage: string | null | undefined;
  try {
    const result = await UserService.updateUser(payload, userId);
    previousImage = result.previousImage;

    // The old picture is no longer referenced: free the disk space.
    if (file && previousImage && previousImage.startsWith(`${config.url.image_url}/`)) {
      await deleteFile(previousImage);
    }

    const { previousImage: _omit, ...publicResult } = result;
    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "User updated successfully",
      data: publicResult,
    });
  } catch (err) {
    await discardUpload(file);
    throw err;
  }
});

const allUsers = catchAsync(async (req: Request, res: Response) => {
  const options = pick(req.query, paginationFields);
  const filters = pick(req.query, ["searchTerm"]);

  const result = await UserService.allUsers(filters, options);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "All users retrieved successfully",
    meta: result.meta,
    data: result.data,
  });
});

const updateStatus = catchAsync(async (req: Request, res: Response) => {
  const userId = req.params.id;
  const status = req.body.status;

  const result = await UserService.updateStatus(userId, status, req.user?.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User status updated successfully",
    data: result,
  });
});

export const UserController = {
  createUser,
  createSocialUser,
  updateUser,
  allUsers,
  updateStatus,
};
