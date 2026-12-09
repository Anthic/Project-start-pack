import { Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../../config";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { AuthServices } from "./auth.service";

const getClientMeta = (req: Request) => ({
  ip: req.ip || (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress,
  userAgent: req.headers["user-agent"],
});

const loginUser = catchAsync(async (req: Request, res: Response) => {
  const { email, password } = req.body;
  const meta = getClientMeta(req);
  const result = await AuthServices.loginUser(email, password, meta);

  if (result?.data?.refreshToken) {
    res.cookie("token", result.data.refreshToken, {
      secure: config.env === "production",
      httpOnly: true,
      sameSite: config.env === "production" ? "strict" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: result.message,
    data: {
      accessToken: result.data?.accessToken,
      user: (result.data as { user?: unknown })?.user,
    },
  });
});

const registerCustomer = catchAsync(async (req: Request, res: Response) => {
  const result = await AuthServices.registerCustomer(req.body, getClientMeta(req));

  res.cookie("token", result.refreshToken, {
    secure: config.env === "production",
    httpOnly: true,
    sameSite: config.env === "production" ? "strict" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Account created successfully",
    data: { accessToken: result.accessToken },
  });
});

const verifyUserByOTP = catchAsync(async (req: Request, res: Response) => {
  const { email, otp } = req.body;
  const meta = getClientMeta(req);
  const result = await AuthServices.verifyUserByOTP(email, otp, meta);

  res.cookie("token", result.refreshToken, {
    secure: config.env === "production",
    httpOnly: true,
    sameSite: config.env === "production" ? "strict" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "OTP verified successfully",
    data: {
      accessToken: result.accessToken,
    },
  });
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
  const token =
    req.cookies?.token || (req.headers["x-refresh-token"] as string);

  if (!token) {
    return sendResponse(res, {
      statusCode: httpStatus.UNAUTHORIZED,
      success: false,
      message: "Refresh token is missing",
      data: null,
    });
  }

  const meta = getClientMeta(req);
  const result = await AuthServices.refreshToken(token, meta);

  // Set new rotated refresh token in HTTP-only cookie
  res.cookie("token", result.refreshToken, {
    secure: config.env === "production",
    httpOnly: true,
    sameSite: config.env === "production" ? "strict" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Token refreshed successfully",
    data: {
      accessToken: result.accessToken,
    },
  });
});

const getMyProfile = catchAsync(async (req: Request, res: Response) => {
  const user = req.user;
  const result = await AuthServices.getMyProfile(user?.email);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Profile retrieved successfully",
    data: result,
  });
});

const updateMyProfile = catchAsync(async (req: Request, res: Response) => {
  const result = await AuthServices.updateMyProfile(req.user?.id, req.body);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Profile updated successfully",
    data: result,
  });
});

const forgetPassword = catchAsync(async (req: Request, res: Response) => {
  const { email } = req.body;
  const meta = getClientMeta(req);
  await AuthServices.forgetPassword(email, meta);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "If the email is registered, an OTP has been sent.",
    data: null,
  });
});

const resetPassword = catchAsync(async (req: Request, res: Response) => {
  const { email, otp, password } = req.body;
  const meta = getClientMeta(req);

  await AuthServices.resetPassword({ email, otp, password }, meta);

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Password reset successfully. Please login with your new password.",
    data: null,
  });
});

const changePassword = catchAsync(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const meta = getClientMeta(req);

  await AuthServices.changePassword(userId, req.body, meta);

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Password changed successfully. Please login again.",
    data: null,
  });
});

const changeEmail = catchAsync(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const meta = getClientMeta(req);

  await AuthServices.changeEmail(userId, req.body, meta);

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Email changed successfully. Please login again.",
    data: null,
  });
});

const logOutUser = catchAsync(async (req: Request, res: Response) => {
  const refreshToken =
    req.cookies?.token || (req.headers["x-refresh-token"] as string);
  const meta = getClientMeta(req);

  await AuthServices.logOutUser(refreshToken, meta);

  res.clearCookie("token", {
    secure: config.env === "production",
    httpOnly: true,
    sameSite: config.env === "production" ? "strict" : "lax",
  });

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Logged out successfully",
    data: null,
  });
});

export const AuthController = {
  loginUser,
  registerCustomer,
  verifyUserByOTP,
  refreshToken,
  getMyProfile,
  updateMyProfile,
  forgetPassword,
  resetPassword,
  changePassword,
  changeEmail,
  logOutUser,
};