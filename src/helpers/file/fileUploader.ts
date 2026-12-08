import fs from "fs";
import multer from "multer";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { NextFunction, Request, RequestHandler, Response } from "express";
import ApiError from "../../errors/ApiErrors";
import { fileFilter, imageFileFilter } from "./fileFilter";
import { ALLOWED_TYPES, detectMime, IMAGE_TYPES, mimeAgrees, readHead } from "./fileTypes";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const uploadDir = path.join(process.cwd(), "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// local file storage
export const createStorage = (folder?: string) => {
  const uploadFolder = folder ? path.join(uploadDir, folder) : uploadDir;
  fs.mkdirSync(uploadFolder, { recursive: true });

  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadFolder),
    // The name and extension are ours. Nothing from the client's file name is ever used,
    // so "x.html" or "../../x" cannot end up on disk.
    filename: (_req, file, cb) => cb(null, `${uuidv4()}${ALLOWED_TYPES[file.mimetype] ?? ""}`),
  });
};

const limits = { fileSize: MAX_UPLOAD_BYTES, files: 5, fields: 20 };

export const upload = multer({ storage: createStorage(), fileFilter, limits });
export const imageUpload = multer({ storage: createStorage(), fileFilter: imageFileFilter, limits });

/** Turns multer's own errors (too big, too many files) into clean 4xx responses. */
export const handleUpload =
  (middleware: RequestHandler): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) =>
    middleware(req, res, (err?: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        const tooBig = err.code === "LIMIT_FILE_SIZE";
        return next(
          new ApiError(
            tooBig ? 413 : 400,
            tooBig ? `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).` : "Invalid upload."
          )
        );
      }
      next(err);
    });

const collectFiles = (req: Request): Express.Multer.File[] => {
  const files = (req as any).files as Express.Multer.File[] | Record<string, Express.Multer.File[]> | undefined;
  const list: Express.Multer.File[] = [];
  if (req.file) list.push(req.file);
  if (Array.isArray(files)) list.push(...files);
  else if (files) Object.values(files).forEach((f) => list.push(...f));
  return list;
};

/**
 * Run AFTER multer. Opens each saved file, checks its real type from the first bytes and
 * deletes everything from this request if any file is not what it claims to be.
 */
export const verifyUploadedFiles =
  (allowed: string[] = Object.keys(ALLOWED_TYPES)): RequestHandler =>
  async (req, _res, next) => {
    const files = collectFiles(req);
    try {
      for (const file of files) {
        const detected = detectMime(await readHead(file.path));
        if (!detected || !allowed.includes(detected) || !mimeAgrees(file.mimetype, detected)) {
          throw new ApiError(400, "File content does not match an allowed type.");
        }
      }
      next();
    } catch (err) {
      await Promise.all(files.map((f) => fs.promises.unlink(f.path).catch(() => undefined)));
      next(err);
    }
  };

export const imageUploadSingle = (field: string): RequestHandler[] => [
  handleUpload(imageUpload.single(field)),
  verifyUploadedFiles(IMAGE_TYPES),
];
