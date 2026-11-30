import { useEffect, useRef } from "react";
import { RequestPane } from "./components/RequestPane";
import { TabBar } from "./components/TabBar";
import { useAppStore } from "./store/useAppStore";

export function App() {
  const hydrate = useAppStore((s) => s.hydrate);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <TabBar />
      <div className="flex-1 min-h-0">
        <RequestPane urlInputRef={urlInputRef} />
      </div>
    </div>
  );
}
