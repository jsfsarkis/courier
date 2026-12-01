import { useEffect, useMemo, useState } from "react";
import { Command, CornerDownLeft, Search } from "lucide-react";
import { filterPaletteItems, type PaletteActionItem } from "../lib/commandPalette";
import { toCurlCommand } from "../lib/converters/curl";
import { requestToMarkdownSpec } from "../lib/converters/markdownSpec";
import {
  parentFolderFromRelPath,
  resolveInheritedContext,
} from "../lib/inheritance";
import { getMethodBadgeClasses } from "../lib/methodColors";
import { useAppStore } from "../store/useAppStore";

export function CommandPalette() {
  const closeCommandPalette = useAppStore((s) => s.closeCommandPalette);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const recentWorkspaces = useAppStore((s) => s.recentWorkspaces);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const theme = useAppStore((s) => s.theme);
  const splitDirection = useAppStore((s) => s.splitDirection);

  const selectTab = useAppStore((s) => s.selectTab);
  const newTab = useAppStore((s) => s.newTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs);
  const closeAllTabs = useAppStore((s) => s.closeAllTabs);
  const openWorkspaceRequest = useAppStore((s) => s.openWorkspaceRequest);
  const sendActiveRequest = useAppStore((s) => s.sendActiveRequest);
  const saveActiveTab = useAppStore((s) => s.saveActiveTab);
  const revertActiveTab = useAppStore((s) => s.revertActiveTab);
  const switchWorkspace = useAppStore((s) => s.switchWorkspace);
  const openTeamFolderDialog = useAppStore((s) => s.openTeamFolderDialog);
  const selectEnvironmentAction = useAppStore((s) => s.selectEnvironmentAction);
  const openEnvModal = useAppStore((s) => s.openEnvModal);
  const openImportModal = useAppStore((s) => s.openImportModal);
  const openExportModal = useAppStore((s) => s.openExportModal);
  const pullGitAction = useAppStore((s) => s.pullGitAction);
  const setGitPopoverOpen = useAppStore((s) => s.setGitPopoverOpen);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleSplitDirection = useAppStore((s) => s.toggleSplitDirection);

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const isMac =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const modLabel = isMac ? "⌘" : "Ctrl+";

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  const allItems = useMemo<PaletteActionItem[]>(() => {
    const list: PaletteActionItem[] = [];

    // 1. Workspace YAML Endpoints
    for (const req of workspaceSnapshot?.requests ?? []) {
      list.push({
        id: `ws-req:${req.rel_path}`,
        category: "Endpoint",
        label: req.spec.name,
        subtitle: req.rel_path,
        methodBadge: req.spec.method,
        keywords: req.spec.url,
        run: () => openWorkspaceRequest(req.rel_path),
      });
    }

    // 2. Open Scratchpad / Ad-hoc Tabs
    for (const tab of tabs) {
      if (tab.relPath) continue;
      list.push({
        id: `tab:${tab.id}`,
        category: "Tab",
        label: tab.spec.name || "Untitled Request",
        subtitle: tab.spec.url || "Open tab",
        methodBadge: tab.spec.method,
        run: () => selectTab(tab.id),
      });
    }

    // 3. Core Request Actions
    list.push(
      {
        id: "act:send",
        category: "Request",
        label: "Send Active Request",
        shortcut: `${modLabel}Enter`,
        keywords: "execute http fire",
        run: () => sendActiveRequest(),
      },
      {
        id: "act:new-tab",
        category: "Request",
        label: "New Request Tab",
        shortcut: `${modLabel}T`,
        run: () => newTab(),
      },
      {
        id: "act:close-tab",
        category: "Request",
        label: "Close Active Tab",
        shortcut: `${modLabel}W`,
        run: () => closeTab(activeTabId),
      },
    );

    if (tabs.length > 1) {
      list.push(
        {
          id: "act:close-others",
          category: "Request",
          label: "Close Other Tabs",
          keywords: "clear tabs",
          run: () => closeOtherTabs(activeTabId),
        },
        {
          id: "act:close-all",
          category: "Request",
          label: `Close All Tabs (${tabs.length})`,
          keywords: "clear reset tabs",
          run: () => closeAllTabs(),
        },
      );
    }

    if (activeWorkspacePath) {
      list.push(
        {
          id: "act:save-yaml",
          category: "Request",
          label: "Save Request Draft to YAML",
          shortcut: `${modLabel}S`,
          run: () => saveActiveTab(),
        },
        {
          id: "act:revert-yaml",
          category: "Request",
          label: "Revert Request Draft to Saved YAML",
          run: () => revertActiveTab(),
        },
      );
    }

    // 4. Environments & .env Secrets
    list.push(
      {
        id: "env:manage",
        category: "Environment",
        label: "Manage Environments & Local .env Secrets",
        shortcut: `${modLabel}⇧E`,
        keywords: "variables dotenv tokens",
        run: () => openEnvModal("environments"),
      },
      {
        id: "env:secrets",
        category: "Environment",
        label: "Edit Gitignored .env.local Secrets",
        keywords: "password token api key",
        run: () => openEnvModal("secrets"),
      },
      {
        id: "env:none",
        category: "Environment",
        label: "Switch Environment: No Environment",
        run: () => selectEnvironmentAction(null),
      },
    );

    for (const env of environmentBundle.environments) {
      list.push({
        id: `env:set:${env.name}`,
        category: "Environment",
        label: `Switch Environment: ${env.name}`,
        subtitle:
          environmentBundle.active_environment === env.name ? "Active" : undefined,
        run: () => selectEnvironmentAction(env.name),
      });
    }

    // 5. Workspaces
    list.push(
      {
        id: "ws:open-folder",
        category: "Workspace",
        label: "Open or Create YAML Team Folder...",
        keywords: "directory collection",
        run: () => openTeamFolderDialog(),
      },
      {
        id: "ws:scratchpad",
        category: "Workspace",
        label: "Switch to Scratchpad (Local)",
        run: () => switchWorkspace(null),
      },
    );

    for (const ws of recentWorkspaces) {
      list.push({
        id: `ws:recent:${ws.path}`,
        category: "Workspace",
        label: `Switch Workspace: ${ws.name}`,
        subtitle: ws.is_local_collection ? "Local Collection" : ws.path,
        run: () => switchWorkspace(ws.path),
      });
    }

    // 6. Converters & AI Specs
    list.push(
      {
        id: "conv:import",
        category: "Converter",
        label: "Import Hoppscotch / Postman / Environment / cURL...",
        keywords: "json migrate",
        run: () => openImportModal(),
      },
      {
        id: "conv:export-req",
        category: "Converter",
        label: "Export Active Request (AI Markdown / cURL)...",
        run: () => openExportModal("md-request"),
      },
      {
        id: "conv:export",
        category: "Converter",
        label: "Export Collection (AI Markdown / Hoppscotch / YAML)...",
        run: () => openExportModal("md-collection"),
      },
      {
        id: "conv:copy-md",
        category: "Converter",
        label: "Copy Active Request as AI Markdown Spec",
        keywords: "prompt pr documentation",
        run: async () => {
          const ctx = activeWorkspacePath
            ? resolveInheritedContext(
                workspaceSnapshot,
                parentFolderFromRelPath(activeTab.relPath),
                activeTab.spec.headers,
              )
            : null;
          await navigator.clipboard.writeText(
            requestToMarkdownSpec(activeTab.spec, ctx),
          );
        },
      },
      {
        id: "conv:copy-curl",
        category: "Converter",
        label: "Copy Active Request as cURL",
        run: async () => {
          await navigator.clipboard.writeText(
            toCurlCommand(activeTab.spec, environmentBundle.resolved_variables),
          );
        },
      },
    );

    // 7. Scoped Git Actions
    if (activeWorkspacePath) {
      list.push(
        {
          id: "git:pull",
          category: "Git",
          label: "Git Pull (--rebase --autostash)",
          keywords: "sync fetch",
          run: () => pullGitAction(),
        },
        {
          id: "git:panel",
          category: "Git",
          label: "Open Git Commit & Push Panel",
          keywords: "status branch push",
          run: () => setGitPopoverOpen(true),
        },
      );
    }

    // 8. Theme & View Polish
    list.push(
      {
        id: "view:theme",
        category: "View",
        label: `Switch to ${theme === "dark" ? "Light" : "Dark"} Theme`,
        keywords: "appearance mode dark light",
        run: () => toggleTheme(),
      },
      {
        id: "view:sidebar",
        category: "View",
        label: "Toggle Sidebar",
        shortcut: `${modLabel}B`,
        run: () => toggleSidebar(),
      },
      {
        id: "view:split",
        category: "View",
        label: `Switch to ${
          splitDirection === "horizontal" ? "Stacked" : "Side-by-Side"
        } Split Layout`,
        run: () => toggleSplitDirection(),
      },
    );

    return list;
  }, [
    workspaceSnapshot,
    tabs,
    modLabel,
    activeTabId,
    activeWorkspacePath,
    environmentBundle,
    recentWorkspaces,
    theme,
    splitDirection,
    activeTab,
    openWorkspaceRequest,
    selectTab,
    sendActiveRequest,
    newTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    saveActiveTab,
    revertActiveTab,
    openEnvModal,
    selectEnvironmentAction,
    openTeamFolderDialog,
    switchWorkspace,
    openImportModal,
    openExportModal,
    pullGitAction,
    setGitPopoverOpen,
    toggleTheme,
    toggleSidebar,
    toggleSplitDirection,
  ]);

  const filtered = useMemo(
    () => filterPaletteItems(allItems, query),
    [allItems, query],
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const executeItem = (item: PaletteActionItem | undefined) => {
    if (!item) return;
    closeCommandPalette();
    void item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[13vh] px-4"
      onClick={closeCommandPalette}
    >
      <div
        className="flex max-h-[66vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-zinc-800 px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-indigo-400" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                closeCommandPalette();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  filtered.length === 0 ? 0 : (prev + 1) % filtered.length,
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  filtered.length === 0
                    ? 0
                    : (prev - 1 + filtered.length) % filtered.length,
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeItem(filtered[selectedIndex]);
              }
            }}
            placeholder="Jump to endpoint, environment, workspace, converter, or Git action..."
            className="h-6 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            Esc
          </kbd>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              No matching commands or endpoints.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                    active ? "bg-zinc-800/90 text-zinc-100" : "text-zinc-300 hover:bg-zinc-900"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-18 shrink-0 rounded bg-zinc-900 px-1.5 py-0.5 text-center text-[10px] font-medium text-zinc-400 ring-1 ring-zinc-800">
                      {item.category}
                    </span>

                    {item.methodBadge && (
                      <span
                        className={`rounded border px-1.5 py-0.2 font-mono text-[9px] font-semibold shrink-0 ${getMethodBadgeClasses(
                          item.methodBadge,
                        )}`}
                      >
                        {item.methodBadge}
                      </span>
                    )}

                    <span className="truncate font-medium">{item.label}</span>

                    {item.subtitle && (
                      <span className="truncate font-mono text-[10px] text-zinc-500">
                        {item.subtitle}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.shortcut && (
                      <kbd className="rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                        {item.shortcut}
                      </kbd>
                    )}
                    {active && <CornerDownLeft className="h-3 w-3 text-zinc-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800/80 bg-zinc-900/30 px-3 py-1.5 text-[10px] text-zinc-500">
          <span className="flex items-center gap-1">
            <Command className="h-3 w-3" />
            <span>Courier Command Palette</span>
          </span>
          <span>↑↓ to navigate · Enter to run</span>
        </div>
      </div>
    </div>
  );
}
