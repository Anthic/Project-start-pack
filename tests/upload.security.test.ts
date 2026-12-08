import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import request from "supertest";
import fs from "fs";
import path from "path";
import { imageUploadSingle, MAX_UPLOAD_BYTES } from "../src/helpers/file/fileUploader";
import { serveUploads } from "../src/app/middlewares/serveUploads";
import { detectMime } from "../src/helpers/file/fileTypes";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const HTML = Buffer.from("<html><script>alert(document.cookie)</script></html>");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
const uploads = path.join(process.cwd(), "uploads");

// minimal app: the same upload chain the user route uses + the same static serving as app.ts
const app = express();
app.post("/up", ...imageUploadSingle("image"), (req, res) => {
  res.json({ filename: req.file?.filename });
});
app.use("/uploads", serveUploads);
app.use((err: any, _req: any, res: any, _next: any) => res.status(err.statusCode ?? 500).json({ message: err.message }));

const created: string[] = [];
afterAll(() => created.forEach((f) => fs.rmSync(path.join(uploads, f), { force: true })));

describe("H2: uploads", () => {
  it("detects real types from the first bytes", () => {
    expect(detectMime(PNG)).toBe("image/png");
    expect(detectMime(HTML)).toBeNull();
    expect(detectMime(SVG)).toBeNull();
  });

  it("accepts a real PNG and stores it under a server-made name, not the client's", async () => {
    const res = await request(app).post("/up").attach("image", PNG, { filename: "../../evil name.html", contentType: "image/png" });
    expect(res.status).toBe(200);
    created.push(res.body.filename);
    expect(res.body.filename).toMatch(/^[0-9a-f-]{36}\.png$/);
  });

  it("rejects HTML sent as image/png (the probe from the review) and leaves nothing on disk", async () => {
    const before = fs.readdirSync(uploads).length;
    const res = await request(app).post("/up").attach("image", HTML, { filename: "x.html", contentType: "image/png" });
    expect(res.status).toBe(400);
    expect(fs.readdirSync(uploads).length).toBe(before);
  });

  it("rejects SVG whether it is declared as svg or as png", async () => {
    const asSvg = await request(app).post("/up").attach("image", SVG, { filename: "a.svg", contentType: "image/svg+xml" });
    expect(asSvg.status).toBe(400);
    const asPng = await request(app).post("/up").attach("image", SVG, { filename: "a.png", contentType: "image/png" });
    expect(asPng.status).toBe(400);
  });

  it("rejects a file over the size limit with 413", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_UPLOAD_BYTES)]);
    const res = await request(app).post("/up").attach("image", big, { filename: "big.png", contentType: "image/png" });
    expect(res.status).toBe(413);
  });

  describe("serving /uploads", () => {
    beforeAll(() => {
      fs.writeFileSync(path.join(uploads, "old-attack.html"), HTML);
      fs.writeFileSync(path.join(uploads, "old-attack.svg"), SVG);
      fs.writeFileSync(path.join(uploads, "ok-test.png"), PNG);
      created.push("old-attack.html", "old-attack.svg", "ok-test.png");
    });

    it("does not serve html or svg that is already on disk", async () => {
      expect((await request(app).get("/uploads/old-attack.html")).status).toBe(404);
      expect((await request(app).get("/uploads/old-attack.svg")).status).toBe(404);
    });

    it("serves images with nosniff and a sandboxing CSP", async () => {
      const res = await request(app).get("/uploads/ok-test.png");
      expect(res.status).toBe(200);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["content-security-policy"]).toContain("sandbox");
    });

    it("does not list the directory or escape it", async () => {
      expect((await request(app).get("/uploads/")).status).toBe(404);
      expect((await request(app).get("/uploads/..%2f..%2fpackage.json")).status).not.toBe(200);
    });
  });
});
