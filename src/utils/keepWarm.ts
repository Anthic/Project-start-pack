import prisma from "../shared/prisma";
import logger from "./logger";

// Neon pauses an idle database after about 5 minutes, and the first query after a pause waits
// for it to wake up. A light query every 4 minutes keeps it awake while the server runs.
const INTERVAL_MS = 4 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;

export const startKeepWarm = () => {
  if (timer) return;
  const ping = () => prisma.$queryRaw`SELECT 1`.catch((err: unknown) => logger.warn(`Database keep-warm ping failed: ${err instanceof Error ? err.message : err}`));
  ping();
  timer = setInterval(ping, INTERVAL_MS);
  timer.unref();
};

export const stopKeepWarm = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
