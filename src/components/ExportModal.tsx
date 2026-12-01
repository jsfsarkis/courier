import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpFromLine,
  Check,
  Copy,
  FolderOutput,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { toCurlCommand } from "../lib/converters/curl";
import {
  exportToHoppscotchJson,
  type ImportedCollectionBundle,
} from "../lib/converters/hoppscotch";
import {
  requestToMarkdownSpec,
  workspaceToMarkdownSpec,
} from "../lib/converters/markdownSpec";
import {
  parentFolderFromRelPath,
  resolveInheritedContext,
} from "../lib/inheritance";
import {
  exportYamlBundleToFolder,
  pickSavePathAndWrite,
  pickWorkspaceDirectory,
} from "../lib/ipc";
import { useAppStore, type ExportTargetKind } from "../store/useAppStore";
import { createDefaultAuthConfig } from "../types";

export function ExportModal() {
  const exportInitialKind = useAppStore((s) => s.exportInitialKind);
  const closeExportModal = useAppStore((s) => s.closeExportModal);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);

  const [exportKind, setExportKind] = useState<ExportTargetKind>(exportInitialKind);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    setExportKind(exportInitialKind);
  }, [exportInitialKind]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const inheritedContext = useMemo(
    () =>
      activeWorkspacePath
        ? resolveInheritedContext(
            workspaceSnapshot,
            parentFolderFromRelPath(activeTab.relPath),
            activeTab.spec.headers,
          )
        : null,
    [activeWorkspacePath, workspaceSnapshot, activeTab],
  );

  const syntheticBundleFromCurrentState = useMemo<ImportedCollectionBundle>(() => {
    if (workspaceSnapshot) {
      return {
        collection: workspaceSnapshot.collection,
        folders: workspaceSnapshot.folders,
        requests: workspaceSnapshot.requests,
      };
    }
    return {
      collection: {
        name: "Courier Scratchpad",
        description: "",
        auth: createDefaultAuthConfig("none"),
        headers: [],
        order: [],
      },
      folders: [],
      requests: tabs.map((t, idx) => ({
        rel_path: `request-${idx + 1}.yaml`,
        spec: t.spec,
      })),
    };
  }, [workspaceSnapshot, tabs]);

  const exportPreviewText = useMemo(() => {
    switch (exportKind) {
      case "md-request":
        return requestToMarkdownSpec(activeTab.spec, inheritedContext);
      case "md-collection":
        return workspaceSnapshot
          ? workspaceToMarkdownSpec(workspaceSnapshot)
          : tabs.map((t) => requestToMarkdownSpec(t.spec, null)).join("\n\n---\n\n");
      case "curl":
        return toCurlCommand(
          activeTab.spec,
          environmentBundle.resolved_variables,
        );
      case "hoppscotch-json":
        return exportToHoppscotchJson(syntheticBundleFromCurrentState);
    }
  }, [
    exportKind,
    activeTab.spec,
    inheritedContext,
    workspaceSnapshot,
    tabs,
    environmentBundle.resolved_variables,
    syntheticBundleFromCurrentState,
  ]);

  const copyExport = async () => {
    await navigator.clipboard.writeText(exportPreviewText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const saveExportFile = async () => {
    const baseName =
      exportKind === "md-request"
        ? activeTab.spec.name || "request-spec"
        : workspaceSnapshot?.collection.name || activeTab.spec.name || "courier-export";
    const slug = baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const defaultName =
      exportKind === "hoppscotch-json" ? `${slug}.json` : `${slug}.md`;
    const saved = await pickSavePathAndWrite(defaultName, exportPreviewText);
    if (saved) {
      setStatusMessage({ ok: true, text: `Saved to ${saved}` });
    }
  };

  const exportYamlFolder = async () => {
    const dest = await pickWorkspaceDirectory();
    if (!dest) return;
    setBusy(true);
    try {
      await exportYamlBundleToFolder(dest, syntheticBundleFromCurrentState);
      setStatusMessage({ ok: true, text: `Exported YAML folder to ${dest}` });
    } catch (err) {
      setStatusMessage({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={closeExportModal}
    >
      <div
        className="flex h-[78vh] max-h-[640px] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-zinc-800 bg-surface-canvas shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 bg-surface-panel/70 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <ArrowUpFromLine className="h-3.5 w-3.5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Export Request or Collection
              </h2>
              <p className="text-[11px] text-zinc-500">
                AI Markdown Specs, cURL commands, Hoppscotch JSON, or Git-ready YAML folders.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeExportModal}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col p-4 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setExportKind("md-request")}
                className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  exportKind === "md-request"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                <Sparkles className="h-3 w-3 text-indigo-400" />
                <span>AI Markdown (Request)</span>
              </button>

              <button
                type="button"
                onClick={() => setExportKind("curl")}
                className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  exportKind === "curl"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                <Terminal className="h-3 w-3 text-emerald-400" />
                <span>cURL</span>
              </button>

              <div className="mx-1 h-4 w-px bg-zinc-800" />

              <button
                type="button"
                onClick={() => setExportKind("md-collection")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  exportKind === "md-collection"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                AI Markdown (Collection)
              </button>

              <button
                type="button"
                onClick={() => setExportKind("hoppscotch-json")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  exportKind === "hoppscotch-json"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                Hoppscotch JSON
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void exportYamlFolder()}
              className="flex items-center gap-1.5 rounded border border-zinc-700/80 bg-surface-panel px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
            >
              <FolderOutput className="h-3.5 w-3.5 text-amber-400" />
              <span>Export YAML Folder...</span>
            </button>
          </div>

          <textarea
            readOnly
            value={exportPreviewText}
            className="flex-1 min-h-0 w-full resize-none rounded-md border border-zinc-800 bg-surface-panel/70 p-3 font-mono text-xs text-zinc-200 focus:outline-none"
          />

          {statusMessage && (
            <p
              className={`text-xs ${
                statusMessage.ok ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {statusMessage.text}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 pt-3">
            {exportKind !== "curl" && (
              <button
                type="button"
                onClick={() => void saveExportFile()}
                className="h-8 rounded border border-zinc-800 bg-surface-panel px-3 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Save to File...
              </button>
            )}
            <button
              type="button"
              onClick={() => void copyExport()}
              className="flex h-8 items-center gap-1.5 rounded bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy to Clipboard</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
