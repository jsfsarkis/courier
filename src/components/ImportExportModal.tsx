import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Copy,
  FileJson,
  FolderOpen,
  FolderOutput,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { parseCurlCommand, toCurlCommand } from "../lib/converters/curl";
import {
  detectJsonImportKind,
  parseEnvironmentJson,
} from "../lib/converters/environments";
import {
  exportToHoppscotchJson,
  parseHoppscotchJson,
  type ImportedCollectionBundle,
} from "../lib/converters/hoppscotch";
import {
  requestToMarkdownSpec,
  workspaceToMarkdownSpec,
} from "../lib/converters/markdownSpec";
import { parsePostmanJson } from "../lib/converters/postman";
import {
  parentFolderFromRelPath,
  resolveInheritedContext,
} from "../lib/inheritance";
import {
  exportYamlBundleToFolder,
  pickJsonFileAndRead,
  pickSavePathAndWrite,
  pickWorkspaceDirectory,
} from "../lib/ipc";
import { useAppStore, type ImportExportMode } from "../store/useAppStore";
import { createDefaultAuthConfig } from "../types";

type ImportSourceKind = "hoppscotch" | "postman" | "environment" | "curl";
type ImportTargetChoice = "local" | "current" | "custom";
type ExportTargetKind = "md-request" | "md-collection" | "curl" | "hoppscotch-json";

