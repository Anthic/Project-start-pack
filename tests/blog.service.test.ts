import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/shared/prisma", () => ({
  default: {
    blogPost: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));
vi.mock("../src/helpers/s3Bucket/fileUploadToS3", () => ({
  fileUploadToS3: vi.fn(async (_slug: string, folder: string) => `https://bucket.fra1.digitaloceanspaces.com/${folder}/new.bin`),
}));
vi.mock("../src/helpers/s3Bucket/fileDeleteFromS3", () => ({
  deleteFromS3ByUrl: vi.fn(async () => undefined),
}));
vi.mock("../src/config", () => ({
  default: { aws: { bucketName: "bucket", region: "fra1" } },
}));

import prisma from "../src/shared/prisma";
import { fileUploadToS3 } from "../src/helpers/s3Bucket/fileUploadToS3";
import { deleteFromS3ByUrl } from "../src/helpers/s3Bucket/fileDeleteFromS3";
import { BlogService, isOwnUpload, monthLabel, splitParagraphs } from "../src/app/modules/Blog/blog.service";
import { BlogValidation } from "../src/app/modules/Blog/blog.validation";

const db = (prisma as any).blogPost;
const OWN = "https://bucket.fra1.digitaloceanspaces.com/blog/media/old.mp3";

const row = (over: Record<string, unknown> = {}) => ({
  id: "bp_1",
  title: "Audio blog March 2026",
  slug: "audio-blog-march-2026",
  subtitle: null,
  description: "First paragraph.\n\nSecond paragraph.",
  mediaType: "AUDIO",
  coverUrl: null,
  mediaUrl: null,
  duration: "24:18",
  publishedAt: new Date("2026-03-01T12:00:00.000Z"),
  isPublished: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  ...over,
});

const file = (mimetype: string, size = 1000) =>
  ({ originalname: "x", mimetype, size, path: "/nonexistent/tmp-file" }) as Express.Multer.File;

beforeEach(() => vi.clearAllMocks());

describe("Blog helpers", () => {
  it("prints the month and year of the stored date", () => {
    expect(monthLabel(new Date("2026-03-01T12:00:00.000Z"))).toBe("March 2026");
    expect(monthLabel(new Date("2025-12-31T12:00:00.000Z"))).toBe("December 2025");
  });

  it("splits a description into paragraphs at blank lines", () => {
    expect(splitParagraphs("One\nstill one.\n\n\nTwo.")).toEqual(["One still one.", "Two."]);
    expect(splitParagraphs("  ")).toEqual([]);
  });

  it("recognises only its own storage address as an upload", () => {
    expect(isOwnUpload(OWN)).toBe(true);
    expect(isOwnUpload("https://www.youtube.com/watch?v=abc")).toBe(false);
    expect(isOwnUpload(null)).toBe(false);
  });
});

