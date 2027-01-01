import { describe, expect, it } from "bun:test";

const probe = Bun.spawnSync(["bun", "run", new URL("./fixtures/readiness-probe.ts", import.meta.url).pathname], {
  cwd: new URL("../", import.meta.url).pathname,
  timeout: 15_000,
});
const line = probe.stdout.toString().split("\n").find((entry) => entry.startsWith("PROBE_RESULT "));
if (probe.exitCode !== 0 || !line) throw new Error("Synthetic readiness probe failed");
const result = JSON.parse(line.slice("PROBE_RESULT ".length));

const denied = { status: 401, cache: "no-store", body: { ok: false, error: "Unauthorized" } };
const ready = { status: 200, cache: "no-store", body: { ok: true } };
const unavailable = { status: 503, cache: "no-store", body: { ok: false, error: "Database unreachable" } };
const healthy = { status: 200, cache: "no-store", body: { status: "ok", checks: { database: "ok", auth: "ok", config: "ok" } } };
const degraded = { status: 503, cache: "no-store", body: { status: "degraded", checks: { database: "fail", auth: "ok", config: "ok" } } };

describe("authenticated daily readiness cron", () => {
  it("fails closed before DB setup if secret or header is missing or wrong", () => {
    for (const key of ["missingSecret", "emptySecret", "missingHeader", "wrongHeader", "wrongScheme"]) {
      expect(result[key]).toEqual(denied);
    }
    expect(result.unauthorizedTouchedDB).toBe(false);
  });
  it("uses only an authenticated, non-cached ping without business metrics", () => {
    expect(result.authorized).toEqual(ready);
    expect(result.cronDynamic).toBe("force-dynamic");
    expect(result.commands.length).toBeGreaterThan(0);
    expect(result.commands.every((command: unknown) => JSON.stringify(command) === '{"ping":1}')).toBe(true);
    expect(result.successLogs).toContain("Keep-alive DB check succeeded");
  });
  it("reports connect and ping failures without exposing details, then recovers", () => {
    expect(result.connectFailure).toEqual(unavailable);
    expect(result.pingFailure).toEqual(unavailable);
    expect(result.cronRecovered).toEqual(ready);
    expect(result.logs).toContain("Keep-alive DB check failed: connect");
    expect(result.logs).toContain("Keep-alive DB check failed: ping");
    expect(result.logsContainSensitive).toBe(false);
  });
});

describe("public readiness diagnostics", () => {
  it("keeps the two-second connection deadline fail-closed and shares recovery", () => {
    expect(result.healthConnectTimeout).toEqual(degraded);
    expect(result.connectTimeoutMs).toBeGreaterThanOrEqual(1900);
    expect(result.connectTimeoutMs).toBeLessThan(3500);
    expect(result.healthRecovered).toEqual(healthy);
    expect(result.reusedConnection).toBe(true);
    expect(result.logs).toContain("Health DB check deadline: connect");
  });
  it("distinguishes a late ping from a late connection, without changing public contract", () => {
    expect(result.healthPingTimeout).toEqual(degraded);
    expect(result.healthPingRecovered).toEqual(healthy);
    expect(result.logs).toContain("Health DB check deadline: ping");
  });
  it("distinguishes a rejected connection and ping while hiding error text", () => {
    expect(result.healthConnectFailure).toEqual(degraded);
    expect(result.healthPingFailure).toEqual(degraded);
    expect(result.logs).toContain("Health DB check failed: connect");
    expect(result.logs).toContain("Health DB check failed: ping");
    expect(result.logsContainSensitive).toBe(false);
  });
});
