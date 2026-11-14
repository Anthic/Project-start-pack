import { BlogMediaType, BlogPost, Prisma } from "@prisma/client";
import fs from "fs";
import httpStatus from "http-status";
import config from "../../../config";
import ApiError from "../../../errors/ApiErrors";
import { deleteFromS3ByUrl } from "../../../helpers/s3Bucket/fileDeleteFromS3";
import { fileUploadToS3 } from "../../../helpers/s3Bucket/fileUploadToS3";
import prisma from "../../../shared/prisma";
import { CreateBlogPostInput, UpdateBlogPostInput } from "./blog.validation";
import {
  MAX_COVER_BYTES,
  isAudioType,
  isCoverType,
  isVideoType,
} from "./blog.upload";

export interface IBlogFiles {
  cover?: Express.Multer.File;
  media?: Express.Multer.File;
}

const slugify = (text: string) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "post";

/** "March 2026" - the label the public page prints. Dates are stored at noon UTC, so no zone shifts the month. */
export const monthLabel = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

const toDateKey = (date: Date) => date.toISOString().slice(0, 10);

const dateAtNoon = (key: string) => new Date(`${key}T12:00:00.000Z`);

/** Paragraphs are separated by a blank line in the description. */
export const splitParagraphs = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s*\r?\n\s*/g, " ").trim())
    .filter(Boolean);

/** True for a file that this app uploaded (so it is ours to delete), not for a pasted YouTube link. */
export const isOwnUpload = (url: string | null | undefined) => {
  if (!url || !config.aws.bucketName || !config.aws.region) return false;
  return url.startsWith(`https://${config.aws.bucketName}.${config.aws.region}.digitaloceanspaces.com/`);
};

const toPublic = (post: BlogPost) => ({
  id: post.id,
  title: post.title,
  slug: post.slug,
  subtitle: post.subtitle,
  description: post.description,
  paragraphs: splitParagraphs(post.description),
  mediaType: post.mediaType,
  coverUrl: post.coverUrl,
  mediaUrl: post.mediaUrl,
  duration: post.duration,
  publishedAt: post.publishedAt,
  dateLabel: monthLabel(post.publishedAt),
});

const toAdmin = (post: BlogPost) => ({
  ...toPublic(post),
  date: toDateKey(post.publishedAt),
  isPublished: post.isPublished,
  createdAt: post.createdAt,
  updatedAt: post.updatedAt,
});

const discardTempFiles = (files?: IBlogFiles) => {
  for (const file of [files?.cover, files?.media]) {
    if (file?.path && fs.existsSync(file.path)) {
      try {
        fs.unlinkSync(file.path);
      } catch {
        // a leftover temp file is harmless
      }
    }
  }
};

const bestEffortDelete = async (urls: (string | null | undefined)[]) => {
  for (const url of urls) {
    if (!isOwnUpload(url)) continue;
    try {
      await deleteFromS3ByUrl(url as string);
    } catch {
      // the post is already saved; an orphaned file is not worth failing the request
    }
  }
};

/** Checks the files before anything is uploaded. */
const assertFiles = (files: IBlogFiles | undefined, mediaType: BlogMediaType) => {
  if (files?.cover) {
    if (!isCoverType(files.cover.mimetype)) {
      throw new ApiError(httpStatus.BAD_REQUEST, "The cover must be a JPG, PNG, WebP or GIF picture");
    }
    if (files.cover.size > MAX_COVER_BYTES) {
      throw new ApiError(httpStatus.BAD_REQUEST, "The cover picture is larger than 10 MB");
    }
  }
  if (files?.media) {
    const audio = isAudioType(files.media.mimetype);
    const video = isVideoType(files.media.mimetype);
    if (mediaType === "AUDIO" && !audio) {
      throw new ApiError(httpStatus.BAD_REQUEST, "This post is an audio post, so the file must be an audio file");
    }
    if (mediaType === "VIDEO" && !video) {
      throw new ApiError(httpStatus.BAD_REQUEST, "This post is a video post, so the file must be a video file");
    }
  }
};

const uploadFile = (file: Express.Multer.File, slug: string, folder: string) =>
  fileUploadToS3(slug, folder, file.originalname, file.mimetype, file.path);

const searchCondition = (term?: string): Prisma.BlogPostWhereInput | null =>
  term
    ? {
        OR: [
          { title: { contains: term, mode: "insensitive" } },
          { subtitle: { contains: term, mode: "insensitive" } },
          { description: { contains: term, mode: "insensitive" } },
        ],
      }
    : null;

