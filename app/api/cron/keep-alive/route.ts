import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

// Never cache/prerender a readiness probe.
export const dynamic = "force-dynamic";

const response = (body: { ok: boolean; error?: string }, status: number) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(req.headers.get("authorization") ?? "");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Existing once-daily Vercel Cron connects to Atlas and pings it.
 * Require CRON_SECRET even when configuration is absent. Do not touch invoice
 * collections, return business metrics, or expose database error details.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return response({ ok: false, error: "Unauthorized" }, 401);
  }

  let stage: "connect" | "ping" = "connect";
  try {
    // Import only after authentication, so missing DB configuration does not
    // break the auth gate or initialize a connection for unauthorized callers.
    const { default: connectDB } = await import("@/lib/mongodb");
    const mongoose = await connectDB();
    stage = "ping";
    const db = mongoose.connection.db;
    if (!db) throw new Error("No database handle");
    await db.admin().command({ ping: 1 });
    console.info("Keep-alive DB check succeeded");
    return response({ ok: true }, 200);
  } catch {
    console.warn(`Keep-alive DB check failed: ${stage}`);
    return response({ ok: false, error: "Database unreachable" }, 503);
  }
}
