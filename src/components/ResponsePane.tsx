import { useMemo, useState } from "react";
import { AlertCircle, Check, Copy, Loader2, Zap } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { ResponseSubTab } from "../types";
import { CodeEditor } from "./CodeEditor";

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLatency(ms: number): string {
  if (ms < 1000) {
    return `${ms} ms`;
  }
  return `${(ms / 1000).toFixed(2)} s`;
}

function getStatusBadgeClasses(status: number): string {
  if (status >= 200 && status < 300) {
    return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
  }
  if (status >= 300 && status < 400) {
    return "bg-sky-500/15 text-sky-400 border-sky-500/30";
  }
  if (status >= 400 && status < 500) {
    return "bg-amber-500/15 text-amber-400 border-amber-500/30";
  }
  return "bg-rose-500/15 text-rose-400 border-rose-500/30";
}

export function ResponsePane() {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const sendingByTab = useAppStore((s) => s.sendingByTab);
  const responseByTab = useAppStore((s) => s.responseByTab);
  const errorByTab = useAppStore((s) => s.errorByTab);
  const responseSubTabByTab = useAppStore((s) => s.responseSubTabByTab);
  const setResponseSubTab = useAppStore((s) => s.setResponseSubTab);

  const [copied, setCopied] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const isSending = Boolean(sendingByTab[activeTab.id]);
  const response = responseByTab[activeTab.id];
  const error = errorByTab[activeTab.id];
  const subTab: ResponseSubTab = responseSubTabByTab[activeTab.id] ?? "pretty";

  const prettyResult = useMemo(() => {
    if (!response) {
      return { text: "", isJson: false };
    }
    const contentType =
      response.headers
        .find((h) => h.key.toLowerCase() === "content-type")
        ?.value.toLowerCase() ?? "";
    const trimmed = response.body.trim();
    const looksJson =
      contentType.includes("json") ||
      trimmed.startsWith("{") ||
      trimmed.startsWith("[");

    if (looksJson && trimmed.length > 0) {
      try {
        return {
          text: JSON.stringify(JSON.parse(trimmed), null, 2),
          isJson: true,
        };
      } catch {
        // Fall back to raw response body if server sent malformed JSON.
      }
    }
    return { text: response.body, isJson: false };
  }, [response]);

  const copyBody = async () => {
    if (!response) {
      return;
    }
    const textToCopy = subTab === "pretty" ? prettyResult.text : response.body;
    await navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (isSending) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2.5 bg-zinc-950 text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
        <span className="text-xs">Executing HTTP request...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col justify-center bg-zinc-950 p-6">
        <div className="mx-auto max-w-lg w-full rounded-lg border border-rose-500/30 bg-rose-950/20 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Request Failed</span>
          </div>
          <p className="mt-2 font-mono text-xs leading-relaxed text-zinc-300 break-words selectable-text">
            {error}
          </p>
        </div>
      </div>
    );
  }

  if (!response) {
    const isMac =
      typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-zinc-950 px-6 text-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/60 text-zinc-500">
          <Zap className="h-4 w-4" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-zinc-300">Ready to send</p>
          <p className="text-[11px] text-zinc-500">
            Press{" "}
            <kbd className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
              {isMac ? "⌘" : "Ctrl"} + Enter
            </kbd>{" "}
            to execute this request
          </p>
        </div>
      </div>
    );
  }

  const navItems: { id: ResponseSubTab; label: string; count?: number }[] = [
    { id: "pretty", label: "Pretty" },
    { id: "raw", label: "Raw" },
    { id: "headers", label: "Headers", count: response.headers.length },
  ];

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-zinc-950">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/90 px-3 gap-2">
        <div className="flex items-center gap-1">
          {navItems.map((item) => {
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setResponseSubTab(activeTab.id, item.id)}
                className={`relative flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                  active ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{item.label}</span>
                {typeof item.count === "number" && item.count > 0 && (
                  <span className="rounded-full bg-zinc-800 px-1.5 py-0.2 font-mono text-[10px] text-zinc-300">
                    {item.count}
                  </span>
                )}
                {active && (
                  <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${getStatusBadgeClasses(
              response.status,
            )}`}
          >
            {response.status} {response.status_text}
          </span>

          <span className="font-mono text-[11px] text-zinc-400">
            {formatLatency(response.elapsed_ms)}
          </span>

          <span className="font-mono text-[11px] text-zinc-500">
            {formatBytes(response.size_bytes)}
          </span>

          <button
            type="button"
            onClick={() => void copyBody()}
            title="Copy Response Body"
            className="flex h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 text-[11px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {subTab === "pretty" && (
          <CodeEditor
            value={prettyResult.text}
            language={prettyResult.isJson ? "json" : "text"}
            readOnly
          />
        )}

        {subTab === "raw" && (
          <pre className="p-3 font-mono text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap break-all selectable-text">
            {response.body}
          </pre>
        )}

        {subTab === "headers" && (
          <div className="space-y-3 p-3">
            <div className="rounded-md border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 text-xs">
              <span className="text-zinc-500">Resolved URL: </span>
              <span className="font-mono text-zinc-200 break-all selectable-text">
                {response.resolved_url}
              </span>
            </div>

            <div className="rounded-md border border-zinc-800/80 overflow-hidden bg-zinc-900/30">
              <div className="grid grid-cols-[1fr_1.6fr] border-b border-zinc-800/80 bg-zinc-900/70 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
                <span>Header</span>
                <span className="border-l border-zinc-800/80 pl-3">Value</span>
              </div>
              <div className="divide-y divide-zinc-800/60">
                {response.headers.map((h, idx) => (
                  <div
                    key={`${h.key}-${idx}`}
                    className="grid grid-cols-[1fr_1.6fr] px-3 py-1.5 font-mono text-xs selectable-text"
                  >
                    <span className="truncate pr-2 text-zinc-300">{h.key}</span>
                    <span className="border-l border-zinc-800/60 pl-3 text-zinc-400 break-all">
                      {h.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
