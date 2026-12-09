import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import fs from "fs";
import multer from "multer";
import path from "path";
import config from "../../config";
import { fileFilter } from "../file/fileFilter";

// Initialize S3 client
export const s3Client = new S3Client({
  region: config.aws.region as string,
  // The Space lives in one region (AWS_REGION, e.g. fra1 or nyc3); the endpoint must match it.
  endpoint: `https://${config.aws.region}.digitaloceanspaces.com`,
  credentials: {
    accessKeyId: config.aws.accessKeyId as string,
    secretAccessKey: config.aws.secretAccessKey as string,
  },
});
/**
 * Multipart Upload Handler (For Very Large Files)
 * @param {string} folder - Folder name in S3
 * @param {string} originalName - Original file name
 * @param {string} mimeType - File MIME type
 * @param {string} filePath - Local file path for the file
 * @returns {Promise<string>} - The public S3 URL of the uploaded file
 */

export const fileUploadToS3 = async (
  title: string,
  folder: string,
  originalName: string,
  mimeType: string,
  filePath: string
): Promise<string> => {
  const bucketName = config.aws.bucketName;
  if (!bucketName) {
    throw new Error("S3 bucket name is not defined in the configuration.");
  }

  // Every upload gets its own key. Re-using "<slug>_<original name>" meant a replacement image
  // landed on the old address (still cached by browsers) and the cleanup of the "old" image then
  // deleted the new one.
  const safeName = originalName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const fileName = `${folder}/${title}_${Date.now()}_${safeName}`;
  const fileStream = fs.createReadStream(filePath);

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: fileName,
    Body: fileStream,
    ContentType: mimeType,
    ACL: "public-read",
    // Safe because the key never repeats.
    CacheControl: "public, max-age=31536000, immutable",
  });

  try {
    await s3Client.send(command);
    return `https://${bucketName}.${config.aws.region}.digitaloceanspaces.com/${fileName}`;
  } catch (error) {
    console.error("S3 Multipart Upload Error:", error);
    throw new Error("Image upload failed. Check the storage region, bucket name and keys in the server settings.");
  } finally {
    fs.unlinkSync(filePath); // Remove temporary file
  }
};
/**
 * Multer configuration for in-memory and disk storage options
 */
export const s3Uploader = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const uploadPath = path.join(__dirname, "../../../uploads");
      if (!fs.existsSync(uploadPath)) {
        fs.mkdirSync(uploadPath, { recursive: true });
      }
      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${file.originalname}`;
      cb(null, uniqueSuffix);
    },
  }),
  fileFilter: fileFilter,
  limits: {
    fileSize: 1 * 1024 * 1024 * 1024, // 1GB max file size
  },
});
