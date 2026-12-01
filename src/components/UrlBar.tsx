import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Send,
} from "lucide-react";
import { isCurlCommand, parseCurlCommand } from "../lib/converters/curl";
import { isTabDirty, parentFolderFromRelPath } from "../lib/inheritance";
import { getMethodBadgeClasses, getMethodTextColor } from "../lib/methodColors";
import { isApplePlatform } from "../lib/platform";
import { buildDisplayUrl } from "../lib/urlSync";
import {
  tokenizeUrlForHighlight,
  type RequestVariableAnalysis,
} from "../lib/variables";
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
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const sendingByTab = useAppStore((s) => s.sendingByTab);
  const setMethod = useAppStore((s) => s.setMethod);
  const setUrlFromBar = useAppStore((s) => s.setUrlFromBar);
  const renameTab = useAppStore((s) => s.renameTab);
  const setRequestSubTab = useAppStore((s) => s.setRequestSubTab);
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
  const computedDisplayUrl = buildDisplayUrl(
    activeTab.spec.url,
    activeTab.spec.query_params,
  );
  const isMac = isApplePlatform();

  const [focusedText, setFocusedText] = useState<string | null>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [methodMenuOpen, setMethodMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const methodMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFocusedText(null);
    setScrollLeft(0);
    setEditingTitle(false);
  }, [activeTab.id]);

  useEffect(() => {
    if (!methodMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (methodMenuRef.current && !methodMenuRef.current.contains(e.target as Node)) {
        setMethodMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMethodMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [methodMenuOpen]);

  const inputValue = focusedText !== null ? focusedText : computedDisplayUrl;
  const unresolved = variableAnalysis?.unresolvedVariables ?? [];

  const highlightTokens = useMemo(
    () =>
      tokenizeUrlForHighlight(
        inputValue,
        environmentBundle.resolved_variables,
        activeTab.spec.path_params,
      ),
    [
      inputValue,
      environmentBundle.resolved_variables,
      activeTab.spec.path_params,
    ],
  );

  // Deduplicated interactive variable/path badges referenced inside the URL bar.
  const urlTokenBadges = useMemo(() => {
    const seen = new Set<string>();
    return highlightTokens.filter((t) => {
      if (t.kind === "text" || !t.name) return false;
      const key = `${t.kind}:${t.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [highlightTokens]);

  const showSubBar =
    Boolean(variableAnalysis?.hasDynamicUrl) ||
    unresolved.length > 0 ||
    urlTokenBadges.length > 0;

  const folderContext = parentFolderFromRelPath(activeTab.relPath);
  const breadcrumbPrefix = isTeamWorkspace
    ? folderContext
      ? `${workspaceSnapshot?.collection.name ?? "Workspace"} / ${folderContext}`
      : (workspaceSnapshot?.collection.name ?? "Workspace")
    : "Scratchpad";

  const commitTitleRename = () => {
    void renameTab(activeTab.id, draftTitle);
    setEditingTitle(false);
  };

  return (
    <div className="border-b border-zinc-800/90 bg-surface-canvas px-3 pt-2 pb-2.5 space-y-1.5">
      {/* Editable Request Breadcrumb & Title Row */}
      <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[11px] text-zinc-500">
            {breadcrumbPrefix}
          </span>
          <span className="text-zinc-600">/</span>

          {editingTitle ? (
            <input
              autoFocus
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitleRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTitleRename();
                if (e.key === "Escape") setEditingTitle(false);
              }}
              className="h-6 w-56 rounded border border-indigo-500/80 bg-surface-panel px-1.5 text-xs font-medium text-zinc-100 focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftTitle(activeTab.spec.name || "Untitled Request");
                setEditingTitle(true);
              }}
              title="Click to rename request"
              className="group flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 font-medium text-zinc-200 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
            >
              <span className="truncate">
                {activeTab.spec.name || "Untitled Request"}
              </span>
              <Pencil className="h-3 w-3 shrink-0 text-zinc-500 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          )}

          {isTeamWorkspace && dirty && (
            <span
              title="Unsaved local draft — press Cmd/Ctrl+S to write to .yaml"
              className="rounded-full bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-medium text-amber-300"
            >
              Draft
            </span>
          )}
        </div>

        {activeTab.relPath && (
          <span className="hidden truncate font-mono text-[10px] text-zinc-500 sm:inline">
            {activeTab.relPath}
          </span>
        )}
      </div>

      {/* Primary Method + Highlighted URL Input + Actions Row */}
      <div className="flex items-center gap-1.5">
        <div className="flex flex-1 min-w-0 items-center rounded-md border border-zinc-700/80 bg-surface-panel transition-all focus-within:border-indigo-500/80 focus-within:ring-2 focus-within:ring-indigo-500/15">
          {/* Custom Color-Badged HTTP Method Picker */}
          <div ref={methodMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-label="HTTP Method"
              onClick={() => setMethodMenuOpen((v) => !v)}
              className={`flex h-9 cursor-pointer items-center gap-1 pl-3 pr-2 font-mono text-xs font-semibold transition-colors hover:bg-zinc-800/60 rounded-l-md focus:outline-none ${getMethodTextColor(
                activeTab.spec.method,
              )}`}
            >
              <span>{activeTab.spec.method}</span>
              <ChevronDown className="h-3 w-3 text-zinc-500" />
            </button>

            {methodMenuOpen && (
              <div className="absolute left-0 top-9 z-50 mt-1 w-32 rounded-lg border border-zinc-800 bg-surface-canvas p-1 shadow-2xl">
                {HTTP_METHODS.map((m) => {
                  const selected = m === activeTab.spec.method;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setMethod(m as HttpMethod);
                        setMethodMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-mono text-xs transition-colors ${
                        selected
                          ? "bg-zinc-800/90 font-semibold text-zinc-100"
                          : "hover:bg-zinc-800/60"
                      }`}
                    >
                      <span
                        className={`rounded border px-1.5 py-0.2 text-[10px] font-semibold ${getMethodBadgeClasses(
                          m,
                        )}`}
                      >
                        {m}
                      </span>
                      {selected && (
                        <Check className="h-3.5 w-3.5 text-indigo-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="h-4 w-px bg-zinc-800 shrink-0" />

          {/* Synchronized Monospace Syntax-Highlighted URL Input */}
          <div className="relative flex-1 min-w-0 h-9 overflow-hidden">
            {inputValue.length > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-2.5 font-mono text-[13px] whitespace-pre"
              >
                <span style={{ transform: `translateX(-${scrollLeft}px)` }}>
                  {highlightTokens.map((tok, i) => {
                    if (tok.kind === "var-resolved") {
                      return (
                        <span
                          key={i}
                          className="bg-emerald-500/15 text-emerald-300 rounded-xs"
                        >
                          {tok.raw}
                        </span>
                      );
                    }
                    if (tok.kind === "var-unresolved") {
                      return (
                        <span
                          key={i}
                          className="bg-amber-500/15 text-amber-300 underline decoration-amber-400/70 rounded-xs"
                        >
                          {tok.raw}
                        </span>
                      );
                    }
                    if (tok.kind === "path-param-set") {
                      return (
                        <span
                          key={i}
                          className="bg-sky-500/15 text-sky-300 rounded-xs"
                        >
                          {tok.raw}
                        </span>
                      );
                    }
                    if (tok.kind === "path-param-empty") {
                      return (
                        <span
                          key={i}
                          className="bg-amber-500/15 text-amber-300 rounded-xs"
                        >
                          {tok.raw}
                        </span>
                      );
                    }
                    return (
                      <span key={i} className="text-zinc-100">
                        {tok.raw}
                      </span>
                    );
                  })}
                </span>
              </div>
            )}

            <input
              ref={urlInputRef}
              type="text"
              spellCheck={false}
              autoComplete="off"
              placeholder="<<base_url>>/v1/items/:id?page=1 (or paste cURL)"
              value={inputValue}
              onFocus={(e) => {
                setFocusedText(computedDisplayUrl);
                setScrollLeft(e.currentTarget.scrollLeft);
              }}
              onBlur={() => {
                setFocusedText(null);
                setScrollLeft(0);
              }}
              onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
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
                setScrollLeft(e.currentTarget.scrollLeft);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void sendActiveRequest();
                }
              }}
              className={`relative z-10 h-9 w-full bg-transparent px-2.5 font-mono text-[13px] caret-zinc-100 placeholder:text-zinc-500 focus:outline-none ${
                inputValue.length > 0 ? "text-transparent" : "text-zinc-100"
              }`}
            />
          </div>
        </div>

        {isTeamWorkspace && (
          <>
            {canRevert && (
              <button
                type="button"
                onClick={revertActiveTab}
                title="Discard local draft and revert to saved .yaml"
                className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-surface-panel px-2.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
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
              className={`flex h-9 shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors ${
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
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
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
              <kbd className="ml-0.5 hidden rounded bg-indigo-500/60 px-1 py-0.2 font-mono text-[10px] text-indigo-100 sm:inline">
                {isMac ? "⌘↵" : "⌃↵"}
              </kbd>
            </>
          )}
        </button>
      </div>

      {/* Live Resolved URL & Interactive Variable Inspection Strip */}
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

          <div className="flex flex-wrap items-center gap-1">
            {urlTokenBadges.map((tok) => {
              if (tok.kind === "path-param-set" || tok.kind === "path-param-empty") {
                return (
                  <button
                    key={`${tok.kind}:${tok.name}`}
                    type="button"
                    onClick={() => setRequestSubTab(activeTab.id, "params")}
                    title={
                      tok.resolvedValue
                        ? `Path variable :${tok.name} = ${tok.resolvedValue} (click to edit)`
                        : `Path variable :${tok.name} is empty (click to set value)`
                    }
                    className={`rounded border px-1.5 py-0.2 font-mono text-[10px] transition-colors ${
                      tok.resolvedValue
                        ? "border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                        : "border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                    }`}
                  >
                    :{tok.name}
                    {tok.resolvedValue ? `=${tok.resolvedValue}` : " (unset)"}
                  </button>
                );
              }

              if (tok.kind === "var-resolved") {
                return (
                  <button
                    key={`resolved:${tok.name}`}
                    type="button"
                    onClick={() => openEnvModal("effective")}
                    title={`${tok.name} = ${tok.resolvedValue ?? ""} (${tok.source ?? "environment"})`}
                    className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.2 font-mono text-[10px] text-emerald-300 transition-colors hover:bg-emerald-500/20"
                  >
                    {tok.name}
                  </button>
                );
              }

              return null;
            })}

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
        </div>
      )}
    </div>
  );
}
