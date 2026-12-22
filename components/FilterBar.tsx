"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Search, X, Download, Loader2, CalendarDays, Sigma, ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Export every submission of one selected date (IST) as CSV. Independent of the filters above it. */
function DayExport({ apiBase }: { apiBase: string }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()); // YYYY-MM-DD
  const [day, setDay] = useState(today);
  const [count, setCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const valid = DAY.test(day) && day <= today;

  // Show how many rows the selected date has, so nobody downloads an empty file by mistake.
  useEffect(() => {
    setCount(null);
    setFailed(false);
    if (!valid) return;
    const ac = new AbortController();
    fetch(`${apiBase}/submissions?from=${day}&to=${day}&pageSize=10`, { signal: ac.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((j: { total: number }) => setCount(j.total))
      .catch(() => { if (!ac.signal.aborted) setFailed(true); });
    return () => ac.abort();
  }, [apiBase, day, valid]);

  const ready = valid && (failed || (count ?? 0) > 0);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-page px-3 py-2.5">
      <label htmlFor="export-day" className="text-sm font-medium">Export one date</label>
      <input id="export-day" type="date" className="input w-[160px]" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
      {ready
        ? <a href={`${apiBase}/export?from=${day}&to=${day}`} className="btn-primary"><Download className="size-4" /> Download CSV</a>
        : <button type="button" className="btn-primary" disabled><Download className="size-4" /> Download CSV</button>}
      <span className="text-xs text-muted" aria-live="polite">
        {!valid ? "Select a valid date"
          : failed ? "Could not check the count, you can still download"
          : count === null ? "Checking…"
          : count === 0 ? "No submissions on this date"
          : `${count.toLocaleString("en-IN")} ${count === 1 ? "submission" : "submissions"} on this date`}
      </span>
    </div>
  );
}

export default function FilterBar({ total, apiBase = "/api", hideDownloads = false, hideStatus = false }: { total: number; apiBase?: string; hideDownloads?: boolean; hideStatus?: boolean /* CLIENT-HIDE: restore by removing hideStatus */ }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [text, setText] = useState(sp.get("q") ?? "");
  const [dayOpen, setDayOpen] = useState(false);

  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    if (!("page" in patch)) n.delete("page");
    start(() => router.push(`${path}?${n.toString()}`, { scroll: false }));
  };

  // debounce search typing
  useEffect(() => {
    if (text === (sp.get("q") ?? "")) return;
    const t = setTimeout(() => set({ q: text.trim() || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const exportHref = `${apiBase}/export?${(() => { const n = new URLSearchParams(sp.toString()); n.delete("page"); n.delete("pageSize"); return n.toString(); })()}`;
  const summaryHref = `${apiBase}/export/daily?${new URLSearchParams(["from", "to"].flatMap((k) => (sp.get(k) ? [[k, sp.get(k)!]] : [])))}`;
  const hasFilters = ["q", "status", "from", "to"].some((k) => sp.get(k));
  const sortAsc = sp.get("sort") === "asc";

  return (
    <div className="card p-4">
      {/* With the export buttons the controls need their own row, otherwise the search box gets squeezed */}
      <div className={`flex flex-col gap-3 ${hideDownloads ? "xl:flex-row" : ""}`}>
        <div className="flex flex-1 gap-2 min-w-0">
          <select className="input w-[140px] shrink-0" value={sp.get("field") ?? "all"} onChange={(e) => set({ field: e.target.value === "all" ? null : e.target.value })} aria-label="Search in">
            <option value="all">All fields</option>
            <option value="email">Email ID</option>
            <option value="name">Passenger name</option>
            <option value="filename">Filename</option>
          </select>
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-faint" />
            <input className="input pl-9 pr-9" placeholder="Search email, name, ID, file…" value={text} onChange={(e) => setText(e.target.value)} />
            {pending ? <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 size-4 animate-spin text-faint" />
              : text && <button className="absolute right-2.5 top-1/2 -translate-y-1/2 text-faint hover:text-ink" onClick={() => setText("")} aria-label="Clear"><X className="size-4" /></button>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* CLIENT-HIDE: restore by removing hideStatus */}
          {!hideStatus && (
            <select className="input w-[140px]" value={sp.get("status") ?? ""} onChange={(e) => set({ status: e.target.value || null })} aria-label="Status">
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          )}
          <div className="flex items-center gap-1.5">
            <input type="date" className="input w-[150px]" value={sp.get("from") ?? ""} max={sp.get("to") ?? undefined} onChange={(e) => set({ from: e.target.value || null })} aria-label="From date" />
            <span className="text-faint text-sm">to</span>
            <input type="date" className="input w-[150px]" value={sp.get("to") ?? ""} min={sp.get("from") ?? undefined} onChange={(e) => set({ to: e.target.value || null })} aria-label="To date" />
          </div>
          <button className="btn-ghost" onClick={() => set({ sort: sortAsc ? null : "asc" })} title="Sort by submission date">
            {sortAsc ? <ArrowUpNarrowWide className="size-4" /> : <ArrowDownWideNarrow className="size-4" />}{sortAsc ? "Oldest" : "Newest"}
          </button>
          {hasFilters && <button className="btn-ghost" onClick={() => { setText(""); set({ q: null, status: null, from: null, to: null, field: null }); }}><X className="size-4" /> Reset</button>}
          {/* CLIENT-HIDE: restore by removing hideDownloads / hideSubmissionDate */}
          {!hideDownloads && (
            <button type="button" className="btn-ghost" onClick={() => setDayOpen((v) => !v)} aria-expanded={dayOpen} title="Download the submissions of one selected date">
              <CalendarDays className="size-4" /> Export by date
            </button>
          )}
          {/* Signed-in dashboard only: the public client API has no day-wise summary route */}
          {!hideDownloads && apiBase === "/api" && (
            <a href={summaryHref} className="btn-ghost" title="CSV with total and cumulative surveys per day (uses the date range only)">
              <Sigma className="size-4" /> Day-wise summary
            </a>
          )}
          {!hideDownloads && (
            <a href={exportHref} className="btn-primary" title="Excel-compatible CSV of all rows matching the current filters">
              <Download className="size-4" /> Export CSV
            </a>
          )}
        </div>
      </div>
      {!hideDownloads && dayOpen && <DayExport apiBase={apiBase} />}
      <div className="mt-3 text-xs text-muted">{total.toLocaleString("en-IN")} {total === 1 ? "submission" : "submissions"} match{total === 1 ? "es" : ""}{hasFilters ? " the current filters" : ""}</div>
    </div>
  );
}
