/** Isolate Bun's process-wide module mocks; all credentials and database results are fake. */
import { mock } from "bun:test";
import { NextRequest } from "next/server";

process.env.MONGODB_URI = "mongodb://probe.invalid:27017/invoicey";
process.env.FIREBASE_ADMIN_CREDENTIALS = "fictional";
process.env.GEMINI_API_KEY = "fictional";

const secret = "fictional-cron-secret-123";
const sensitive = "fictional-sensitive-db-exception";
let connects = 0;
let pings = 0;
let connectBehavior: "ok" | "error" | "delay" = "ok";
let pingBehavior: "ok" | "error" | "delay" = "ok";
let releaseConnect: (() => void) | undefined;
let releasePing: (() => void) | undefined;
const commands: unknown[] = [];
const logs: string[] = [];
const fake = {
  connect: async () => {
    connects++;
    if (connectBehavior === "error") throw new Error(sensitive);
    if (connectBehavior === "delay") {
      await new Promise<void>((resolve) => { releaseConnect = resolve; });
    }
    return fake;
  },
  connection: {
    db: {
      admin: () => ({
        command: async (document: unknown) => {
          pings++;
          commands.push(document);
          if (pingBehavior === "error") throw new Error(sensitive);
          if (pingBehavior === "delay") {
            await new Promise<void>((resolve) => { releasePing = resolve; });
          }
          return { ok: 1 };
        },
      }),
    },
  },
};
mock.module("mongoose", () => ({ default: fake }));
mock.module("@/lib/server/log", () => ({ clientIp: () => "198.51.100.91" }));
mock.module("@/lib/firebase-admin", () => ({ ensureFirebaseAdmin: () => {} }));

const output = console.log;
for (const level of ["log", "info", "warn", "error"] as const) {
  console[level] = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
}

const cron = await import("@/app/api/cron/keep-alive/route");
const health = await import("@/app/api/health/route");
const request = (path: string, authorization?: string) =>
  new NextRequest(`https://invoicey.invalid${path}`, {
    headers: authorization ? { authorization } : {},
  });
const cronRequest = async (token?: string) => read(await cron.GET(request("/api/cron/keep-alive", token)));
const healthRequest = async () => read(await health.GET(request("/api/health")));
async function read(res: Response) {
  return { status: res.status, cache: res.headers.get("Cache-Control"), body: await res.json() };
}
function resetConnection() {
  const cache = (globalThis as Record<string, unknown>).__invoiceyMongoose as Record<string, unknown>;
  cache.conn = null;
  cache.promise = null;
}

delete process.env.CRON_SECRET;
const missingSecret = await cronRequest(`Bearer ${secret}`);
process.env.CRON_SECRET = "   ";
const emptySecret = await cronRequest();
process.env.CRON_SECRET = secret;
const missingHeader = await cronRequest();
const wrongHeader = await cronRequest("Bearer fictional-cron-secret-124");
const wrongScheme = await cronRequest(`Basic ${secret}`);
const unauthorizedTouchedDB = connects !== 0 || pings !== 0;
const authorized = await cronRequest(`Bearer ${secret}`);
const successLogs = [...logs];

resetConnection();
connectBehavior = "error";
const connectFailure = await cronRequest(`Bearer ${secret}`);
connectBehavior = "ok";
pingBehavior = "error";
const pingFailure = await cronRequest(`Bearer ${secret}`);
pingBehavior = "ok";
const cronRecovered = await cronRequest(`Bearer ${secret}`);

resetConnection();
connectBehavior = "delay";
const start = performance.now();
const healthConnectTimeout = await healthRequest();
const connectTimeoutMs = performance.now() - start;
const sharedConnects = connects;
connectBehavior = "ok";
releaseConnect?.();
const healthRecovered = await healthRequest();
const reusedConnection = connects === sharedConnects;

pingBehavior = "delay";
const healthPingTimeout = await healthRequest();
pingBehavior = "ok";
releasePing?.();
const healthPingRecovered = await healthRequest();

resetConnection();
connectBehavior = "error";
const healthConnectFailure = await healthRequest();
connectBehavior = "ok";
pingBehavior = "error";
const healthPingFailure = await healthRequest();

output(`PROBE_RESULT ${JSON.stringify({
  missingSecret, emptySecret, missingHeader, wrongHeader, wrongScheme, unauthorizedTouchedDB,
  authorized, successLogs, connectFailure, pingFailure, cronRecovered,
  healthConnectTimeout, connectTimeoutMs, healthRecovered, reusedConnection,
  healthPingTimeout, healthPingRecovered, healthConnectFailure, healthPingFailure,
  commands, logsContainSensitive: logs.some((line) => line.includes(sensitive) || line.includes(secret)),
  logs, cronDynamic: cron.dynamic,
})}`);
