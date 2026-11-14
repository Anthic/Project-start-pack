import { AlertSeverity, AlertStatus, Prisma } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";
import { Sentry } from "../../../utils/sentry";
import config from "../../../config";
import { forget, memo } from "../../../utils/ttlCache";
import { OutboxService } from "../Outbox/outbox.service";
import { IAlertThresholds, IFinding, RULES } from "./alert.rules";

const SETTINGS_ID = "default";
const RESOLVED_RETENTION_MS = 30 * 24 * 3600_000;
const DEFAULT_TO = "daniel@danielthehealer.com";

const getSettings = async () => {
  const row = await prisma.alertSetting.findUnique({ where: { id: SETTINGS_ID } });
  return row ?? prisma.alertSetting.create({ data: { id: SETTINGS_ID } });
};

const updateSettings = async (input: Partial<IAlertThresholds> & { notifyEmail?: string | null }) =>
  prisma.alertSetting.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, ...input },
    update: input,
  });

const emailBody = (rows: { severity: AlertSeverity; message: string }[]) => {
  const frontend = config.url.frontend_url?.replace(/\/$/, "") ?? "";
  return [
    `${rows.length} new alert${rows.length === 1 ? "" : "s"} on the shop:`,
    "",
    ...rows.map((r) => `[${r.severity}] ${r.message}`),
    "",
    frontend ? `Open the alerts page: ${frontend}/admin/alerts` : "",
  ].join("\n");
};

/**
 * Runs every rule, upserts what it finds, closes what has cleared, and sends one email
 * for alerts that have not been mailed yet. A rule that throws leaves its own alerts
 * untouched and does not stop the others.
 */
const evaluate = async (now: Date = new Date()) => {
  const settings = await getSettings();
  const thresholds: IAlertThresholds = {
    linkOverdueHours: settings.linkOverdueHours,
    pendingStuckMinutes: settings.pendingStuckMinutes,
    noSalesDays: settings.noSalesDays,
  };

  let opened = 0;
  let resolved = 0;

  for (const rule of RULES) {
    let findings: IFinding[];
    try {
      findings = await rule.run(now, thresholds);
    } catch (err) {
      logger.error(`Alert rule ${rule.name} failed: ${err instanceof Error ? err.message : err}`);
      Sentry.captureException(err);
      continue;
    }

    for (const f of findings) {
      const existing = await prisma.alert.findUnique({ where: { dedupeKey: f.dedupeKey } });
      if (!existing) {
        await prisma.alert.create({
          data: {
            type: f.type, severity: f.severity, dedupeKey: f.dedupeKey, orderId: f.orderId ?? null,
            message: f.message, meta: f.meta, firstSeenAt: now, lastSeenAt: now,
          },
        });
        opened++;
      } else if (existing.status === AlertStatus.RESOLVED) {
        await prisma.alert.update({
          where: { id: existing.id },
          data: { status: AlertStatus.OPEN, resolvedAt: null, notifiedAt: null, severity: f.severity, message: f.message, lastSeenAt: now },
        });
        opened++;
      } else {
        await prisma.alert.update({
          where: { id: existing.id },
          data: { severity: f.severity, message: f.message, lastSeenAt: now },
        });
      }
    }

    const keys = findings.map((f) => f.dedupeKey);
    const closed = await prisma.alert.updateMany({
      where: { type: rule.name, status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] }, dedupeKey: { notIn: keys } },
      data: { status: AlertStatus.RESOLVED, resolvedAt: now },
    });
    resolved += closed.count;
  }

  const toMail = await prisma.alert.findMany({
    where: { status: AlertStatus.OPEN, notifiedAt: null, severity: { in: [AlertSeverity.WARNING, AlertSeverity.CRITICAL] } },
    orderBy: [{ severity: "desc" }, { firstSeenAt: "asc" }],
    take: 50,
    select: { id: true, severity: true, message: true },
  });
  if (toMail.length > 0) {
    const to = settings.notifyEmail || config.emailSender.order_copy_email || DEFAULT_TO;
    try {
      await OutboxService.enqueueAlertEmail({
        to,
        subject: `Shop alert: ${toMail.length} new issue${toMail.length === 1 ? "" : "s"}`,
        text: emailBody(toMail),
      });
      await prisma.alert.updateMany({ where: { id: { in: toMail.map((a) => a.id) } }, data: { notifiedAt: now } });
    } catch (err) {
      logger.error(`Could not queue the alert email: ${err instanceof Error ? err.message : err}`);
      Sentry.captureException(err);
    }
  }

  await prisma.alert.deleteMany({
    where: { status: AlertStatus.RESOLVED, resolvedAt: { lt: new Date(now.getTime() - RESOLVED_RETENTION_MS) } },
  });

  forget("alerts:");
  if (opened || resolved) logger.info(`Alerts evaluated: opened=${opened} resolved=${resolved}`);
  return { opened, resolved };
};

const list = async (status: "open" | "resolved" | "all", page: number, limit: number) => {
  const where: Prisma.AlertWhereInput =
    status === "open"
      ? { status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] } }
      : status === "resolved"
        ? { status: AlertStatus.RESOLVED }
        : {};
  const [data, total] = await Promise.all([
    prisma.alert.findMany({
      where,
      orderBy: [{ status: "asc" }, { severity: "desc" }, { lastSeenAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.alert.count({ where }),
  ]);
  return { data, meta: { page, limit, total } };
};

/** Numbers for the nav badge: acknowledged alerts no longer count. */
const summary = () => memo("alerts:summary", 10_000, buildSummary);

const buildSummary = async () => {
  const grouped = await prisma.alert.groupBy({
    by: ["severity"],
    where: { status: AlertStatus.OPEN },
    _count: { _all: true },
  });
  const count = (s: AlertSeverity) => grouped.find((g) => g.severity === s)?._count._all ?? 0;
  const critical = count(AlertSeverity.CRITICAL);
  const warning = count(AlertSeverity.WARNING);
  const info = count(AlertSeverity.INFO);
  return { open: critical + warning + info, critical, warning, info };
};

const acknowledge = async (id: string, adminUserId: string) => {
  const done = await prisma.alert.updateMany({
    where: { id, status: AlertStatus.OPEN },
    data: { status: AlertStatus.ACKNOWLEDGED, acknowledgedById: adminUserId },
  });
  forget("alerts:");
  const alert = await prisma.alert.findUnique({ where: { id } });
  if (!alert) throw new ApiError(httpStatus.NOT_FOUND, "Alert not found");
  if (done.count === 0 && alert.status === AlertStatus.RESOLVED) {
    throw new ApiError(httpStatus.CONFLICT, "This alert is already resolved");
  }
  return alert;
};

const INTERVAL_MS = 5 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;
let firstRun: NodeJS.Timeout | null = null;
let running = false;

const runSafely = () => {
  if (running) return;
  running = true;
  evaluate()
    .catch((err) => {
      logger.error(`Alert job failed: ${err instanceof Error ? err.message : err}`);
      Sentry.captureException(err);
    })
    .finally(() => {
      running = false;
    });
};

const startAlertJob = () => {
  if (timer) return;
  firstRun = setTimeout(runSafely, 45 * 1000);
  timer = setInterval(runSafely, INTERVAL_MS);
  logger.info("Alert evaluator started");
};

const stopAlertJob = () => {
  if (timer) clearInterval(timer);
  if (firstRun) clearTimeout(firstRun);
  timer = null;
  firstRun = null;
};

export const AlertService = {
  evaluate, list, summary, acknowledge, getSettings, updateSettings, startAlertJob, stopAlertJob,
};
