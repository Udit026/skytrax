import "server-only";
import { NextResponse } from "next/server";
import { q, TZ } from "./db";
import { buildWhere, parseFilters } from "./submissions";

const BATCH = 2000;
const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // CSV/Excel formula-injection guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

type Opts = {
  /** No longer used: the CSV has only ID, date, email and screenshot links. Kept so the callers need no change. */
  adminRemarks?: boolean;
  /** Where screenshot links point, e.g. "/api" or "/api/client". */
  filesBase: string;
  headers?: Record<string, string>;
};

/** Streams every row matching the current filters as an Excel-compatible UTF-8 CSV, in keyset batches. */
export function csvResponse(req: Request, { filesBase, headers = {} }: Opts) {
  const f = parseFilters(new URL(req.url).searchParams);
  const { sql, params } = buildWhere(f);
  const origin = new URL(req.url).origin;
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(enc.encode("﻿" + [
        "Submission ID", "Date", "Email ID", "Screenshot Links",
      ].join(",") + "\r\n"));
      let cursor: { at: string; id: string } | null = null;
      try {
        for (;;) {
          const p = [...params];
          const conds = sql ? [sql.replace(/^WHERE /, "")] : [];
          if (cursor) {
            p.push(cursor.at, cursor.id);
            conds.push(`(s.created_at, s.id) < ($${p.length - 1}::timestamptz, $${p.length}::uuid)`);
          }
          const rows = await q<Record<string, string>>(
            `SELECT s.id, s.submission_id, s.respondent_email,
                    s.created_at::text AS cur_at, to_char(s.created_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS date_ist,
                    (SELECT string_agg(u.id::text, ' ' ORDER BY u.uploaded_at) FROM uploaded_screenshots u WHERE u.submission_id = s.id) AS shot_ids
               FROM survey_submissions s
               ${conds.length ? "WHERE " + conds.join(" AND ") : ""}
              ORDER BY s.created_at DESC, s.id DESC LIMIT ${BATCH}`,
            p,
          );
          if (!rows.length) break;
          let out = "";
          for (const r of rows) {
            const links = (r.shot_ids || "").split(" ").filter(Boolean).map((id) => `${origin}${filesBase}/files/${id}`).join(" | ");
            out += [r.submission_id, r.date_ist, r.respondent_email, links].map(cell).join(",") + "\r\n";
          }
          ctrl.enqueue(enc.encode(out));
          const last = rows[rows.length - 1];
          cursor = { at: last.cur_at, id: last.id }; // full µs precision
          if (rows.length < BATCH) break;
        }
        ctrl.close();
      } catch (e) {
        console.error("Export failed", e);
        ctrl.error(e);
      }
    },
  });

  // Single-date export: name the file after the selected date, not the day it was downloaded.
  const stamp = f.from && f.from === f.to ? `date-${f.from}` : new Date().toISOString().slice(0, 10);
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="skytrax-submissions-${stamp}.csv"`,
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

/** Day-wise summary: everything up to and including this date (IST) is one combined "Day 1" row; Day 2 is the next date. */
const SUMMARY_DAY1_END = "2026-11-11";

/**
 * Day-wise summary CSV: one row per calendar day (IST) from the first to the last submission, with a running total.
 * Only the from/to dates apply; search and status are ignored so the totals are always complete.
 * Days without submissions are listed as 0. The combined Day 1 row shows the full date range it covers.
 */
export async function dailySummaryResponse(req: Request) {
  const { from, to } = parseFilters(new URL(req.url).searchParams);
  const { sql, params } = buildWhere({ from, to });
  const day1End = `$${params.push(SUMMARY_DAY1_END)}::date`;
  const rows = await q<{ label: string; total: string; cumulative: string }>(
    `WITH d AS (
       SELECT (s.created_at AT TIME ZONE '${TZ}')::date AS day, count(*) AS n
         FROM survey_submissions s ${sql} GROUP BY 1
     ), days AS (
       SELECT g.day::date AS day, greatest(g.day::date, ${day1End}) AS bucket, coalesce(d.n, 0) AS n
         FROM generate_series((SELECT min(day) FROM d)::timestamp, (SELECT max(day) FROM d)::timestamp, interval '1 day') AS g(day)
         LEFT JOIN d ON d.day = g.day::date)
     SELECT CASE WHEN min(day) = max(day) THEN '' ELSE to_char(min(day), 'DD Mon YYYY') || ' to ' END || to_char(max(day), 'DD Mon YYYY') AS label,
            sum(n) AS total, sum(sum(n)) OVER (ORDER BY bucket) AS cumulative
       FROM days GROUP BY bucket ORDER BY bucket`,
    params,
  );
  const lines = [
    ["Date", "Total surveys collected", "Cumulative surveys"],
    ...rows.map((r, i) => [`Day ${i + 1} (${r.label})`, r.total, r.cumulative]),
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse("\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="skytrax-daywise-summary-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
