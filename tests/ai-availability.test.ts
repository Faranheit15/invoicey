import { afterAll, describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import {
  AI_UNAVAILABLE_MESSAGE,
  isInvoiceAssistantDemoEnabled,
  isSyntheticPromptDebugEnabled,
} from "@/lib/ai/invoice-assistant/availability";

describe("AI assistant availability", () => {
  const local = { NODE_ENV: "development", INVOICE_AI_SYNTHETIC_DEMO: "true" };

  it("requires explicit local development opt-in", () => {
    expect(isInvoiceAssistantDemoEnabled({})).toBe(false);
    expect(isInvoiceAssistantDemoEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(isInvoiceAssistantDemoEnabled({ ...local, INVOICE_AI_SYNTHETIC_DEMO: "1" })).toBe(false);
    expect(isInvoiceAssistantDemoEnabled(local)).toBe(true);
  });

  it("rejects opt-in in builds, previews and deployed environments", () => {
    for (const env of [
      { ...local, NODE_ENV: "production" },
      { ...local, NODE_ENV: "test" },
      { ...local, VERCEL: "1" },
      { ...local, VERCEL_ENV: "preview" },
      { ...local, VERCEL_ENV: "production" },
    ]) {
      expect(isInvoiceAssistantDemoEnabled(env)).toBe(false);
      expect(isSyntheticPromptDebugEnabled({ ...env, INVOICE_AI_DEBUG_SYNTHETIC_PROMPTS: "true" })).toBe(false);
    }
  });

  it("requires a separate synthetic debug opt-in", () => {
    expect(isSyntheticPromptDebugEnabled(local)).toBe(false);
    const debug = { ...local, INVOICE_AI_DEBUG_SYNTHETIC_PROMPTS: "true" };
    expect(isSyntheticPromptDebugEnabled(debug)).toBe(true);
    expect(isSyntheticPromptDebugEnabled({ ...debug, SENTRY_DSN: "fictional" })).toBe(false);
    expect(isSyntheticPromptDebugEnabled({ ...debug, NEXT_PUBLIC_SENTRY_DSN: "fictional" })).toBe(false);
  });
});

// Import the actual route (not a reimplementation). A non-routable fictional
// connection string only satisfies module initialization; nothing should dial it.
const priorMongo = process.env.MONGODB_URI;
process.env.MONGODB_URI ??= "mongodb://127.0.0.1:1/invoicey-test";
const auth = await import("@/lib/server/auth");
const quota = await import("@/lib/ai/invoice-assistant/quota");
const service = await import("@/lib/ai/invoice-assistant/service");
const log = await import("@/lib/server/log");
const { POST } = await import("@/app/api/ai/invoice-assistant/route");
afterAll(() => {
  if (priorMongo === undefined) delete process.env.MONGODB_URI;
  else process.env.MONGODB_URI = priorMongo;
});

it("rejects a stale client before reading or forwarding a sensitive-data sentinel", async () => {
  const sentinel = "FICTIONAL-SENTINEL payment note synthetic@example.invalid";
  const request = new NextRequest("https://invoicey.example.invalid/api/ai/invoice-assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: sentinel, draft: { billToEmail: sentinel }, conversation: [] }),
  });

  const requireUser = spyOn(auth, "requireUser").mockImplementation(async () => {
    throw new Error("auth must not run while disabled");
  });
  const reserve = spyOn(quota, "reserveDailyAiQuota").mockImplementation(async () => {
    throw new Error("quota must not run");
  });
  const generate = spyOn(service, "generateInvoiceAssistantResponse").mockImplementation(async () => {
    throw new Error("provider must not run");
  });
  const record = spyOn(log, "logEvent").mockImplementation(() => {});
  const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(
    async () => { throw new Error("network forbidden"); },
    { preconnect: () => { throw new Error("network forbidden"); } },
  ));
  try {
    const response = await POST(request);
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: AI_UNAVAILABLE_MESSAGE });
    expect(body).not.toContain(sentinel);
    expect(request.bodyUsed).toBe(false);
    expect(requireUser).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    requireUser.mockRestore();
    reserve.mockRestore();
    generate.mockRestore();
    record.mockRestore();
    fetch.mockRestore();
  }
});
