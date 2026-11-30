import { useMemo, useState } from "react";
import { Clock, Layers, Search, Trash2, X } from "lucide-react";
import { getMethodBadgeClasses } from "../lib/methodColors";
import { useAppStore } from "../store/useAppStore";

function formatShortTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) {
    return "now";
  }
  if (diffSec < 3600) {
    return `${Math.floor(diffSec / 60)}m`;
  }
  if (diffSec < 86400) {
    return `${Math.floor(diffSec / 3600)}h`;
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function statusColor(status: number): string {
  if (status >= 200 && status < 300) return "text-emerald-400";
  if (status >= 300 && status < 400) return "text-sky-400";
  if (status >= 400 && status < 500) return "text-amber-400";
  return "text-rose-400";
}

export function HistorySidebar() {
  const history = useAppStore((s) => s.history);
  const openHistoryEntry = useAppStore((s) => s.openHistoryEntry);
  const removeHistoryItem = useAppStore((s) => s.removeHistoryItem);
  const clearAllHistory = useAppStore((s) => s.clearAllHistory);

  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return history;
    }
    return history.filter(
      (item) =>
        item.request.url.toLowerCase().includes(q) ||
        item.request.name.toLowerCase().includes(q) ||
        item.request.method.toLowerCase().includes(q) ||
        String(item.response.status).includes(q),
    );
  }, [history, query]);

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-zinc-800/90 bg-zinc-950">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/90 px-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <Layers className="h-3.5 w-3.5 text-indigo-400" />
          <span>Scratchpad</span>
        </div>
        <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 ring-1 ring-zinc-800">
          Local
        </span>
      </div>

      <div className="p-2 border-b border-zinc-800/70">
        <div className="flex items-center gap-1.5 rounded-md border border-zinc-800/90 bg-zinc-900/60 px-2">
          <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter history..."
            className="h-7 w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-zinc-500 hover:text-zinc-300"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-zinc-500">
        <div className="flex items-center gap-1.5 font-medium uppercase tracking-wider">
          <Clock className="h-3 w-3" />
          <span>History ({history.length})</span>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true);
                setTimeout(() => setConfirmClear(false), 2500);
                return;
              }
              setConfirmClear(false);
              void clearAllHistory();
            }}
            className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-colors ${
              confirmClear
                ? "bg-rose-500/20 text-rose-300"
                : "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300"
            }`}
          >
            <Trash2 className="h-2.5 w-2.5" />
            <span>{confirmClear ? "Confirm?" : "Clear"}</span>
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-1.5 pb-2 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-zinc-600">
            {history.length === 0
              ? "Sent requests appear here (up to 100 entries)."
              : "No matching history entries."}
          </div>
        ) : (
          filtered.map((entry) => (
            <div
              key={entry.id}
              onClick={() => openHistoryEntry(entry)}
              className="group relative flex cursor-pointer flex-col gap-1 rounded-md px-2 py-1.5 transition-colors hover:bg-zinc-900/80"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`rounded border px-1 py-0.2 font-mono text-[9px] font-semibold shrink-0 ${getMethodBadgeClasses(
                      entry.request.method,
                    )}`}
                  >
                    {entry.request.method}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-medium shrink-0 ${statusColor(
                      entry.response.status,
                    )}`}
                  >
                    {entry.response.status}
                  </span>
                </div>

                <span className="text-[10px] text-zinc-600 group-hover:opacity-0">
                  {formatShortTime(entry.timestamp)}
                </span>

                <button
                  type="button"
                  title="Remove from history"
                  onClick={(e) => {
                    e.stopPropagation();
                    void removeHistoryItem(entry.id);
                  }}
                  className="absolute right-1.5 top-1.5 hidden rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 group-hover:block"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              <div
                className="truncate font-mono text-[11px] text-zinc-300"
                title={entry.response.resolved_url || entry.request.url}
              >
                {entry.request.url || entry.response.resolved_url}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
