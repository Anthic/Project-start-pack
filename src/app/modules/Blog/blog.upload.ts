import fs from "fs";
import multer from "multer";
import path from "path";

const COVER_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const AUDIO_TYPES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/ogg"];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export const isCoverType = (mime: string) => COVER_TYPES.includes(mime);
export const isAudioType = (mime: string) => AUDIO_TYPES.includes(mime);
export const isVideoType = (mime: string) => VIDEO_TYPES.includes(mime);

export const MAX_COVER_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MEDIA_BYTES = 1024 * 1024 * 1024; // 1 GB

const uploadDir = path.join(process.cwd(), "uploads");

/**
 * Blog posts take a cover picture and one audio or video file. Files are written to disk first
 * (never kept in memory, videos are large) and then moved to storage by the service.
 */
const blogUploader = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
      cb(null, `blog-${Date.now()}-${safe}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const ok =
      file.fieldname === "cover"
        ? isCoverType(file.mimetype)
        : file.fieldname === "media"
          ? isAudioType(file.mimetype) || isVideoType(file.mimetype)
          : false;
    if (ok) return cb(null, true);
    cb(
      new Error(
        file.fieldname === "cover"
          ? "The cover must be a JPG, PNG, WebP or GIF picture"
          : "The media file must be MP3, M4A, WAV, OGG, MP4, WebM or MOV"
      )
    );
  },
  limits: { fileSize: MAX_MEDIA_BYTES, files: 2 },
});

export const uploadBlogFiles = blogUploader.fields([
  { name: "cover", maxCount: 1 },
  { name: "media", maxCount: 1 },
]);
