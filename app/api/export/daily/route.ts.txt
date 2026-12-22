import { NextResponse } from "next/server";
import { requireUserApi } from "@/lib/auth";
import { dailySummaryResponse } from "@/lib/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/export/daily?from=&to= → day-wise totals with a running total, as CSV. */
export async function GET(req: Request) {
  const s = await requireUserApi();
  if (s instanceof NextResponse) return s;
  return dailySummaryResponse(req);
}
