import { useMemo, useState, type RefObject } from "react";
import { ArrowUpFromLine, Check, FileText, Terminal } from "lucide-react";
import { toCurlCommand } from "../lib/converters/curl";
import { requestToMarkdownSpec } from "../lib/converters/markdownSpec";
import {
  parentFolderFromRelPath,
  resolveInheritedContext,
} from "../lib/inheritance";
import { analyzeRequestVariables } from "../lib/variables";
import { useAppStore } from "../store/useAppStore";
import type { RequestSubTab } from "../types";
import { AuthEditor } from "./AuthEditor";
import { BodyEditor } from "./BodyEditor";
import { KeyValueTable } from "./KeyValueTable";
import { MarkdownDocsEditor } from "./MarkdownDocsEditor";
import { SettingsEditor } from "./SettingsEditor";
import { UrlBar } from "./UrlBar";

interface RequestPaneProps {
  urlInputRef?: RefObject<HTMLInputElement | null>;
}

export function RequestPane({ urlInputRef }: RequestPaneProps) {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const requestSubTabByTab = useAppStore((s) => s.requestSubTabByTab);
  const setRequestSubTab = useAppStore((s) => s.setRequestSubTab);
  const setDescription = useAppStore((s) => s.setDescription);
  const setQueryParams = useAppStore((s) => s.setQueryParams);
  const setPathParams = useAppStore((s) => s.setPathParams);
  const setHeaders = useAppStore((s) => s.setHeaders);
  const setBody = useAppStore((s) => s.setBody);
  const setAuth = useAppStore((s) => s.setAuth);
  const setSettings = useAppStore((s) => s.setSettings);
  const openExportModal = useAppStore((s) => s.openExportModal);

  const [copiedAction, setCopiedAction] = useState<"curl" | "md" | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const { spec } = activeTab;
  const subTab: RequestSubTab = requestSubTabByTab[activeTab.id] ?? "params";
  const isTeamWorkspace = Boolean(activeWorkspacePath);
  const parentFolderPath = parentFolderFromRelPath(activeTab.relPath);
  const resolvedVars = environmentBundle.resolved_variables;

  const inheritedContext = useMemo(
    () =>
      isTeamWorkspace
        ? resolveInheritedContext(workspaceSnapshot, parentFolderPath, spec.headers)
        : null,
    [isTeamWorkspace, workspaceSnapshot, parentFolderPath, spec.headers],
  );

  const variableAnalysis = useMemo(
    () => analyzeRequestVariables(spec, inheritedContext, resolvedVars),
    [spec, inheritedContext, resolvedVars],
  );

  const inheritedActiveHeaderCount =
    inheritedContext?.inheritedHeaders.filter((h) => !h.overriddenByRequest).length ?? 0;

  const activeParamCount =
    spec.query_params.filter((p) => p.active && p.key.trim()).length +
    spec.path_params.filter((p) => p.active && p.key.trim()).length;
  const activeHeaderCount =
    spec.headers.filter((h) => h.active && h.key.trim()).length +
    inheritedActiveHeaderCount;
  const hasBody = spec.body.mode !== "none";
  const hasAuth =
    spec.auth.type === "inherit"
      ? Boolean(
          inheritedContext && inheritedContext.inheritedAuth.auth.type !== "none",
        )
      : spec.auth.type !== "none";
  const hasDocs = spec.description.trim().length > 0;

  const navItems: { id: RequestSubTab; label: string; count?: number; dot?: boolean }[] = [
    { id: "params", label: "Params", count: activeParamCount },
    { id: "headers", label: "Headers", count: activeHeaderCount },
    { id: "body", label: "Body", dot: hasBody },
    { id: "auth", label: "Auth", dot: hasAuth },
    { id: "docs", label: "Docs", dot: hasDocs },
    { id: "settings", label: "Settings" },
  ];

  const handleQuickCopy = async (kind: "curl" | "md") => {
    const text =
      kind === "curl"
        ? toCurlCommand(spec, resolvedVars)
        : requestToMarkdownSpec(spec, inheritedContext);
    await navigator.clipboard.writeText(text);
    setCopiedAction(kind);
    setTimeout(() => setCopiedAction(null), 1400);
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-surface-canvas">
      <UrlBar urlInputRef={urlInputRef} variableAnalysis={variableAnalysis} />

      <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/90 px-3 gap-2">
        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const isCurrent = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRequestSubTab(activeTab.id, item.id)}
                className={`relative flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                  isCurrent ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{item.label}</span>
                {typeof item.count === "number" && item.count > 0 && (
                  <span className="rounded-full bg-zinc-800 px-1.5 py-0.2 font-mono text-[10px] text-zinc-300">
                    {item.count}
                  </span>
                )}
                {item.dot && (
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                )}
                {isCurrent && (
                  <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleQuickCopy("curl")}
            title="Copy Request as cURL"
            className="flex h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900/70 px-2 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            {copiedAction === "curl" ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Terminal className="h-3 w-3" />
            )}
            <span>cURL</span>
          </button>

          <button
            type="button"
            onClick={() => void handleQuickCopy("md")}
            title="Copy as AI Markdown Spec (for coding agents & PRs)"
            className="flex h-6 items-center gap-1 rounded border border-zinc-800 bg-surface-panel px-2 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            {copiedAction === "md" ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <FileText className="h-3 w-3" />
            )}
            <span>AI Spec</span>
          </button>

          <button
            type="button"
            onClick={() => openExportModal("md-request")}
            title="Preview or Save Export (AI Spec, cURL, Hoppscotch JSON, YAML)"
            className="flex h-6 items-center gap-1 rounded border border-zinc-800 bg-surface-panel px-2 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <ArrowUpFromLine className="h-3 w-3 text-emerald-400" />
            <span>Export</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {subTab === "params" && (
          <div className="space-y-4 p-3">
            {spec.path_params.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-0.5">
                  Path Variables
                </div>
                <KeyValueTable
                  items={spec.path_params}
                  onChange={setPathParams}
                  valuePlaceholder="Path segment value"
                  readOnlyKeys
                  resolvedVariables={resolvedVars}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-0.5">
                Query Parameters
              </div>
              <KeyValueTable
                items={spec.query_params}
                onChange={setQueryParams}
                keyPlaceholder="Parameter"
                valuePlaceholder="Value"
                resolvedVariables={resolvedVars}
              />
            </div>
          </div>
        )}

        {subTab === "headers" && (
          <div className="space-y-4 p-3">
            {inheritedContext && inheritedContext.inheritedHeaders.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-0.5">
                  Inherited Parent Headers
                </div>
                <div className="rounded-md border border-zinc-800/80 overflow-hidden bg-zinc-900/25 divide-y divide-zinc-800/60">
                  {inheritedContext.inheritedHeaders.map((h) => (
                    <div
                      key={h.key}
                      className={`grid grid-cols-[1fr_1.2fr_auto] items-center gap-2 px-3 py-1.5 font-mono text-xs ${
                        h.overriddenByRequest ? "opacity-45 line-through" : ""
                      }`}
                    >
                      <span className="truncate text-zinc-300">{h.key}</span>
                      <span className="truncate text-zinc-400">{h.value}</span>
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-sans text-[10px] text-zinc-500 no-underline">
                        {h.overriddenByRequest ? "Overridden" : h.sourceName}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              {inheritedContext && inheritedContext.inheritedHeaders.length > 0 && (
                <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-0.5">
                  Request Headers
                </div>
              )}
              <KeyValueTable
                items={spec.headers}
                onChange={setHeaders}
                keyPlaceholder="Header"
                valuePlaceholder="Value"
                resolvedVariables={resolvedVars}
              />
            </div>
          </div>
        )}

        {subTab === "body" && <BodyEditor body={spec.body} onChange={setBody} />}

        {subTab === "auth" && (
          <AuthEditor
            auth={spec.auth}
            allowInherit={isTeamWorkspace}
            inheritedPreview={inheritedContext?.inheritedAuth ?? null}
            onChange={setAuth}
          />
        )}

        {subTab === "docs" && (
          <MarkdownDocsEditor value={spec.description} onChange={setDescription} />
        )}

        {subTab === "settings" && (
          <SettingsEditor settings={spec.settings} onChange={setSettings} />
        )}
      </div>
    </div>
  );
}
