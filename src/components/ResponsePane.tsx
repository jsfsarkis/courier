import { useMemo, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  BookmarkPlus,
  Check,
  Copy,
  Loader2,
  Play,
  Radio,
  Trash2,
  Zap,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { KeyValueItem, ResponseSubTab } from "../types";
import { CodeEditor } from "./CodeEditor";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLatency(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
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

function formatJsonBody(body: string, headers: KeyValueItem[]) {
  const contentType =
    headers.find((h) => h.key.toLowerCase() === "content-type")?.value.toLowerCase() ??
    "";
  const trimmed = body.trim();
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
      // Fall back to raw text if malformed JSON.
    }
  }
  return { text: body, isJson: false };
}

export function ResponsePane() {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const sendingByTab = useAppStore((s) => s.sendingByTab);
  const responseByTab = useAppStore((s) => s.responseByTab);
  const errorByTab = useAppStore((s) => s.errorByTab);
  const responseSubTabByTab = useAppStore((s) => s.responseSubTabByTab);
  const selectedExampleByTab = useAppStore((s) => s.selectedExampleByTab);
  const setResponseSubTab = useAppStore((s) => s.setResponseSubTab);
  const setSelectedExample = useAppStore((s) => s.setSelectedExample);
  const saveLiveResponseAsExample = useAppStore((s) => s.saveLiveResponseAsExample);
  const renameSavedExample = useAppStore((s) => s.renameSavedExample);
  const deleteSavedExample = useAppStore((s) => s.deleteSavedExample);
  const applyExampleOverrides = useAppStore((s) => s.applyExampleOverrides);
  const setUrlFromBar = useAppStore((s) => s.setUrlFromBar);
  const renameTab = useAppStore((s) => s.renameTab);
  const sendActiveRequest = useAppStore((s) => s.sendActiveRequest);

  const [copied, setCopied] = useState(false);
  const [savingPromptOpen, setSavingPromptOpen] = useState(false);
  const [exampleDraftName, setExampleDraftName] = useState("");

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const examples = activeTab.spec.examples;
  const isSending = Boolean(sendingByTab[activeTab.id]);
  const liveResponse = responseByTab[activeTab.id];
  const error = errorByTab[activeTab.id];
  const subTab: ResponseSubTab = responseSubTabByTab[activeTab.id] ?? "pretty";

  const explicitSelection = selectedExampleByTab[activeTab.id];
  // Default to the first Saved Example when opening an imported request offline before sending.
  const effectiveSelection: "live" | number =
    explicitSelection !== undefined
      ? explicitSelection === "live" || examples[explicitSelection]
        ? explicitSelection
        : "live"
      : !liveResponse && !isSending && !error && examples.length > 0
        ? 0
        : "live";

  const activeExample =
    typeof effectiveSelection === "number" ? examples[effectiveSelection] : undefined;

  const displayedPayload = useMemo(() => {
    if (activeExample) {
      return {
        status: activeExample.status,
        statusText: activeExample.status_text,
        elapsedMs: null as number | null,
        sizeBytes: new TextEncoder().encode(activeExample.body).length,
        headers: activeExample.headers,
        body: activeExample.body,
        resolvedUrl: null as string | null,
      };
    }
    if (liveResponse) {
      return {
        status: liveResponse.status,
        statusText: liveResponse.status_text,
        elapsedMs: liveResponse.elapsed_ms,
        sizeBytes: liveResponse.size_bytes,
        headers: liveResponse.headers,
        body: liveResponse.body,
        resolvedUrl: liveResponse.resolved_url,
      };
    }
    return null;
  }, [activeExample, liveResponse]);

  const prettyResult = useMemo(() => {
    if (!displayedPayload) {
      return { text: "", isJson: false };
    }
    return formatJsonBody(displayedPayload.body, displayedPayload.headers);
  }, [displayedPayload]);

  const copyBody = async () => {
    if (!displayedPayload) return;
    const textToCopy = subTab === "pretty" ? prettyResult.text : displayedPayload.body;
    await navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const renderSourceSelector = () => {
    if (examples.length === 0 && !liveResponse) {
      return null;
    }
    return (
      <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto no-scrollbar border-b border-zinc-800/80 bg-surface-panel/60 px-3">
        <button
          type="button"
          onClick={() => setSelectedExample(activeTab.id, "live")}
          className={`flex h-6 shrink-0 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
            effectiveSelection === "live"
              ? "bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/30"
              : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
          }`}
        >
          <Radio className="h-3 w-3" />
          <span>Live</span>
        </button>

        {examples.length > 0 && (
          <div className="h-3.5 w-px bg-zinc-800 mx-0.5 shrink-0" />
        )}

        {examples.map((ex, idx) => {
          const selected = effectiveSelection === idx;
          return (
            <button
              key={`${ex.name}-${idx}`}
              type="button"
              onClick={() => setSelectedExample(activeTab.id, idx)}
              className={`flex h-6 shrink-0 items-center gap-1.5 rounded px-2 text-[11px] transition-colors ${
                selected
                  ? "bg-zinc-800 text-zinc-100 ring-1 ring-zinc-700"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <Bookmark className="h-2.5 w-2.5 text-amber-400 shrink-0" />
              <span className="font-mono text-[10px] text-zinc-400">{ex.status}</span>
              <span className="max-w-36 truncate">{ex.name}</span>
            </button>
          );
        })}
      </div>
    );
  };

  if (isSending && effectiveSelection === "live") {
    return (
      <div className="flex h-full flex-col bg-surface-canvas">
        {renderSourceSelector()}
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          <span className="text-xs">Executing HTTP request...</span>
        </div>
      </div>
    );
  }

  if (error && effectiveSelection === "live") {
    return (
      <div className="flex h-full flex-col bg-surface-canvas">
        {renderSourceSelector()}
        <div className="flex flex-1 flex-col justify-center p-6">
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
      </div>
    );
  }

  if (!displayedPayload) {
    const isMac =
      typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
    const modKey = isMac ? "⌘" : "Ctrl";
    const isBlankUrl = activeTab.spec.url.trim().length === 0;

    return (
      <div className="flex h-full flex-col bg-surface-canvas">
        {renderSourceSelector()}
        <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
          <div className="space-y-2">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-surface-panel text-indigo-400 shadow-xs">
              <Zap className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-zinc-200">Ready to send</p>
            <p className="text-xs text-zinc-500">
              Enter an endpoint URL or paste any <code className="text-zinc-400">cURL</code> command into the URL bar.
            </p>
          </div>

          <div className="grid w-full max-w-xs grid-cols-1 gap-1.5 rounded-lg border border-zinc-800/80 bg-surface-panel/50 p-3 text-left text-xs">
            {[
              { label: "Send request", keys: `${modKey} + Enter` },
              { label: "Focus URL / paste cURL", keys: `${modKey} + L` },
              { label: "Command palette", keys: `${modKey} + K` },
              { label: "Environments & .env", keys: `${modKey} + ⇧ + E` },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-3 py-0.5 text-zinc-400"
              >
                <span>{row.label}</span>
                <kbd className="rounded border border-zinc-800 bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                  {row.keys}
                </kbd>
              </div>
            ))}
          </div>

          {isBlankUrl && (
            <button
              type="button"
              onClick={() => {
                setUrlFromBar("https://jsonplaceholder.typicode.com/todos/1");
                void renameTab(activeTab.id, "Get Sample Todo");
                void sendActiveRequest();
              }}
              className="flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-surface-panel px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-indigo-500/50 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Play className="h-3 w-3 text-indigo-400" />
              <span>Try Sample GET Request</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const navItems: { id: ResponseSubTab; label: string; count?: number }[] = [
    { id: "pretty", label: "Pretty" },
    { id: "raw", label: "Raw" },
    { id: "headers", label: "Headers", count: displayedPayload.headers.length },
  ];

  const hasOverrides =
    Boolean(activeExample) &&
    (activeExample!.request_overrides.headers.length > 0 ||
      activeExample!.request_overrides.query_params.length > 0 ||
      Boolean(activeExample!.request_overrides.body));

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-surface-canvas">
      {renderSourceSelector()}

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

        <div className="flex items-center gap-1.5 text-xs">
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${getStatusBadgeClasses(
              displayedPayload.status,
            )}`}
          >
            {displayedPayload.status} {displayedPayload.statusText}
          </span>

          {displayedPayload.elapsedMs !== null && (
            <span className="font-mono text-[11px] text-zinc-400">
              {formatLatency(displayedPayload.elapsedMs)}
            </span>
          )}

          <span className="font-mono text-[11px] text-zinc-500">
            {formatBytes(displayedPayload.sizeBytes)}
          </span>

          {effectiveSelection === "live" && liveResponse && (
            <button
              type="button"
              onClick={() => {
                setExampleDraftName(
                  `${liveResponse.status}${
                    liveResponse.status_text ? ` ${liveResponse.status_text}` : ""
                  }`,
                );
                setSavingPromptOpen((v) => !v);
              }}
              title="Save Live Response as Offline Example"
              className="flex h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 text-[11px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-amber-300"
            >
              <BookmarkPlus className="h-3 w-3 text-amber-400" />
              <span>Save Example</span>
            </button>
          )}

          {typeof effectiveSelection === "number" && (
            <button
              type="button"
              onClick={() => deleteSavedExample(effectiveSelection)}
              title="Delete Saved Example"
              className="flex h-6 items-center rounded border border-zinc-800 bg-zinc-900 px-1.5 text-zinc-400 hover:border-rose-500/40 hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}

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

      {/* Inline "Save Live Response as Example" prompt */}
      {savingPromptOpen && effectiveSelection === "live" && (
        <div className="flex items-center gap-2 border-b border-zinc-800/80 bg-zinc-900/60 px-3 py-1.5">
          <span className="text-[11px] text-zinc-400 shrink-0">Example Name:</span>
          <input
            autoFocus
            type="text"
            value={exampleDraftName}
            onChange={(e) => setExampleDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                saveLiveResponseAsExample(exampleDraftName);
                setSavingPromptOpen(false);
              } else if (e.key === "Escape") {
                setSavingPromptOpen(false);
              }
            }}
            className="h-6 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              saveLiveResponseAsExample(exampleDraftName);
              setSavingPromptOpen(false);
            }}
            className="h-6 rounded bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-500"
          >
            Save
          </button>
        </div>
      )}

      {/* Saved Example Metadata & Request Overrides Banner */}
      {activeExample && typeof effectiveSelection === "number" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-amber-950/15 px-3 py-1.5 text-[11px]">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <input
              type="text"
              value={activeExample.name}
              onChange={(e) => renameSavedExample(effectiveSelection, e.target.value)}
              title="Click to rename saved example"
              className="h-6 w-44 rounded border border-transparent bg-transparent px-1.5 font-medium text-amber-200 hover:border-zinc-800 focus:border-indigo-500 focus:bg-zinc-950 focus:outline-none"
            />
            {hasOverrides && (
              <span className="truncate font-mono text-[10px] text-zinc-400">
                Overrides:{" "}
                {[
                  ...activeExample.request_overrides.headers.map(
                    (h) => `${h.key}: ${h.value}`,
                  ),
                  ...activeExample.request_overrides.query_params.map(
                    (q) => `?${q.key}=${q.value}`,
                  ),
                ].join(", ")}
              </span>
            )}
          </div>

          {hasOverrides && (
            <button
              type="button"
              onClick={() => applyExampleOverrides(effectiveSelection)}
              className="flex shrink-0 items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20"
            >
              <Play className="h-2.5 w-2.5" />
              <span>Apply Overrides</span>
            </button>
          )}
        </div>
      )}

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
            {displayedPayload.body}
          </pre>
        )}

        {subTab === "headers" && (
          <div className="space-y-3 p-3">
            {displayedPayload.resolvedUrl && (
              <div className="rounded-md border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 text-xs">
                <span className="text-zinc-500">Resolved URL: </span>
                <span className="font-mono text-zinc-200 break-all selectable-text">
                  {displayedPayload.resolvedUrl}
                </span>
              </div>
            )}

            <div className="rounded-md border border-zinc-800/80 overflow-hidden bg-zinc-900/30">
              <div className="grid grid-cols-[1fr_1.6fr] border-b border-zinc-800/80 bg-zinc-900/70 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
                <span>Header</span>
                <span className="border-l border-zinc-800/80 pl-3">Value</span>
              </div>
              <div className="divide-y divide-zinc-800/60">
                {displayedPayload.headers.map((h, idx) => (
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
