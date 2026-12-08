import crypto from "crypto";
import { NextFunction, Request, Response } from "express";

// Compare SHA-256 digests so the comparison is constant-time and length-independent.
const safeEqual = (a: string, b: string): boolean => {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
};

/** HTTP Basic auth gate for operator-only pages (e.g. the queue dashboard). Always use over HTTPS. */
export const basicAuth =
  (user: string, password: string) =>
  (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";

    if (header.startsWith("Basic ")) {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
      const sep = decoded.indexOf(":");

      if (sep > -1) {
        // Evaluate both so timing does not reveal which half was wrong.
        const userOk = safeEqual(decoded.slice(0, sep), user);
        const passOk = safeEqual(decoded.slice(sep + 1), password);
        if (userOk && passOk) return next();
      }
    }

    res.set("WWW-Authenticate", 'Basic realm="Queue Admin", charset="UTF-8"');
    res.status(401).json({ success: false, message: "Authentication required" });
  };
