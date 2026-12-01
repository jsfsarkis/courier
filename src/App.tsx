import { useEffect, useRef, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { EnvironmentModal } from "./components/EnvironmentModal";
import { ExportModal } from "./components/ExportModal";
import { HistorySidebar } from "./components/HistorySidebar";
import { ImportModal } from "./components/ImportModal";
import { RequestPane } from "./components/RequestPane";
import { ResponsePane } from "./components/ResponsePane";
import { TabBar } from "./components/TabBar";
import { onWorkspaceFilesChanged } from "./lib/ipc";
import { useAppStore } from "./store/useAppStore";

export function App() {
  const hydrate = useAppStore((s) => s.hydrate);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const splitDirection = useAppStore((s) => s.splitDirection);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const envModalOpen = useAppStore((s) => s.envModalOpen);
  const importModalOpen = useAppStore((s) => s.importModalOpen);
  const exportModalOpen = useAppStore((s) => s.exportModalOpen);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const toggleCommandPalette = useAppStore((s) => s.toggleCommandPalette);
  const openEnvModal = useAppStore((s) => s.openEnvModal);
  const sendActiveRequest = useAppStore((s) => s.sendActiveRequest);
  const saveActiveTab = useAppStore((s) => s.saveActiveTab);
  const reloadActiveWorkspace = useAppStore((s) => s.reloadActiveWorkspace);
  const newTab = useAppStore((s) => s.newTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);

  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const [splitPercent, setSplitPercent] = useState(52);
  const [sidebarWidth, setSidebarWidth] = useState(256);
  const [dragging, setDragging] = useState<"split" | "sidebar" | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Subscribe to debounced `notify` filesystem watcher events for external `.yaml` and `.env*` changes.
  useEffect(() => {
    let disposed = false;
    let unlistenFn: (() => void) | null = null;

    void onWorkspaceFilesChanged((changedRoot) => {
      if (!disposed && activeWorkspacePath && changedRoot === activeWorkspacePath) {
        void reloadActiveWorkspace();
      }
    }).then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlistenFn = unlisten;
      }
    });

    return () => {
      disposed = true;
      unlistenFn?.();
    };
  }, [activeWorkspacePath, reloadActiveWorkspace]);

  // Global cross-platform keyboard shortcuts (`Cmd` on macOS, `Ctrl` on Linux).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) {
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        void sendActiveRequest();
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === "k" && !e.shiftKey) {
        e.preventDefault();
        toggleCommandPalette();
      } else if (lower === "e" && e.shiftKey) {
        e.preventDefault();
        openEnvModal("environments");
      } else if (lower === "s" && !e.shiftKey) {
        e.preventDefault();
        void saveActiveTab();
      } else if (lower === "t" && !e.shiftKey) {
        e.preventDefault();
        newTab();
      } else if (lower === "w" && !e.shiftKey) {
        e.preventDefault();
        closeTab(activeTabId);
      } else if (lower === "l" && !e.shiftKey) {
        e.preventDefault();
        urlInputRef.current?.focus();
        urlInputRef.current?.select();
      } else if (lower === "b" && !e.shiftKey) {
        e.preventDefault();
        toggleSidebar();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTabId,
    closeTab,
    newTab,
    openEnvModal,
    saveActiveTab,
    sendActiveRequest,
    toggleCommandPalette,
    toggleSidebar,
  ]);

  useEffect(() => {
    if (!dragging) {
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      if (dragging === "sidebar") {
        setSidebarWidth(Math.min(420, Math.max(208, e.clientX)));
        return;
      }

      const el = splitContainerRef.current;
      if (!el) {
        return;
      }
      const rect = el.getBoundingClientRect();
      const raw =
        splitDirection === "horizontal"
          ? ((e.clientX - rect.left) / rect.width) * 100
          : ((e.clientY - rect.top) / rect.height) * 100;
      setSplitPercent(Math.min(78, Math.max(22, raw)));
    };

    const onPointerUp = () => setDragging(null);

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [dragging, splitDirection]);

  const isHorizontal = splitDirection === "horizontal";

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-surface-chrome text-zinc-100">
      {sidebarOpen && (
        <>
          <HistorySidebar width={sidebarWidth} />
          <div
            role="separator"
            aria-orientation="vertical"
            title="Drag to resize sidebar • Double-click to reset"
            onDoubleClick={() => setSidebarWidth(256)}
            onPointerDown={(e) => {
              e.preventDefault();
              setDragging("sidebar");
            }}
            className={`relative w-px shrink-0 cursor-col-resize bg-zinc-800/90 transition-colors hover:bg-indigo-500/80 after:absolute after:inset-y-0 after:-left-1 after:-right-1 ${
              dragging === "sidebar" ? "bg-indigo-500" : ""
            }`}
          />
        </>
      )}

      <div className="flex flex-1 min-w-0 flex-col bg-surface-canvas">
        <TabBar />

        <div
          ref={splitContainerRef}
          className={`flex flex-1 min-h-0 min-w-0 ${
            isHorizontal ? "flex-row" : "flex-col"
          }`}
        >
          <div
            style={
              isHorizontal
                ? { width: `${splitPercent}%` }
                : { height: `${splitPercent}%` }
            }
            className="min-h-0 min-w-0 shrink-0"
          >
            <RequestPane urlInputRef={urlInputRef} />
          </div>

          <div
            role="separator"
            aria-orientation={isHorizontal ? "vertical" : "horizontal"}
            title="Drag to resize • Double-click to reset 50/50"
            onDoubleClick={() => setSplitPercent(50)}
            onPointerDown={(e) => {
              e.preventDefault();
              setDragging("split");
            }}
            className={`group relative shrink-0 bg-zinc-800/90 transition-colors hover:bg-indigo-500/80 ${
              dragging === "split" ? "bg-indigo-500" : ""
            } ${
              isHorizontal
                ? "w-px cursor-col-resize after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5"
                : "h-px cursor-row-resize after:absolute after:inset-x-0 after:-top-1.5 after:-bottom-1.5"
            }`}
          >
            <span
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-400 opacity-0 transition-opacity group-hover:opacity-100 ${
                dragging === "split" ? "opacity-100" : ""
              } ${isHorizontal ? "h-7 w-1" : "h-1 w-7"}`}
            />
          </div>

          <div className="flex-1 min-h-0 min-w-0">
            <ResponsePane />
          </div>
        </div>
      </div>

      {envModalOpen && <EnvironmentModal />}
      {importModalOpen && <ImportModal />}
      {exportModalOpen && <ExportModal />}
      {commandPaletteOpen && <CommandPalette />}
    </div>
  );
}
