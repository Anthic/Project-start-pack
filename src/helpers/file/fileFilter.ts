import ApiError from "../../errors/ApiErrors";
import { ALLOWED_TYPES, IMAGE_TYPES } from "./fileTypes";

const makeFilter =
  (allowed: string[]) =>
  (_req: any, file: any, cb: any) => {
    // Cheap first gate on what the client says. The real check is on the file's bytes
    // (verifyUploadedFiles) once it is saved, because the client can say anything.
    if (allowed.includes(file.mimetype) && ALLOWED_TYPES[file.mimetype]) {
      cb(null, true);
    } else {
      cb(new ApiError(400, "Unsupported file type."), false);
    }
  };

/** Images, audio, video and spreadsheets. */
export const fileFilter = makeFilter(Object.keys(ALLOWED_TYPES));

/** JPEG, PNG, GIF and WebP only (profile pictures, etc). */
export const imageFileFilter = makeFilter(IMAGE_TYPES);
