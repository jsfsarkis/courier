import { useEffect } from "react";
import { useAppStore } from "./store/useAppStore";

export function App() {
  const hydrate = useAppStore((s) => s.hydrate);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <header className="flex h-10 items-center border-b border-zinc-800 px-4 text-xs font-medium text-zinc-400">
        Courier — {activeTab?.spec.name ?? "Scratchpad"}
      </header>
    </div>
  );
}