export function ImportExportModal() {
  const importExportMode = useAppStore((s) => s.importExportMode);
  const closeImportExportModal = useAppStore((s) => s.closeImportExportModal);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const applyImportedRequestToTab = useAppStore((s) => s.applyImportedRequestToTab);
  const importCollectionAction = useAppStore((s) => s.importCollectionAction);
  const importEnvironmentsAction = useAppStore((s) => s.importEnvironmentsAction);

  const defaultTargetChoice: ImportTargetChoice =
    activeWorkspacePath &&
    !(
      workspaceSnapshot?.is_local_collection &&
      (workspaceSnapshot.requests.length > 0 || workspaceSnapshot.folders.length > 0)
    )
      ? "current"
      : "local";

  const [mode, setMode] = useState<ImportExportMode>(importExportMode);
  const [importKind, setImportKind] = useState<ImportSourceKind>("hoppscotch");
  const [targetChoice, setTargetChoice] =
    useState<ImportTargetChoice>(defaultTargetChoice);
  const [customFolderPath, setCustomFolderPath] = useState<string | null>(null);
  const [rawInput, setRawInput] = useState("");
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [targetSubfolder, setTargetSubfolder] = useState("");
  const [statusMessage, setStatusMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const [exportKind, setExportKind] = useState<ExportTargetKind>("md-request");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMode(importExportMode);
  }, [importExportMode]);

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

  const chooseJsonFile = async () => {
    setStatusMessage(null);
    const picked = await pickJsonFileAndRead();
    if (!picked) return;
    setSelectedFilePath(picked.path);
    setRawInput(picked.contents);

    const detected = detectJsonImportKind(picked.contents);
    if (detected) {
      setImportKind(detected);
    }
  };

  const chooseCustomDestinationFolder = async () => {
    setStatusMessage(null);
    const dir = await pickWorkspaceDirectory();
    if (dir) {
      setCustomFolderPath(dir);
      setTargetChoice("custom");
    }
  };

  const runImport = async () => {
    if (!rawInput.trim()) {
      setStatusMessage({ ok: false, text: "Paste JSON / cURL or choose a file first." });
      return;
    }

    setBusy(true);
    setStatusMessage(null);
    try {
      if (importKind === "curl") {
        const spec = parseCurlCommand(rawInput);
        applyImportedRequestToTab(spec);
        closeImportExportModal();
        return;
      }

      const detected = detectJsonImportKind(rawInput);
      const effectiveKind = detected ?? importKind;

      if (effectiveKind === "environment") {
        const envs = parseEnvironmentJson(rawInput);
        await importEnvironmentsAction(envs);
        closeImportExportModal();
        return;
      }

      let destFolder = customFolderPath;
      if (targetChoice === "custom" && !destFolder) {
        destFolder = await pickWorkspaceDirectory();
        if (!destFolder) {
          return;
        }
        setCustomFolderPath(destFolder);
      }

      const bundle =
        effectiveKind === "hoppscotch"
          ? parseHoppscotchJson(rawInput)
          : parsePostmanJson(rawInput);

      const destination =
        targetChoice === "local"
          ? ({ kind: "local" } as const)
          : targetChoice === "custom"
            ? ({
                kind: "custom",
                folderPath: destFolder!,
                targetSubfolder: targetSubfolder.trim(),
              } as const)
            : ({
                kind: "current",
                targetSubfolder: targetSubfolder.trim(),
              } as const);

      await importCollectionAction(bundle, destination);
      closeImportExportModal();
    } catch (err) {
      setStatusMessage({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const copyExport = async () => {
    await navigator.clipboard.writeText(exportPreviewText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const saveExportFile = async () => {
    const baseName = workspaceSnapshot?.collection.name || activeTab.spec.name || "courier-export";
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
      onClick={closeImportExportModal}
    >
      <div
        className="flex h-[80vh] max-h-[660px] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Import & Export Converters
            </h2>
            <p className="text-[11px] text-zinc-500">
              Hoppscotch JSON (`v1`–`v17`), Postman `v2.1`, cURL, AI Markdown Specs, and YAML folders.
            </p>
          </div>
          <button
            type="button"
            onClick={closeImportExportModal}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-zinc-800/80 px-3">
          <button
            type="button"
            onClick={() => {
              setMode("import");
              setStatusMessage(null);
            }}
            className={`relative flex h-9 items-center gap-1.5 px-3 text-xs font-medium ${
              mode === "import" ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <ArrowDownToLine className="h-3.5 w-3.5 text-indigo-400" />
            <span>Import</span>
            {mode === "import" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode("export");
              setStatusMessage(null);
            }}
            className={`relative flex h-9 items-center gap-1.5 px-3 text-xs font-medium ${
              mode === "export" ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <ArrowUpFromLine className="h-3.5 w-3.5 text-emerald-400" />
            <span>Export</span>
            {mode === "export" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>
        </div>

        {mode === "import" ? (
          <div className="flex flex-1 min-h-0 flex-col p-4 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "hoppscotch", label: "Hoppscotch JSON" },
                    { id: "postman", label: "Postman v2.1" },
                    { id: "environment", label: "Environment JSON" },
                    { id: "curl", label: "cURL Command" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setImportKind(item.id)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      importKind === item.id
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {importKind !== "curl" && (
                <button
                  type="button"
                  onClick={() => void chooseJsonFile()}
                  className="flex items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  <FileJson className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Choose .json File...</span>
                </button>
              )}
            </div>

            {selectedFilePath && importKind !== "curl" && (
              <div className="truncate font-mono text-[11px] text-zinc-400">
                Selected: {selectedFilePath}
              </div>
            )}

            {importKind !== "curl" && importKind !== "environment" && (
              <div className="space-y-2 rounded-md border border-zinc-800/80 bg-zinc-900/35 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-zinc-400">Import destination:</span>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setTargetChoice("local")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        targetChoice === "local"
                          ? "bg-indigo-600/25 text-indigo-200 ring-1 ring-indigo-500/50"
                          : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                      }`}
                    >
                      {activeWorkspacePath ? "New Local Collection" : "Local Collection"}
                    </button>

                    {activeWorkspacePath && (
                      <button
                        type="button"
                        onClick={() => setTargetChoice("current")}
                        className={`max-w-52 truncate rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                          targetChoice === "current"
                            ? "bg-indigo-600/25 text-indigo-200 ring-1 ring-indigo-500/50"
                            : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                        }`}
                        title={workspaceSnapshot?.collection.name ?? activeWorkspacePath}
                      >
                        Current ({workspaceSnapshot?.collection.name ?? "Workspace"})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (customFolderPath) {
                          setTargetChoice("custom");
                        } else {
                          void chooseCustomDestinationFolder();
                        }
                      }}
                      className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        targetChoice === "custom"
                          ? "bg-indigo-600/25 text-indigo-200 ring-1 ring-indigo-500/50"
                          : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                      }`}
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>Custom Folder...</span>
                    </button>
                  </div>
                </div>

                {targetChoice === "custom" && (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="truncate font-mono text-[11px] text-zinc-300">
                      {customFolderPath ?? "Folder will be prompted on import"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void chooseCustomDestinationFolder()}
                      className="shrink-0 rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      Browse...
                    </button>
                  </div>
                )}

                {(targetChoice === "current" || targetChoice === "custom") && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <label className="text-xs text-zinc-400 shrink-0">
                      Target subfolder (optional):
                    </label>
                    <input
                      type="text"
                      placeholder="Leave blank for workspace root / auto-folder"
                      value={targetSubfolder}
                      onChange={(e) => setTargetSubfolder(e.target.value)}
                      className="h-7 flex-1 rounded border border-zinc-800 bg-zinc-900/70 px-2 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            <textarea
              spellCheck={false}
              value={rawInput}
              onChange={(e) => {
                const next = e.target.value;
                setRawInput(next);
                if (importKind !== "curl") {
                  const detected = detectJsonImportKind(next);
                  if (detected) {
                    setImportKind(detected);
                  }
                }
              }}
              placeholder={
                importKind === "curl"
                  ? "curl -X POST 'https://api.example.com/v1/items' -H 'Authorization: Bearer ...'"
                  : importKind === "environment"
                    ? "Paste Postman (*.postman_environment.json) or Hoppscotch environment JSON here, or click 'Choose .json File...' above"
                    : "Paste Hoppscotch or Postman JSON here, or click 'Choose .json File...' above"
              }
              className="flex-1 min-h-0 w-full resize-none rounded-md border border-zinc-800 bg-zinc-900/50 p-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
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

            <div className="flex items-center justify-between border-t border-zinc-800 pt-3">
              <span className="text-[11px] text-zinc-500">
                {importKind === "curl"
                  ? "Tip: You can also paste cURL directly into the main URL bar."
                  : importKind === "environment"
                    ? "Imports Postman or Hoppscotch environments and routes secret values to gitignored .env.*.local."
                    : targetChoice === "local"
                      ? "Creates a local collection (including collection variables) and populates the sidebar without opening tabs."
                      : "Saves clean .yaml folders, requests, and collection variables without opening tabs."}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runImport()}
                className="h-8 rounded bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {busy ? "Importing..." : "Import Now"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 flex-col p-4 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setExportKind("md-request")}
                  className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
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
                  onClick={() => setExportKind("md-collection")}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    exportKind === "md-collection"
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                  }`}
                >
                  AI Markdown (All)
                </button>

                <button
                  type="button"
                  onClick={() => setExportKind("curl")}
                  className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                    exportKind === "curl"
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                  }`}
                >
                  <Terminal className="h-3 w-3 text-emerald-400" />
                  <span>cURL</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExportKind("hoppscotch-json")}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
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
                className="flex items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <FolderOutput className="h-3.5 w-3.5 text-amber-400" />
                <span>Export YAML Folder...</span>
              </button>
            </div>

            <textarea
              readOnly
              value={exportPreviewText}
              className="flex-1 min-h-0 w-full resize-none rounded-md border border-zinc-800 bg-zinc-900/50 p-3 font-mono text-xs text-zinc-200 focus:outline-none"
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
                  className="h-8 rounded border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-200 hover:bg-zinc-800"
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
        )}
      </div>
    </div>
  );
}
