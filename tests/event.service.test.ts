import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/shared/prisma", () => ({
  default: {
    event: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import prisma from "../src/shared/prisma";
import { EventService } from "../src/app/modules/Event/event.service";
import { EventValidation } from "../src/app/modules/Event/event.validation";

const db = (prisma as any).event;

const row = (over: Record<string, unknown> = {}) => ({
  id: "ev_1",
  title: "Ask Galexis",
  slug: "ask-galexis-2021-06-06",
  startsAt: new Date("2021-06-06T22:00:00.000Z"),
  endsAt: new Date("2021-06-07T00:30:00.000Z"),
  excerpt: null,
  description: "A live Q&A, with music.",
  zoomLink: null,
  isPublished: true,
  createdAt: new Date("2021-01-01T00:00:00.000Z"),
  updatedAt: new Date("2021-01-02T00:00:00.000Z"),
  ...over,
});

const body = (over: Record<string, unknown> = {}) => ({
  body: { title: "Healing", date: "2026-12-05", startTime: "15:00", endTime: "17:00", ...over },
});

describe("Event validation", () => {
  const create = EventValidation.createEventValidationSchema;

  it("accepts an event without any link", () => {
    expect(create.safeParse(body()).success).toBe(true);
  });

  it("turns an empty link into nothing", () => {
    const parsed = create.parse(body({ zoomLink: "  " }));
    expect(parsed.body.zoomLink).toBeNull();
  });

  it("accepts a normal Zoom link", () => {
    expect(create.safeParse(body({ zoomLink: "https://zoom.us/j/123456789" })).success).toBe(true);
  });

  it("rejects a link that is not a web address, such as javascript:", () => {
    expect(create.safeParse(body({ zoomLink: "javascript:alert(1)" })).success).toBe(false);
    expect(create.safeParse(body({ zoomLink: "ftp://example.com/file" })).success).toBe(false);
  });

  it("rejects a date that does not exist and a badly written time", () => {
    expect(create.safeParse(body({ date: "2026-02-30" })).success).toBe(false);
    expect(create.safeParse(body({ startTime: "3pm" })).success).toBe(false);
  });
});

describe("Event service", () => {
  beforeEach(() => vi.clearAllMocks());

  it("stores Pacific times as UTC and makes a dated slug", async () => {
    db.findUnique.mockResolvedValue(null);
    db.create.mockImplementation(async ({ data }: any) => row({ ...data }));

    await EventService.createEvent({
      title: "Healing the Ego",
      date: "2026-12-05",
      startTime: "15:00",
      endTime: "17:30",
    });

    const data = db.create.mock.calls[0][0].data;
    expect(data.startsAt.toISOString()).toBe("2026-12-05T23:00:00.000Z");
    expect(data.endsAt.toISOString()).toBe("2026-12-06T01:30:00.000Z");
    expect(data.slug).toBe("healing-the-ego-2026-12-05");
    expect(data.isPublished).toBe(true);
  });

  it("refuses an end time that is not after the start time", async () => {
    await expect(
      EventService.createEvent({ title: "Nope", date: "2026-12-05", startTime: "17:00", endTime: "17:00" })
    ).rejects.toThrow("end time must be after");
    expect(db.create).not.toHaveBeenCalled();
  });

  it("refuses a time that the clock change skips", async () => {
    await expect(
      EventService.createEvent({ title: "Nope", date: "2021-03-14", startTime: "02:30", endTime: "03:30" })
    ).rejects.toThrow("does not exist in Pacific time");
  });

  it("keeps the other times when only the date changes", async () => {
    db.findUnique.mockResolvedValue(row());
    db.update.mockImplementation(async ({ data }: any) => row({ ...data }));

    await EventService.updateEvent("ev_1", { date: "2021-06-13" });

    const data = db.update.mock.calls[0][0].data;
    expect(data.startsAt.toISOString()).toBe("2021-06-13T22:00:00.000Z");
    expect(data.endsAt.toISOString()).toBe("2021-06-14T00:30:00.000Z");
  });

  it("answers 404 when editing or deleting an event that is gone", async () => {
    db.findUnique.mockResolvedValue(null);
    await expect(EventService.updateEvent("x", { title: "New title" })).rejects.toThrow("Event not found");
    await expect(EventService.deleteEvent("x")).rejects.toThrow("Event not found");
  });
});

describe("Public events", () => {
  beforeEach(() => vi.clearAllMocks());

  it("only asks for published events and hides the draft flag", async () => {
    db.findMany.mockResolvedValue([row()]);
    db.count.mockResolvedValue(1);

    const result = await EventService.getPublicEvents({ range: "past" }, { page: 1, limit: 10 });

    const where = db.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain('"isPublished":true');
    expect(result.meta).toEqual({ page: 1, limit: 10, total: 1 });
    expect(result.data[0]).not.toHaveProperty("isPublished");
    expect(result.data[0]).toMatchObject({ date: "2021-06-06", startTime: "15:00", endTime: "17:30" });
  });

  it("lists upcoming events soonest first and past events newest first", async () => {
    db.findMany.mockResolvedValue([]);
    db.count.mockResolvedValue(0);

    await EventService.getPublicEvents({ range: "upcoming" }, { page: 1, limit: 10 });
    expect(db.findMany.mock.calls[0][0].orderBy[0]).toEqual({ startsAt: "asc" });

    await EventService.getPublicEvents({ range: "past" }, { page: 1, limit: 10 });
    expect(db.findMany.mock.calls[1][0].orderBy[0]).toEqual({ startsAt: "desc" });
  });

  it("shows the start of the description when no summary was written", async () => {
    const long = `${"word ".repeat(100)}end`;
    db.findMany.mockResolvedValue([row({ description: long })]);
    db.count.mockResolvedValue(1);

    const { data } = await EventService.getPublicEvents({}, { page: 1, limit: 10 });
    expect(data[0].excerpt?.endsWith("...")).toBe(true);
    expect((data[0].excerpt ?? "").length).toBeLessThan(320);
  });

  it("answers 404 for a draft or unknown event", async () => {
    db.findFirst.mockResolvedValue(null);
    await expect(EventService.getPublicEvent("draft-event")).rejects.toThrow("Event not found");
    expect(db.findFirst.mock.calls[0][0].where).toEqual({ slug: "draft-event", isPublished: true });
  });
});

describe("Calendar feed", () => {
  it("lists events in UTC with the text escaped and the join link included", async () => {
    db.findMany.mockResolvedValue([
      row({ title: "Love, Light; Healing", zoomLink: "https://zoom.us/j/1" }),
    ]);

    const ics = await EventService.buildCalendar("https://example.com");

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20210606T220000Z");
    expect(ics).toContain("DTEND:20210607T003000Z");
    expect(ics).toContain("SUMMARY:Love\\, Light\\; Healing");
    expect(ics).toContain("Join: https://zoom.us/j/1");
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });
});
