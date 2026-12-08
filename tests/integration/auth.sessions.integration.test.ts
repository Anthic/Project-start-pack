import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";

/**
 * Integration tests: REAL Postgres + REAL Redis, nothing mocked.
 * They check the behaviours that unit tests with mocks cannot see: races, unique constraints,
 * atomic updates and Redis-backed state.
 *
 * Run them with:  INTEGRATION=1 npm test   (CI does this against service containers).
 * Never point DATABASE_URL at a database you care about: the tests create and delete users.
 */
const run = process.env.INTEGRATION === "1";

describe.skipIf(!run)("auth sessions (integration)", () => {
  // Imported lazily so a normal `npm test` without databases never loads the real app.
  let app: any;
  let prisma: any;
  let redis: any;
  let hashPassword: (p: string) => Promise<string>;

  const email = `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = "Integration-Pass-123";
  let userId: string;

  const login = async () => {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password });
    const cookie = (res.headers["set-cookie"] as unknown as string[] | undefined)?.[0] ?? "";
    const refresh = cookie.split(";")[0].replace("token=", "");
    return { res, refresh, access: res.body?.data?.accessToken as string };
  };

  const refreshWith = (token: string) =>
    request(app).post("/api/v1/auth/refresh-token").set("x-refresh-token", token).send();

  beforeAll(async () => {
    app = (await import("../../src/app")).default;
    prisma = (await import("../../src/shared/prisma")).default;
    redis = (await import("../../src/config/redis")).default;
    hashPassword = (await import("../../src/utils/passwordHelpers")).hashPassword;

    const user = await prisma.user.create({
      data: {
        firstName: "Integration",
        email,
        password: await hashPassword(password),
        isVerified: true,
        privacyPolicyAccepted: true,
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (!run) return;
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.auditLog.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    const keys = await redis.keys(`rl:*${email}*`);
    if (keys.length) await redis.del(...keys);
  });

  it("two logins in the same second both succeed (no duplicate-token crash)", async () => {
    const [a, b] = await Promise.all([login(), login()]);
    expect(a.res.status).toBe(200);
    expect(b.res.status).toBe(200);
    expect(a.refresh).not.toBe(b.refresh);
  });

  it("concurrent refreshes with ONE token: exactly one wins, nobody is logged out", async () => {
    const { refresh } = await login();
    const before = await prisma.session.count({ where: { userId } });

    const results = await Promise.all(Array.from({ length: 6 }, () => refreshWith(refresh)));
    const ok = results.filter((r) => r.status === 200);
    const rejected = results.filter((r) => r.status === 401);

    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(5);
    // The losers were told to retry; none of them wiped the user's sessions.
    expect(rejected.every((r) => /just refreshed/i.test(r.body.message))).toBe(true);
    expect(await prisma.session.count({ where: { userId } })).toBe(before);
  });

  it("an old token replayed AFTER the grace window is treated as theft: all sessions die", async () => {
    const { refresh } = await login();
    const first = await refreshWith(refresh);
    expect(first.status).toBe(200);

    // Pretend the rotation happened a minute ago (grace window is 20 seconds).
    await prisma.session.updateMany({
      where: { userId, prevHashedToken: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });

    const versionBefore = (await prisma.user.findUnique({ where: { id: userId } })).tokenVersion;
    const replay = await refreshWith(refresh);

    expect(replay.status).toBe(401);
    expect(replay.body.message).toMatch(/reuse/i);
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
    expect((await prisma.user.findUnique({ where: { id: userId } })).tokenVersion).toBe(versionBefore + 1);
  });

  it("logout kills that device's access token immediately", async () => {
    const { refresh, access } = await login();

    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${access}`);
    expect(me.status).toBe(200);

    const out = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${access}`)
      .set("x-refresh-token", refresh)
      .send();
    expect(out.status).toBe(200);

    const after = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${access}`);
    expect(after.status).toBe(401);
  });

  it("changing the password invalidates every access token the user holds", async () => {
    const { access } = await login();

    const change = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${access}`)
      .send({ oldPassword: password, newPassword: "Another-Pass-456" });
    expect(change.status).toBe(200);

    const after = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${access}`);
    expect(after.status).toBe(401);

    // put the original password back so later tests can still log in
    await prisma.user.update({
      where: { id: userId },
      data: { password: await hashPassword(password) },
    });
  });

  it("a suspended account loses its access tokens and cannot refresh", async () => {
    const { refresh, access } = await login();

    await prisma.user.update({
      where: { id: userId },
      data: { status: "SUSPENDED", tokenVersion: { increment: 1 } },
    });

    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${access}`);
    expect([401, 403]).toContain(me.status);

    const refreshed = await refreshWith(refresh);
    expect([401, 403]).toContain(refreshed.status);

    await prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
  });

  it("registering an address that already exists answers exactly like a new registration", async () => {
    const fresh = `it-new-${Date.now()}@example.com`;
    const body = (e: string) => ({
      firstName: "Probe",
      email: e,
      password: "Probe-Pass-12345",
      privacyPolicyAccepted: true,
    });

    const existing = await request(app).post("/api/v1/auth/register").send(body(email));
    const brandNew = await request(app).post("/api/v1/auth/register").send(body(fresh));

    expect(existing.status).toBe(brandNew.status);
    expect(existing.body.message).toBe(brandNew.body.message);
    expect(Object.keys(existing.body.data).sort()).toEqual(Object.keys(brandNew.body.data).sort());

    await prisma.user.deleteMany({ where: { email: fresh } });
  });

  it("expired sessions are removed by the maintenance job", async () => {
    const { purgeExpiredSessions } = await import("../../src/workers/maintenanceWorker");
    await prisma.session.create({
      data: { userId, hashedToken: `expired-${Date.now()}`, expiresAt: new Date(Date.now() - 1000) },
    });
    const removed = await purgeExpiredSessions();
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await prisma.session.count({ where: { userId, expiresAt: { lt: new Date() } } })).toBe(0);
  });
});