describe("Blog validation", () => {
  const create = BlogValidation.createBlogPostValidationSchema;
  const base = { title: "T", description: "D" };

  it("accepts the smallest valid post and defaults to audio", () => {
    const parsed = create.parse(base);
    expect(parsed.mediaType).toBe("AUDIO");
  });

  it("requires a title and a description", () => {
    expect(create.safeParse({ description: "D" }).success).toBe(false);
    expect(create.safeParse({ title: "T" }).success).toBe(false);
  });

  it("accepts web links and rejects anything else", () => {
    expect(create.safeParse({ ...base, mediaUrl: "https://youtu.be/abc" }).success).toBe(true);
    expect(create.safeParse({ ...base, mediaUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(create.safeParse({ ...base, mediaUrl: "ftp://x.com/a.mp3" }).success).toBe(false);
    expect(create.parse({ ...base, mediaUrl: "  " }).mediaUrl).toBeNull();
  });

  it("checks that the date exists", () => {
    expect(create.safeParse({ ...base, publishedAt: "2026-03-15" }).success).toBe(true);
    expect(create.safeParse({ ...base, publishedAt: "2026-02-31" }).success).toBe(false);
  });

  it("reads form-style booleans", () => {
    expect(create.parse({ ...base, isPublished: "false" }).isPublished).toBe(false);
  });
});

describe("Blog service", () => {
  it("lists published posts newest first with paragraphs and a date label", async () => {
    db.findMany.mockResolvedValue([row()]);
    db.count.mockResolvedValue(1);
    const result = await BlogService.getPublicPosts({}, { page: 1, limit: 50 });
    expect(db.findMany.mock.calls[0][0].where).toEqual({ isPublished: true });
    expect(db.findMany.mock.calls[0][0].orderBy[0]).toEqual({ publishedAt: "desc" });
    expect(result.data[0].paragraphs).toEqual(["First paragraph.", "Second paragraph."]);
    expect(result.data[0].dateLabel).toBe("March 2026");
    expect(result.meta.total).toBe(1);
  });

  it("never exposes draft fields on the public list", async () => {
    db.findMany.mockResolvedValue([row()]);
    db.count.mockResolvedValue(1);
    const result = await BlogService.getPublicPosts({}, { page: 1, limit: 50 });
    expect(result.data[0]).not.toHaveProperty("isPublished");
    expect(result.data[0]).not.toHaveProperty("createdAt");
  });

  it("creates a post with an uploaded cover and audio file", async () => {
    db.findUnique.mockResolvedValue(null);
    db.create.mockImplementation(async ({ data }: any) => row({ ...data }));
    const result = await BlogService.createBlogPost(
      { title: "New post", description: "Hello", mediaType: "AUDIO" } as any,
      { cover: file("image/png"), media: file("audio/mpeg") }
    );
    expect(fileUploadToS3).toHaveBeenCalledTimes(2);
    expect(db.create.mock.calls[0][0].data.coverUrl).toContain("blog/covers");
    expect(db.create.mock.calls[0][0].data.mediaUrl).toContain("blog/media");
    expect(result.slug).toBe("new-post");
  });

  it("keeps a pasted link when no file is uploaded", async () => {
    db.findUnique.mockResolvedValue(null);
    db.create.mockImplementation(async ({ data }: any) => row({ ...data }));
    await BlogService.createBlogPost(
      { title: "Linked", description: "Hello", mediaType: "VIDEO", mediaUrl: "https://youtu.be/abc" } as any
    );
    expect(fileUploadToS3).not.toHaveBeenCalled();
    expect(db.create.mock.calls[0][0].data.mediaUrl).toBe("https://youtu.be/abc");
  });

  it("refuses a video file on an audio post, before uploading anything", async () => {
    await expect(
      BlogService.createBlogPost({ title: "T", description: "D", mediaType: "AUDIO" } as any, {
        media: file("video/mp4"),
      })
    ).rejects.toThrow(/audio/i);
    expect(fileUploadToS3).not.toHaveBeenCalled();
  });

  it("refuses a cover that is not a picture or is too large", async () => {
    await expect(
      BlogService.createBlogPost({ title: "T", description: "D", mediaType: "AUDIO" } as any, {
        cover: file("application/pdf"),
      })
    ).rejects.toThrow(/cover/i);
    await expect(
      BlogService.createBlogPost({ title: "T", description: "D", mediaType: "AUDIO" } as any, {
        cover: file("image/png", 11 * 1024 * 1024),
      })
    ).rejects.toThrow(/10 MB/);
  });

  it("removes the uploaded files again when saving the post fails", async () => {
    db.findUnique.mockResolvedValue(null);
    db.create.mockRejectedValue(new Error("db down"));
    await expect(
      BlogService.createBlogPost({ title: "T", description: "D", mediaType: "AUDIO" } as any, {
        cover: file("image/png"),
      })
    ).rejects.toThrow("db down");
    expect(deleteFromS3ByUrl).toHaveBeenCalledTimes(1);
  });

  it("deletes the old file only after a replacement is saved", async () => {
    db.findUnique.mockResolvedValue(row({ mediaUrl: OWN }));
    db.update.mockImplementation(async ({ data }: any) => row({ ...data }));
    await BlogService.updateBlogPost("bp_1", {} as any, { media: file("audio/mpeg") });
    expect(db.update).toHaveBeenCalled();
    expect(deleteFromS3ByUrl).toHaveBeenCalledWith(OWN);
  });

  it("never tries to delete a pasted link from storage", async () => {
    db.findUnique.mockResolvedValue(row({ mediaUrl: "https://youtu.be/abc" }));
    db.update.mockImplementation(async ({ data }: any) => row({ ...data }));
    await BlogService.updateBlogPost("bp_1", { removeMedia: true } as any);
    expect(db.update.mock.calls[0][0].data.mediaUrl).toBeNull();
    expect(deleteFromS3ByUrl).not.toHaveBeenCalled();
  });

  it("returns 404 for a post that does not exist", async () => {
    db.findUnique.mockResolvedValue(null);
    await expect(BlogService.updateBlogPost("nope", {} as any)).rejects.toThrow(/not found/i);
    await expect(BlogService.deleteBlogPost("nope")).rejects.toThrow(/not found/i);
  });

  it("deletes a post together with its own uploaded files", async () => {
    db.findUnique.mockResolvedValue(row({ mediaUrl: OWN, coverUrl: "/images/b-1.png" }));
    db.delete.mockResolvedValue(row());
    await BlogService.deleteBlogPost("bp_1");
    expect(db.delete).toHaveBeenCalled();
    expect(deleteFromS3ByUrl).toHaveBeenCalledTimes(1);
    expect(deleteFromS3ByUrl).toHaveBeenCalledWith(OWN);
  });
});
