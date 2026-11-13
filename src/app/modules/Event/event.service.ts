import { Event, Prisma } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import prisma from "../../../shared/prisma";
import { nextDate, pacificToUtc, toPacific } from "./event.time";

const generateSlug = (text: string): string =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const AUTO_EXCERPT_LENGTH = 300;

/** A short summary: the one the admin wrote, or the start of the description. */
const excerptOf = (event: Pick<Event, "excerpt" | "description">): string | null => {
  if (event.excerpt) return event.excerpt;
  if (!event.description) return null;
  const flat = event.description.replace(/\s+/g, " ").trim();
  if (flat.length <= AUTO_EXCERPT_LENGTH) return flat;
  const cut = flat.slice(0, AUTO_EXCERPT_LENGTH);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 200))} ...`;
};

// What the public page gets. Everything an admin can see is public here except the draft flag.
const toPublic = (event: Event) => {
  const start = toPacific(event.startsAt);
  const end = toPacific(event.endsAt);
  return {
    id: event.id,
    title: event.title,
    slug: event.slug,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    excerpt: excerptOf(event),
    description: event.description,
    zoomLink: event.zoomLink,
  };
};

const toAdmin = (event: Event) => ({
  ...toPublic(event),
  excerpt: event.excerpt, // exactly what was typed, so the form shows it back as typed
  isPublished: event.isPublished,
  createdAt: event.createdAt,
  updatedAt: event.updatedAt,
});

const buildInstants = (date: string, startTime: string, endTime: string) => {
  const startsAt = pacificToUtc(date, startTime);
  const endsAt = pacificToUtc(date, endTime);
  if (!startsAt || !endsAt) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "That time does not exist in Pacific time (the clocks change that hour). Pick another time."
    );
  }
  if (endsAt <= startsAt) {
    throw new ApiError(httpStatus.BAD_REQUEST, "The end time must be after the start time.");
  }
  return { startsAt, endsAt };
};

const searchCondition = (searchTerm?: string): Prisma.EventWhereInput | undefined =>
  searchTerm
    ? {
        OR: [
          { title: { contains: searchTerm, mode: "insensitive" } },
          { excerpt: { contains: searchTerm, mode: "insensitive" } },
          { description: { contains: searchTerm, mode: "insensitive" } },
        ],
      }
    : undefined;

interface PublicFilter {
  range?: "upcoming" | "past";
  searchTerm?: string;
  fromDate?: string;
  toDate?: string;
}

const getPublicEvents = async (
  filter: PublicFilter,
  pagination: { page: number; limit: number }
) => {
  const now = new Date();
  const conditions: Prisma.EventWhereInput[] = [{ isPublished: true }];

  // An event that is still running counts as upcoming.
  if (filter.range === "upcoming") conditions.push({ endsAt: { gte: now } });
  if (filter.range === "past") conditions.push({ endsAt: { lt: now } });

  if (filter.fromDate || filter.toDate) {
    const range: Prisma.DateTimeFilter = {};
    if (filter.fromDate) {
      const from = pacificToUtc(filter.fromDate, "00:00");
      if (from) range.gte = from;
    }
    if (filter.toDate) {
      const to = pacificToUtc(nextDate(filter.toDate), "00:00");
      if (to) range.lt = to;
    }
    conditions.push({ startsAt: range });
  }

  const search = searchCondition(filter.searchTerm);
  if (search) conditions.push(search);

  const where: Prisma.EventWhereInput = { AND: conditions };
  const { page, limit } = pagination;
  const newestFirst = filter.range === "past";

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      orderBy: [{ startsAt: newestFirst ? "desc" : "asc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.event.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: events.map(toPublic) };
};

const getPublicEvent = async (slug: string) => {
  const event = await prisma.event.findFirst({ where: { slug, isPublished: true } });
  if (!event) throw new ApiError(httpStatus.NOT_FOUND, "Event not found");
  return toPublic(event);
};

const getAdminEvents = async (
  filter: { range: "upcoming" | "past" | "all"; searchTerm?: string },
  pagination: { page: number; limit: number }
) => {
  const now = new Date();
  const conditions: Prisma.EventWhereInput[] = [];
  if (filter.range === "upcoming") conditions.push({ endsAt: { gte: now } });
  if (filter.range === "past") conditions.push({ endsAt: { lt: now } });
  const search = searchCondition(filter.searchTerm);
  if (search) conditions.push(search);

  const where: Prisma.EventWhereInput = conditions.length ? { AND: conditions } : {};
  const { page, limit } = pagination;

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      orderBy: [{ startsAt: filter.range === "upcoming" ? "asc" : "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.event.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: events.map(toAdmin) };
};

interface EventInput {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  excerpt?: string | null;
  description?: string | null;
  zoomLink?: string | null;
  isPublished?: boolean;
}

const createEvent = async (payload: EventInput) => {
  const { startsAt, endsAt } = buildInstants(payload.date, payload.startTime, payload.endTime);

  // The slug is part of the public address, so it is made once and never changes.
  const base = `${generateSlug(payload.title) || "event"}-${payload.date}`;
  const taken = await prisma.event.findUnique({ where: { slug: base }, select: { id: true } });
  const slug = taken ? `${base}-${Date.now().toString(36)}` : base;

  const event = await prisma.event.create({
    data: {
      title: payload.title,
      slug,
      startsAt,
      endsAt,
      excerpt: payload.excerpt || null,
      description: payload.description || null,
      zoomLink: payload.zoomLink || null,
      isPublished: payload.isPublished ?? true,
    },
  });
  return toAdmin(event);
};

const updateEvent = async (id: string, payload: Partial<EventInput>) => {
  const existing = await prisma.event.findUnique({ where: { id } });
  if (!existing) throw new ApiError(httpStatus.NOT_FOUND, "Event not found");

  const data: Prisma.EventUpdateInput = {};
  if (payload.title !== undefined) data.title = payload.title;
  if (payload.excerpt !== undefined) data.excerpt = payload.excerpt || null;
  if (payload.description !== undefined) data.description = payload.description || null;
  if (payload.zoomLink !== undefined) data.zoomLink = payload.zoomLink || null;
  if (payload.isPublished !== undefined) data.isPublished = payload.isPublished;

  if (payload.date || payload.startTime || payload.endTime) {
    const start = toPacific(existing.startsAt);
    const end = toPacific(existing.endsAt);
    const { startsAt, endsAt } = buildInstants(
      payload.date ?? start.date,
      payload.startTime ?? start.time,
      payload.endTime ?? end.time
    );
    data.startsAt = startsAt;
    data.endsAt = endsAt;
  }

  const event = await prisma.event.update({ where: { id }, data });
  return toAdmin(event);
};

const deleteEvent = async (id: string) => {
  const existing = await prisma.event.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new ApiError(httpStatus.NOT_FOUND, "Event not found");
  await prisma.event.delete({ where: { id } });
};

// ── Calendar feed (.ics) ────────────────────────────────────────────────────────
const ICS_EVENT_LIMIT = 500;

const icsEscape = (text: string) =>
  text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// Lines longer than 75 characters must be folded onto continuation lines that start with a space.
const fold = (line: string) => {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join("\r\n");
};

const icsStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Every published event as a calendar the visitor can subscribe to. */
const buildCalendar = async (siteUrl: string) => {
  const events = await prisma.event.findMany({
    where: { isPublished: true },
    orderBy: { startsAt: "asc" },
    take: ICS_EVENT_LIMIT,
  });

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Galexis//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Galexis Events",
    "X-WR-TIMEZONE:America/Los_Angeles",
  ];

  for (const e of events) {
    const text = [excerptOf(e), e.zoomLink ? `Join: ${e.zoomLink}` : null].filter(Boolean).join("\n\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.slug}@galexis`,
      `DTSTAMP:${icsStamp(e.updatedAt)}`,
      `DTSTART:${icsStamp(e.startsAt)}`,
      `DTEND:${icsStamp(e.endsAt)}`,
      `SUMMARY:${icsEscape(e.title)}`,
      ...(text ? [`DESCRIPTION:${icsEscape(text)}`] : []),
      `URL:${e.zoomLink ?? `${siteUrl}/events`}`,
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
};

export const EventService = {
  getPublicEvents,
  getPublicEvent,
  getAdminEvents,
  createEvent,
  updateEvent,
  deleteEvent,
  buildCalendar,
};
