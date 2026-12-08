import fs from "fs";

/**
 * The only file types the API accepts. SVG, HTML, PDF with scripts, etc. are deliberately absent:
 * an SVG or HTML file served from our own domain can run JavaScript (stored XSS).
 */
export const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "audio/mpeg": ".mp3",
  "video/mp4": ".mp4",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-excel": ".xls",
};

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

const SPREADSHEETS = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
];

export const SERVABLE_EXTENSIONS = /\.(jpg|png|gif|webp|mp3|mp4|xlsx?)$/i;

const startsWith = (b: Buffer, bytes: number[], offset = 0) =>
  bytes.every((v, i) => b[offset + i] === v);

/** Work out the real type from the first bytes of the file, ignoring what the client claimed. */
export const detectMime = (b: Buffer): string | null => {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38]) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61)
    return "image/gif";
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8))
    return "image/webp";
  if (startsWith(b, [0x66, 0x74, 0x79, 0x70], 4)) return "video/mp4";
  if (startsWith(b, [0x49, 0x44, 0x33]) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]))
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "application/vnd.ms-excel";
  return null;
};

/** True when the real type (from bytes) agrees with the type the client claimed. */
export const mimeAgrees = (claimed: string, detected: string): boolean =>
  claimed === detected || (SPREADSHEETS.includes(claimed) && SPREADSHEETS.includes(detected));

export const readHead = async (filePath: string, length = 16): Promise<Buffer> => {
  const handle = await fs.promises.open(filePath, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};
