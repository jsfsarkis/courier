import { useEffect, useState, type RefObject } from "react";
import { AlertTriangle, ArrowRight, Loader2, RotateCcw, Save, Send } from "lucide-react";
import { isCurlCommand, parseCurlCommand } from "../lib/converters/curl";
import { isTabDirty } from "../lib/inheritance";
import { getMethodTextColor } from "../lib/methodColors";
import { buildDisplayUrl } from "../lib/urlSync";
import type { RequestVariableAnalysis } from "../lib/variables";
import { useAppStore } from "../store/useAppStore";
import { HTTP_METHODS, type HttpMethod } from "../types";

interface UrlBarProps {
  urlInputRef?: RefObject<HTMLInputElement | null>;
  variableAnalysis?: RequestVariableAnalysis;
}

export function UrlBar({ urlInputRef, variableAnalysis }: UrlBarProps) {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const sendingByTab = useAppStore((s) => s.sendingByTab);
  const setMethod = useAppStore((s) => s.setMethod);
  const setUrlFromBar = useAppStore((s) => s.setUrlFromBar);
  const sendActiveRequest = useAppStore((s) => s.sendActiveRequest);
  const saveActiveTab = useAppStore((s) => s.saveActiveTab);
  const revertActiveTab = useAppStore((s) => s.revertActiveTab);
  const openEnvModal = useAppStore((s) => s.openEnvModal);
  const applyImportedRequestToTab = useAppStore((s) => s.applyImportedRequestToTab);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const isSending = Boolean(sendingByTab[activeTab.id]);
  const isTeamWorkspace = Boolean(activeWorkspacePath);
  const dirty = isTabDirty(activeTab, isTeamWorkspace);
  const canRevert = isTeamWorkspace && dirty && activeTab.savedSpec !== null;
  const computedDisplayUrl = buildDisplayUrl(activeTab.spec.url, activeTab.spec.query_params);

  const [focusedText, setFocusedText] = useState<string | null>(null);

  useEffect(() => {
    setFocusedText(null);
  }, [activeTab.id]);

  const inputValue = focusedText !== null ? focusedText : computedDisplayUrl;
  const unresolved = variableAnalysis?.unresolvedVariables ?? [];
  const showSubBar =
    Boolean(variableAnalysis?.hasDynamicUrl) || unresolved.length > 0;

  return (
    <div className="border-b border-zinc-800/90 bg-zinc-950 px-3 py-2.5 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <div className="flex flex-1 min-w-0 items-center rounded-md border border-zinc-800 bg-zinc-900/80 transition-colors focus-within:border-indigo-500/70 focus-within:bg-zinc-900">
          <select
            aria-label="HTTP Method"
            value={activeTab.spec.method}
            onChange={(e) => setMethod(e.target.value as HttpMethod)}
            className={`h-8 cursor-pointer bg-transparent pl-2.5 pr-1.5 font-mono text-xs font-semibold focus:outline-none ${getMethodTextColor(
              activeTab.spec.method,
            )}`}
          >
            {HTTP_METHODS.map((m) => (
              <option key={m} value={m} className="bg-zinc-900 text-zinc-100">
                {m}
              </option>
            ))}
          </select>

          <div className="h-4 w-px bg-zinc-800 shrink-0" />

          <input
            ref={urlInputRef}
            type="text"
            spellCheck={false}
            autoComplete="off"
            placeholder="<<base_url>>/v1/items/:id?page=1 (or paste cURL)"
            value={inputValue}
            onFocus={() => setFocusedText(computedDisplayUrl)}
            onBlur={() => setFocusedText(null)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (isCurlCommand(pasted)) {
                try {
                  const parsed = parseCurlCommand(pasted);
                  e.preventDefault();
                  setFocusedText(null);
                  applyImportedRequestToTab(parsed);
                  e.currentTarget.blur();
                } catch {
                  // Fall back to regular text paste if the cURL snippet is incomplete.
                }
              }
            }}
            onChange={(e) => {
              const val = e.target.value;
              setFocusedText(val);
              setUrlFromBar(val);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void sendActiveRequest();
              }
            }}
            className="h-8 flex-1 min-w-0 bg-transparent px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
          />
        </div>

        {isTeamWorkspace && (
          <>
            {canRevert && (
              <button
                type="button"
                onClick={revertActiveTab}
                title="Discard local draft and revert to saved .yaml"
                className="flex h-8 shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Revert</span>
              </button>
            )}

            <button
              type="button"
              disabled={!dirty}
              onClick={() => void saveActiveTab()}
              title={
                dirty
                  ? "Save draft to .yaml file (Cmd/Ctrl+S)"
                  : "Saved to .yaml on disk"
              }
              className={`flex h-8 shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                dirty
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                  : "border-zinc-800/80 bg-zinc-900/40 text-zinc-500 cursor-default"
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save</span>
            </button>
          </>
        )}

        <button
          type="button"
          disabled={isSending}
          onClick={() => void sendActiveRequest()}
          title="Send Request (Cmd/Ctrl+Enter)"
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSending ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Sending</span>
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </>
          )}
        </button>
      </div>

      {showSubBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
          {variableAnalysis?.hasDynamicUrl ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 text-zinc-500">
              <ArrowRight className="h-3 w-3 shrink-0 text-indigo-400" />
              <span className="truncate font-mono text-zinc-300 selectable-text">
                {variableAnalysis.resolvedUrlPreview}
              </span>
            </div>
          ) : (
            <span />
          )}

          {unresolved.length > 0 && (
            <button
              type="button"
              onClick={() => openEnvModal("environments")}
              title="Click to define missing environment or .env secret variables"
              className="flex shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300 transition-colors hover:bg-amber-500/20"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>Unresolved: {unresolved.join(", ")}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
