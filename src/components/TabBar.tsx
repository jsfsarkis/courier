import { useEffect, useState } from "react";
import {
  ArrowDownUp,
  Columns2,
  Globe,
  KeyRound,
  Moon,
  PanelLeft,
  Plus,
  Rows2,
  Search,
  Sun,
  X,
} from "lucide-react";
import { isTabDirty } from "../lib/inheritance";
import { getMethodTextColor } from "../lib/methodColors";
import { isApplePlatform, isMacOverlayWindow } from "../lib/platform";
import { useAppStore } from "../store/useAppStore";
import { GitSyncPopover } from "./GitSyncPopover";

export function TabBar() {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const theme = useAppStore((s) => s.theme);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const splitDirection = useAppStore((s) => s.splitDirection);
  const selectTab = useAppStore((s) => s.selectTab);
  const newTab = useAppStore((s) => s.newTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs);
  const closeAllTabs = useAppStore((s) => s.closeAllTabs);
  const renameTab = useAppStore((s) => s.renameTab);
  const selectEnvironmentAction = useAppStore((s) => s.selectEnvironmentAction);
  const openEnvModal = useAppStore((s) => s.openEnvModal);
  const openImportExportModal = useAppStore((s) => s.openImportExportModal);
  const openCommandPalette = useAppStore((s) => s.openCommandPalette);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleSplitDirection = useAppStore((s) => s.toggleSplitDirection);

  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const dismiss = () => setContextMenu(null);
    window.addEventListener("click", dismiss);
    return () => window.removeEventListener("click", dismiss);
  }, [contextMenu]);

  const isTeamWorkspace = Boolean(activeWorkspacePath);
  const resolvedVarCount = Object.keys(environmentBundle.resolved_variables).length;
  const isMac = isApplePlatform();
  const macOverlay = isMacOverlayWindow();

  const startRename = (tabId: string, currentName: string) => {
    setEditingTabId(tabId);
    setDraftName(currentName);
  };

  const commitRename = (tabId: string) => {
    void renameTab(tabId, draftName);
    setEditingTabId(null);
  };

  return (
    <div
      data-tauri-drag-region
      className={`flex h-10 shrink-0 items-center border-b border-zinc-800/90 bg-surface-chrome pr-2 gap-1 ${
        macOverlay && !sidebarOpen ? "pl-[78px]" : "pl-1.5"
      }`}
    >
      <button
        type="button"
        onClick={toggleSidebar}
        title="Toggle Sidebar (Cmd/Ctrl+B)"
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100 ${
          sidebarOpen ? "bg-zinc-900 text-zinc-200" : ""
        }`}
      >
        <PanelLeft className="h-3.5 w-3.5" />
      </button>

      <div className="h-4 w-px bg-zinc-800/80 mx-0.5 shrink-0" />

      <div
        data-tauri-drag-region
        className="flex flex-1 items-center overflow-x-auto no-scrollbar gap-1"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isEditing = editingTabId === tab.id;
          const dirty = isTabDirty(tab, isTeamWorkspace);
          const tooltipPath = tab.relPath ? ` (${tab.relPath})` : "";

          return (
            <div
              key={tab.id}
              onClick={() => selectTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ tabId: tab.id, x: e.clientX, y: e.clientY });
              }}
              onDoubleClick={() => startRename(tab.id, tab.spec.name)}
              className={`group relative flex h-7 max-w-52 min-w-28 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors ${
                isActive
                  ? "bg-surface-panel text-zinc-100 ring-1 ring-zinc-700/80 shadow-2xs"
                  : "text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200"
              }`}
            >
              <span
                className={`font-mono text-[10px] font-semibold tracking-tight shrink-0 ${getMethodTextColor(
                  tab.spec.method,
                )}`}
              >
                {tab.spec.method}
              </span>

              {isEditing ? (
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={() => commitRename(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      commitRename(tab.id);
                    } else if (e.key === "Escape") {
                      setEditingTabId(null);
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full bg-zinc-950 px-1 py-0.5 text-xs text-zinc-100 rounded ring-1 ring-indigo-500 focus:outline-none"
                />
              ) : (
                <span
                  className="truncate flex-1"
                  title={`${tab.spec.name}${tooltipPath}${
                    dirty ? " — Unsaved draft (Cmd/Ctrl+S to save)" : ""
                  }`}
                >
                  {tab.spec.name || "Untitled Request"}
                </span>
              )}

              {dirty && (
                <span
                  title="Unsaved local draft — git status remains clean until Cmd/Ctrl+S"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                />
              )}

              <button
                type="button"
                title="Close Tab (Cmd/Ctrl+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className={`rounded p-0.5 text-zinc-500 transition-opacity hover:bg-zinc-800 hover:text-zinc-200 ${
                  isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                }`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => newTab()}
          title="New Request Tab (Cmd/Ctrl+T)"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {tabs.length > 2 && (
        <button
          type="button"
          onClick={closeAllTabs}
          title={`Close all ${tabs.length} open tabs`}
          className="flex h-7 shrink-0 items-center gap-1 rounded border border-zinc-800 bg-zinc-900/70 px-2 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X className="h-3 w-3" />
          <span>Close All ({tabs.length})</span>
        </button>
      )}

      {/* Right-hand Toolbar: Command Palette, Git Sync, Environments, Import/Export, Theme, Layout */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={openCommandPalette}
          title="Command Palette (Cmd/Ctrl+K)"
          className="flex h-7 items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/80 px-2 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <Search className="h-3 w-3" />
          <kbd className="font-mono text-[10px]">{isMac ? "⌘K" : "Ctrl+K"}</kbd>
        </button>

        <GitSyncPopover />

        <div className="flex h-7 items-center rounded border border-zinc-800 bg-zinc-900/80 px-2 gap-1.5">
          <Globe
            className={`h-3 w-3 shrink-0 ${
              environmentBundle.active_environment ? "text-emerald-400" : "text-zinc-500"
            }`}
          />
          <select
            aria-label="Active Environment"
            value={environmentBundle.active_environment ?? ""}
            onChange={(e) =>
              void selectEnvironmentAction(e.target.value ? e.target.value : null)
            }
            className="h-6 max-w-32 cursor-pointer bg-transparent text-xs text-zinc-200 focus:outline-none"
          >
            <option value="" className="bg-zinc-900 text-zinc-400">
              No Env
            </option>
            {environmentBundle.environments.map((env) => (
              <option key={env.name} value={env.name} className="bg-zinc-900 text-zinc-100">
                {env.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => openEnvModal("environments")}
          title="Manage Environments & .env Secrets (Cmd/Ctrl+Shift+E)"
          className="flex h-7 items-center gap-1 rounded border border-zinc-800 bg-zinc-900/80 px-2 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <KeyRound className="h-3 w-3 text-emerald-400" />
          {resolvedVarCount > 0 && (
            <span className="font-mono text-[10px] text-zinc-400">{resolvedVarCount}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => openImportExportModal("import")}
          title="Import / Export (Hoppscotch, Postman, cURL, AI Markdown)"
          className="flex h-7 w-7 items-center justify-center rounded border border-zinc-800 bg-zinc-900/80 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <ArrowDownUp className="h-3.5 w-3.5 text-indigo-400" />
        </button>
      </div>

      <div className="h-4 w-px bg-zinc-800/80 mx-0.5 shrink-0" />

      <button
        type="button"
        onClick={() => void toggleTheme()}
        title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
      >
        {theme === "dark" ? (
          <Sun className="h-3.5 w-3.5" />
        ) : (
          <Moon className="h-3.5 w-3.5" />
        )}
      </button>

      <button
        type="button"
        onClick={toggleSplitDirection}
        title={
          splitDirection === "horizontal"
            ? "Switch to Stacked Request/Response Layout"
            : "Switch to Side-by-Side Request/Response Layout"
        }
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100"
      >
        {splitDirection === "horizontal" ? (
          <Rows2 className="h-3.5 w-3.5" />
        ) : (
          <Columns2 className="h-3.5 w-3.5" />
        )}
      </button>

      {contextMenu && (
        <div
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 rounded-md border border-zinc-800 bg-zinc-900 p-1 shadow-xl text-xs"
        >
          <button
            type="button"
            onClick={() => {
              closeTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
          >
            <span>Close Tab</span>
          </button>
          {tabs.length > 1 && (
            <button
              type="button"
              onClick={() => {
                closeOtherTabs(contextMenu.tabId);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
            >
              <span>Close Other Tabs</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              closeAllTabs();
              setContextMenu(null);
            }}
            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-rose-300 hover:bg-zinc-800"
          >
            <span>Close All Tabs</span>
          </button>
        </div>
      )}
    </div>
  );
}