const getPublicPosts = async (
  filter: { mediaType?: BlogMediaType },
  pagination: { page: number; limit: number }
) => {
  const where: Prisma.BlogPostWhereInput = {
    isPublished: true,
    ...(filter.mediaType ? { mediaType: filter.mediaType } : {}),
  };
  const { page, limit } = pagination;

  const [posts, total] = await Promise.all([
    prisma.blogPost.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.blogPost.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: posts.map(toPublic) };
};

const getAdminPosts = async (
  filter: { mediaType?: BlogMediaType; searchTerm?: string },
  pagination: { page: number; limit: number }
) => {
  const conditions: Prisma.BlogPostWhereInput[] = [];
  if (filter.mediaType) conditions.push({ mediaType: filter.mediaType });
  const search = searchCondition(filter.searchTerm);
  if (search) conditions.push(search);
  const where: Prisma.BlogPostWhereInput = conditions.length ? { AND: conditions } : {};
  const { page, limit } = pagination;

  const [posts, total] = await Promise.all([
    prisma.blogPost.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.blogPost.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: posts.map(toAdmin) };
};

const createBlogPost = async (payload: CreateBlogPostInput, files?: IBlogFiles) => {
  try {
    assertFiles(files, payload.mediaType);

    let slug = slugify(payload.title);
    if (await prisma.blogPost.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${slug}-${Date.now()}`;
    }

    const coverUrl = files?.cover ? await uploadFile(files.cover, slug, "blog/covers") : null;
    let mediaUrl: string | null = payload.mediaUrl ?? null;
    if (files?.media) {
      try {
        mediaUrl = await uploadFile(files.media, slug, "blog/media");
      } catch (error) {
        await bestEffortDelete([coverUrl]);
        throw error;
      }
    }

    try {
      const post = await prisma.blogPost.create({
        data: {
          title: payload.title,
          slug,
          subtitle: payload.subtitle ?? null,
          description: payload.description,
          mediaType: payload.mediaType,
          coverUrl,
          mediaUrl,
          duration: payload.duration ?? null,
          publishedAt: payload.publishedAt ? dateAtNoon(payload.publishedAt) : new Date(),
          isPublished: payload.isPublished ?? true,
        },
      });
      return toAdmin(post);
    } catch (error) {
      // Nothing was saved, so do not leave the uploaded files behind.
      await bestEffortDelete([coverUrl, files?.media ? mediaUrl : null]);
      throw error;
    }
  } finally {
    discardTempFiles(files);
  }
};

const updateBlogPost = async (id: string, payload: UpdateBlogPostInput, files?: IBlogFiles) => {
  try {
    const existing = await prisma.blogPost.findUnique({ where: { id } });
    if (!existing) throw new ApiError(httpStatus.NOT_FOUND, "Blog post not found");

    const mediaType = payload.mediaType ?? existing.mediaType;
    assertFiles(files, mediaType);

    const data: Prisma.BlogPostUpdateInput = {};
    if (payload.title !== undefined) data.title = payload.title;
    if (payload.subtitle !== undefined) data.subtitle = payload.subtitle;
    if (payload.description !== undefined) data.description = payload.description;
    if (payload.duration !== undefined) data.duration = payload.duration;
    if (payload.isPublished !== undefined) data.isPublished = payload.isPublished;
    if (payload.publishedAt) data.publishedAt = dateAtNoon(payload.publishedAt);
    if (payload.mediaType !== undefined) data.mediaType = payload.mediaType;

    const toDelete: (string | null)[] = [];
    const uploaded: string[] = [];

    // Cover: a new file replaces it, "removeCover" clears it.
    if (files?.cover) {
      const url = await uploadFile(files.cover, existing.slug, "blog/covers");
      uploaded.push(url);
      data.coverUrl = url;
      toDelete.push(existing.coverUrl);
    } else if (payload.removeCover) {
      data.coverUrl = null;
      toDelete.push(existing.coverUrl);
    }

    // Media: a new file wins over a pasted link, which wins over "removeMedia".
    if (files?.media) {
      try {
        const url = await uploadFile(files.media, existing.slug, "blog/media");
        uploaded.push(url);
        data.mediaUrl = url;
        toDelete.push(existing.mediaUrl);
      } catch (error) {
        await bestEffortDelete(uploaded);
        throw error;
      }
    } else if (payload.mediaUrl !== undefined && payload.mediaUrl !== existing.mediaUrl) {
      data.mediaUrl = payload.mediaUrl;
      toDelete.push(existing.mediaUrl);
    } else if (payload.removeMedia) {
      data.mediaUrl = null;
      toDelete.push(existing.mediaUrl);
    }

    let post: BlogPost;
    try {
      post = await prisma.blogPost.update({ where: { id }, data });
    } catch (error) {
      await bestEffortDelete(uploaded);
      throw error;
    }

    // The old files go only after the new post is saved.
    await bestEffortDelete(toDelete);
    return toAdmin(post);
  } finally {
    discardTempFiles(files);
  }
};

const deleteBlogPost = async (id: string) => {
  const existing = await prisma.blogPost.findUnique({ where: { id } });
  if (!existing) throw new ApiError(httpStatus.NOT_FOUND, "Blog post not found");
  await prisma.blogPost.delete({ where: { id } });
  await bestEffortDelete([existing.coverUrl, existing.mediaUrl]);
  return { id };
};

export const BlogService = {
  getPublicPosts,
  getAdminPosts,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
};
