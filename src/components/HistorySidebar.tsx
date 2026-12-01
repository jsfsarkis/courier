import { useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { isTabDirty, parentFolderFromRelPath } from "../lib/inheritance";
import { getMethodBadgeClasses, getMethodTextColor } from "../lib/methodColors";
import { isMacOverlayWindow } from "../lib/platform";
import { useAppStore } from "../store/useAppStore";
import type { CollectionMeta, FolderEntry, RequestEntry } from "../types";
import { CollectionSettingsModal } from "./CollectionSettingsModal";

function formatShortTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function statusColor(status: number): string {
  if (status >= 200 && status < 300) return "text-emerald-400";
  if (status >= 300 && status < 400) return "text-sky-400";
  if (status >= 400 && status < 500) return "text-amber-400";
  return "text-rose-400";
}

interface TreeNode {
  folder: FolderEntry;
  subfolders: TreeNode[];
  requests: RequestEntry[];
}

function buildTree(
  folders: FolderEntry[],
  requests: RequestEntry[],
): { rootFolders: TreeNode[]; rootRequests: RequestEntry[] } {
  const nodeMap = new Map<string, TreeNode>();
  for (const f of folders) {
    nodeMap.set(f.rel_path, { folder: f, subfolders: [], requests: [] });
  }

  const rootFolders: TreeNode[] = [];
  for (const f of folders) {
    const node = nodeMap.get(f.rel_path)!;
    const parentPath = parentFolderFromRelPath(f.rel_path);
    const parentNode = parentPath ? nodeMap.get(parentPath) : undefined;
    if (parentNode) {
      parentNode.subfolders.push(node);
    } else {
      rootFolders.push(node);
    }
  }

  const rootRequests: RequestEntry[] = [];
  for (const r of requests) {
    const parentPath = parentFolderFromRelPath(r.rel_path);
    const parentNode = parentPath ? nodeMap.get(parentPath) : undefined;
    if (parentNode) {
      parentNode.requests.push(r);
    } else {
      rootRequests.push(r);
    }
  }

  return { rootFolders, rootRequests };
}

type InlinePromptState =
  | { kind: "new-collection" }
  | { kind: "new-request"; parentFolder: string }
  | { kind: "new-folder"; parentFolder: string }
  | { kind: "rename-folder"; relPath: string }
  | { kind: "rename-request"; relPath: string }
  | null;

type ModalTarget =
  | { kind: "collection"; meta: CollectionMeta }
  | { kind: "folder"; relPath: string; meta: CollectionMeta }
  | null;

interface HistorySidebarProps {
  width?: number;
}

export function HistorySidebar({ width = 256 }: HistorySidebarProps) {
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const recentWorkspaces = useAppStore((s) => s.recentWorkspaces);
  const sidebarTab = useAppStore((s) => s.sidebarTab);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const history = useAppStore((s) => s.history);

  const switchWorkspace = useAppStore((s) => s.switchWorkspace);
  const removeWorkspaceAction = useAppStore((s) => s.removeWorkspaceAction);
  const createLocalCollectionAction = useAppStore((s) => s.createLocalCollectionAction);
  const openTeamFolderDialog = useAppStore((s) => s.openTeamFolderDialog);
  const openImportModal = useAppStore((s) => s.openImportModal);
  const openExportModal = useAppStore((s) => s.openExportModal);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const openWorkspaceRequest = useAppStore((s) => s.openWorkspaceRequest);
  const createFolderAction = useAppStore((s) => s.createFolderAction);
  const renameFolderAction = useAppStore((s) => s.renameFolderAction);
  const deleteFolderAction = useAppStore((s) => s.deleteFolderAction);
  const createRequestAction = useAppStore((s) => s.createRequestAction);
  const renameRequestAction = useAppStore((s) => s.renameRequestAction);
  const deleteRequestAction = useAppStore((s) => s.deleteRequestAction);
  const saveCollectionMetaAction = useAppStore((s) => s.saveCollectionMetaAction);
  const saveFolderMetaAction = useAppStore((s) => s.saveFolderMetaAction);
  const openHistoryEntry = useAppStore((s) => s.openHistoryEntry);
  const removeHistoryItem = useAppStore((s) => s.removeHistoryItem);
  const clearAllHistory = useAppStore((s) => s.clearAllHistory);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [inlinePrompt, setInlinePrompt] = useState<InlinePromptState>(null);
  const [inlineText, setInlineText] = useState("");
  const [modalTarget, setModalTarget] = useState<ModalTarget>(null);

  const isTeamWorkspace = Boolean(activeWorkspacePath && workspaceSnapshot);
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const localCollections = useMemo(
    () => recentWorkspaces.filter((w) => w.is_local_collection),
    [recentWorkspaces],
  );
  const teamFolders = useMemo(
    () => recentWorkspaces.filter((w) => !w.is_local_collection),
    [recentWorkspaces],
  );

  const dirtyRelPaths = useMemo(() => {
    const set = new Set<string>();
    if (isTeamWorkspace) {
      for (const t of tabs) {
        if (t.relPath && isTabDirty(t, true)) {
          set.add(t.relPath);
        }
      }
    }
    return set;
  }, [tabs, isTeamWorkspace]);

  const filteredTree = useMemo(() => {
    if (!workspaceSnapshot) {
      return { rootFolders: [], rootRequests: [] };
    }
    const q = query.trim().toLowerCase();
    if (!q) {
      return buildTree(workspaceSnapshot.folders, workspaceSnapshot.requests);
    }

    const matchingRequests = workspaceSnapshot.requests.filter(
      (r) =>
        r.spec.name.toLowerCase().includes(q) ||
        r.spec.url.toLowerCase().includes(q) ||
        r.spec.method.toLowerCase().includes(q) ||
        r.rel_path.toLowerCase().includes(q),
    );
    const neededFolders = new Set<string>();
    for (const r of matchingRequests) {
      let parent = parentFolderFromRelPath(r.rel_path);
      while (parent) {
        neededFolders.add(parent);
        parent = parentFolderFromRelPath(parent);
      }
    }
    for (const f of workspaceSnapshot.folders) {
      if (f.meta.name.toLowerCase().includes(q)) {
        neededFolders.add(f.rel_path);
      }
    }
    const matchingFolders = workspaceSnapshot.folders.filter((f) =>
      neededFolders.has(f.rel_path),
    );
    return buildTree(matchingFolders, matchingRequests);
  }, [workspaceSnapshot, query]);

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.request.url.toLowerCase().includes(q) ||
        item.request.name.toLowerCase().includes(q) ||
        item.request.method.toLowerCase().includes(q) ||
        String(item.response.status).includes(q),
    );
  }, [history, query]);

  const submitInlinePrompt = async () => {
    const prompt = inlinePrompt;
    const text = inlineText.trim();
    setInlinePrompt(null);
    setInlineText("");
    if (!prompt || !text) {
      return;
    }

    if (prompt.kind === "new-collection") {
      await createLocalCollectionAction(text);
    } else if (prompt.kind === "new-folder") {
      await createFolderAction(prompt.parentFolder, text);
    } else if (prompt.kind === "new-request") {
      await createRequestAction(prompt.parentFolder, text, "GET");
    } else if (prompt.kind === "rename-folder") {
      await renameFolderAction(prompt.relPath, text);
    } else if (prompt.kind === "rename-request") {
      await renameRequestAction(prompt.relPath, text);
    }
  };

  const renderRequestRow = (req: RequestEntry, depth: number) => {
    const isSelected = activeTab?.relPath === req.rel_path;
    const isDirty = dirtyRelPaths.has(req.rel_path);
    const isRenaming =
      inlinePrompt?.kind === "rename-request" && inlinePrompt.relPath === req.rel_path;

    return (
      <div
        key={req.rel_path}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        onClick={() => openWorkspaceRequest(req.rel_path)}
        className={`group flex h-7 cursor-pointer items-center gap-1.5 rounded pr-1.5 text-xs transition-colors ${
          isSelected
            ? "bg-zinc-800/90 text-zinc-100"
            : "text-zinc-300 hover:bg-zinc-900/80"
        }`}
      >
        <span
          className={`w-9 shrink-0 font-mono text-[10px] font-semibold ${getMethodTextColor(
            req.spec.method,
          )}`}
        >
          {req.spec.method}
        </span>

        {isRenaming ? (
          <input
            autoFocus
            value={inlineText}
            onChange={(e) => setInlineText(e.target.value)}
            onBlur={() => void submitInlinePrompt()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submitInlinePrompt();
              if (e.key === "Escape") setInlinePrompt(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="h-5 flex-1 rounded bg-zinc-950 px-1.5 text-xs text-zinc-100 ring-1 ring-indigo-500 focus:outline-none"
          />
        ) : (
          <span className="truncate flex-1" title={req.rel_path}>
            {req.spec.name}
          </span>
        )}

        {isDirty && (
          <span
            title="Unsaved local draft"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400 group-hover:hidden"
          />
        )}

        {!isRenaming && (
          <div className="hidden items-center gap-0.5 group-hover:flex">
            <button
              type="button"
              title="Rename Request"
              onClick={(e) => {
                e.stopPropagation();
                setInlinePrompt({ kind: "rename-request", relPath: req.rel_path });
                setInlineText(req.spec.name);
              }}
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Delete Request"
              onClick={(e) => {
                e.stopPropagation();
                void deleteRequestAction(req.rel_path);
              }}
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderFolderNode = (node: TreeNode, depth: number) => {
    const relPath = node.folder.rel_path;
    const collapsed = Boolean(collapsedFolders[relPath]) && !query.trim();
    const isRenaming =
      inlinePrompt?.kind === "rename-folder" && inlinePrompt.relPath === relPath;
    const showNewInside =
      (inlinePrompt?.kind === "new-request" || inlinePrompt?.kind === "new-folder") &&
      inlinePrompt.parentFolder === relPath;

    return (
      <div key={relPath} className="space-y-0.5">
        <div
          style={{ paddingLeft: `${6 + depth * 12}px` }}
          onClick={() =>
            setCollapsedFolders((prev) => ({ ...prev, [relPath]: !prev[relPath] }))
          }
          className="group flex h-7 cursor-pointer items-center gap-1 rounded pr-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900/80"
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          )}
          <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400/80" />

          {isRenaming ? (
            <input
              autoFocus
              value={inlineText}
              onChange={(e) => setInlineText(e.target.value)}
              onBlur={() => void submitInlinePrompt()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitInlinePrompt();
                if (e.key === "Escape") setInlinePrompt(null);
              }}
              onClick={(e) => e.stopPropagation()}
              className="h-5 flex-1 rounded bg-zinc-950 px-1.5 text-xs text-zinc-100 ring-1 ring-indigo-500 focus:outline-none"
            />
          ) : (
            <span className="truncate flex-1" title={relPath}>
              {node.folder.meta.name}
            </span>
          )}

          {!isRenaming && (
            <div className="hidden items-center gap-0.5 group-hover:flex">
              <button
                type="button"
                title="New Request in Folder"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsedFolders((p) => ({ ...p, [relPath]: false }));
                  setInlinePrompt({ kind: "new-request", parentFolder: relPath });
                  setInlineText("");
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <FilePlus2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="New Subfolder"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsedFolders((p) => ({ ...p, [relPath]: false }));
                  setInlinePrompt({ kind: "new-folder", parentFolder: relPath });
                  setInlineText("");
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <FolderPlus className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Folder Auth & Headers (_folder.yaml)"
                onClick={(e) => {
                  e.stopPropagation();
                  setModalTarget({
                    kind: "folder",
                    relPath,
                    meta: node.folder.meta,
                  });
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <Settings2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Rename Folder"
                onClick={(e) => {
                  e.stopPropagation();
                  setInlinePrompt({ kind: "rename-folder", relPath });
                  setInlineText(node.folder.meta.name);
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Delete Folder"
                onClick={(e) => {
                  e.stopPropagation();
                  void deleteFolderAction(relPath);
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {showNewInside && (
          <div style={{ paddingLeft: `${18 + depth * 12}px` }} className="pr-2 py-0.5">
            <input
              autoFocus
              placeholder={
                inlinePrompt.kind === "new-folder" ? "Folder name..." : "Request name..."
              }
              value={inlineText}
              onChange={(e) => setInlineText(e.target.value)}
              onBlur={() => void submitInlinePrompt()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitInlinePrompt();
                if (e.key === "Escape") setInlinePrompt(null);
              }}
              className="h-6 w-full rounded bg-zinc-900 px-2 text-xs text-zinc-100 ring-1 ring-indigo-500 focus:outline-none"
            />
          </div>
        )}

        {!collapsed && (
          <div className="space-y-0.5">
            {node.subfolders.map((sub) => renderFolderNode(sub, depth + 1))}
            {node.requests.map((req) => renderRequestRow(req, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const macOverlay = isMacOverlayWindow();

  const showFilterBar =
    (isTeamWorkspace && sidebarTab === "collection") || history.length > 0;

  return (
    <aside
      style={{ width: `${width}px` }}
      className="relative flex h-full shrink-0 flex-col bg-surface-chrome"
    >
      {/* Workspace Switcher Header — reserves left space on macOS overlay window for traffic lights */}
      <div
        data-tauri-drag-region
        className={`relative flex h-10 shrink-0 items-center justify-between border-b border-zinc-800/90 pr-2.5 gap-1 ${
          macOverlay ? "pl-[76px]" : "pl-2.5"
        }`}
      >
        <button
          type="button"
          onClick={() => setSwitcherOpen((v) => !v)}
          className="flex flex-1 min-w-0 items-center justify-between gap-1.5 rounded px-1.5 py-1 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isTeamWorkspace ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            ) : (
              <Layers className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            )}
            <span className="truncate">
              {isTeamWorkspace ? workspaceSnapshot!.collection.name : "Scratchpad"}
            </span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
        </button>

        {isTeamWorkspace && workspaceSnapshot && (
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              title="Export Collection (AI Spec, Hoppscotch JSON, YAML)"
              onClick={() => openExportModal("md-collection")}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
            >
              <ArrowUpFromLine className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Collection Auth & Headers (collection.yaml)"
              onClick={() =>
                setModalTarget({
                  kind: "collection",
                  meta: workspaceSnapshot.collection,
                })
              }
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {switcherOpen && (
          <div className="absolute left-2 right-2 top-9 z-40 mt-1 max-h-96 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-900 p-1 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                void switchWorkspace(null);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
            >
              <span className="flex items-center gap-2">
                <Layers className="h-3.5 w-3.5 text-indigo-400" />
                <span>Scratchpad</span>
              </span>
              {!isTeamWorkspace && <Check className="h-3.5 w-3.5 text-indigo-400" />}
            </button>

            {localCollections.length > 0 && (
              <>
                <div className="my-1 border-t border-zinc-800" />
                <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Local Collections
                </div>
                {localCollections.map((ws) => {
                  const current = ws.path === activeWorkspacePath;
                  return (
                    <div
                      key={ws.path}
                      onClick={() => {
                        setSwitcherOpen(false);
                        void switchWorkspace(ws.path);
                      }}
                      className="group flex w-full cursor-pointer items-center justify-between gap-1.5 rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{ws.name}</div>
                      </div>
                      {current && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400 group-hover:hidden" />
                      )}
                      <button
                        type="button"
                        title="Delete Local Collection"
                        onClick={(e) => {
                          e.stopPropagation();
                          void removeWorkspaceAction(ws.path);
                        }}
                        className="hidden rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-400 group-hover:block"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </>
            )}

            {teamFolders.length > 0 && (
              <>
                <div className="my-1 border-t border-zinc-800" />
                <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Team Folders
                </div>
                {teamFolders.map((ws) => {
                  const current = ws.path === activeWorkspacePath;
                  return (
                    <div
                      key={ws.path}
                      onClick={() => {
                        setSwitcherOpen(false);
                        void switchWorkspace(ws.path);
                      }}
                      className="group flex w-full cursor-pointer items-center justify-between gap-1.5 rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{ws.name}</div>
                        <div className="truncate font-mono text-[10px] text-zinc-500">
                          {ws.path}
                        </div>
                      </div>
                      {current && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400 group-hover:hidden" />
                      )}
                      <button
                        type="button"
                        title="Remove from Recent Folders"
                        onClick={(e) => {
                          e.stopPropagation();
                          void removeWorkspaceAction(ws.path);
                        }}
                        className="hidden rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-200 group-hover:block"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </>
            )}

            <div className="my-1 border-t border-zinc-800" />
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                setInlinePrompt({ kind: "new-collection" });
                setInlineText("");
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5 text-indigo-400" />
              <span>New Local Collection...</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                openImportModal();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <ArrowDownToLine className="h-3.5 w-3.5 text-indigo-400" />
              <span>Import Collection...</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                openExportModal("md-collection");
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <ArrowUpFromLine className="h-3.5 w-3.5 text-emerald-400" />
              <span>Export Collection...</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                void openTeamFolderDialog();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs font-medium text-indigo-300 hover:bg-zinc-800"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Open / Create Folder...</span>
            </button>
          </div>
        )}
      </div>

      {/* Mode Switcher (Collection Tree vs History) */}
      {isTeamWorkspace ? (
        <div className="grid grid-cols-2 border-b border-zinc-800/80 text-xs">
          <button
            type="button"
            onClick={() => setSidebarTab("collection")}
            className={`h-8 font-medium transition-colors ${
              sidebarTab === "collection"
                ? "border-b-2 border-indigo-500 text-zinc-100 bg-zinc-900/40"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            Collection ({workspaceSnapshot?.requests.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab("history")}
            className={`h-8 font-medium transition-colors ${
              sidebarTab === "history"
                ? "border-b-2 border-indigo-500 text-zinc-100 bg-zinc-900/40"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            History ({history.length})
          </button>
        </div>
      ) : (
        <div className="space-y-1.5 border-b border-zinc-800/70 p-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setInlinePrompt({ kind: "new-collection" });
                setInlineText("");
              }}
              className="flex h-7 items-center justify-center gap-1 rounded border border-zinc-800 bg-surface-panel px-2 text-xs font-medium text-zinc-200 transition-colors hover:border-indigo-500/50 hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span className="truncate">New Collection</span>
            </button>
            <button
              type="button"
              onClick={() => openImportModal()}
              className="flex h-7 items-center justify-center gap-1.5 rounded border border-zinc-800 bg-surface-panel px-2 text-xs font-medium text-zinc-300 transition-colors hover:border-indigo-500/50 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <ArrowDownToLine className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span className="truncate">Import</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => void openTeamFolderDialog()}
            className="flex h-7 w-full items-center justify-center gap-1.5 rounded border border-zinc-800/80 bg-zinc-900/50 px-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-200"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <span className="truncate">Open Git / YAML Folder...</span>
          </button>
        </div>
      )}

      {inlinePrompt?.kind === "new-collection" && (
        <div className="border-b border-zinc-800/70 bg-surface-panel/60 p-2 space-y-1">
          <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            New Local Collection
          </div>
          <input
            autoFocus
            placeholder="Collection name (e.g. Core API)..."
            value={inlineText}
            onChange={(e) => setInlineText(e.target.value)}
            onBlur={() => void submitInlinePrompt()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submitInlinePrompt();
              if (e.key === "Escape") setInlinePrompt(null);
            }}
            className="h-7 w-full rounded border border-indigo-500/80 bg-surface-canvas px-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
        </div>
      )}

      {/* Filter Bar — hidden when History is empty in Scratchpad */}
      {showFilterBar && (
        <div className="p-2 border-b border-zinc-800/70">
          <div className="flex items-center gap-1.5 rounded-md border border-zinc-800/90 bg-surface-panel/70 px-2">
            <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isTeamWorkspace && sidebarTab === "collection"
                  ? "Filter endpoints..."
                  : "Filter history..."
              }
              className="h-7 w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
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
      )}

      {/* Collection Tree View */}
      {isTeamWorkspace && sidebarTab === "collection" ? (
        <>
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-zinc-500">
            <span className="font-medium uppercase tracking-wider">Endpoints</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="New Root Request"
                onClick={() => {
                  setInlinePrompt({ kind: "new-request", parentFolder: "" });
                  setInlineText("");
                }}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              >
                <FilePlus2 className="h-3 w-3" />
                <span>Request</span>
              </button>
              <button
                type="button"
                title="New Root Folder"
                onClick={() => {
                  setInlinePrompt({ kind: "new-folder", parentFolder: "" });
                  setInlineText("");
                }}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              >
                <FolderPlus className="h-3 w-3" />
                <span>Folder</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-1.5 pb-3 space-y-0.5">
            {(inlinePrompt?.kind === "new-request" ||
              inlinePrompt?.kind === "new-folder") &&
              inlinePrompt.parentFolder === "" && (
                <div className="px-1.5 py-1">
                  <input
                    autoFocus
                    placeholder={
                      inlinePrompt.kind === "new-folder"
                        ? "Folder name..."
                        : "Request name..."
                    }
                    value={inlineText}
                    onChange={(e) => setInlineText(e.target.value)}
                    onBlur={() => void submitInlinePrompt()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submitInlinePrompt();
                      if (e.key === "Escape") setInlinePrompt(null);
                    }}
                    className="h-6 w-full rounded bg-zinc-900 px-2 text-xs text-zinc-100 ring-1 ring-indigo-500 focus:outline-none"
                  />
                </div>
              )}

            {filteredTree.rootFolders.length === 0 &&
            filteredTree.rootRequests.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-zinc-600">
                No `.yaml` requests yet. Click <strong>+ Request</strong> or{" "}
                <strong>+ Folder</strong> above.
              </div>
            ) : (
              <>
                {filteredTree.rootFolders.map((node) => renderFolderNode(node, 0))}
                {filteredTree.rootRequests.map((req) => renderRequestRow(req, 0))}
              </>
            )}
          </div>
        </>
      ) : (
        /* History View */
        <>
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
            {filteredHistory.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-zinc-600">
                {history.length === 0
                  ? "Sent requests appear here (up to 100 entries)."
                  : "No matching history entries."}
              </div>
            ) : (
              filteredHistory.map((entry) => (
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
        </>
      )}

      {modalTarget && (
        <CollectionSettingsModal
          title={
            modalTarget.kind === "collection"
              ? "Collection Settings"
              : "Folder Settings"
          }
          subtitle={
            modalTarget.kind === "collection"
              ? "collection.yaml"
              : `${modalTarget.relPath}/_folder.yaml`
          }
          initialMeta={modalTarget.meta}
          allowInheritAuth={modalTarget.kind === "folder"}
          onSave={async (meta) => {
            if (modalTarget.kind === "collection") {
              await saveCollectionMetaAction(meta);
            } else {
              await saveFolderMetaAction(modalTarget.relPath, meta);
            }
          }}
          onClose={() => setModalTarget(null)}
        />
      )}
    </aside>
  );
}
