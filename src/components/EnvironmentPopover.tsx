import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe, KeyRound, Layers, Settings2 } from "lucide-react";
import { isApplePlatform } from "../lib/platform";
import { useAppStore } from "../store/useAppStore";

export function EnvironmentPopover() {
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const selectEnvironmentAction = useAppStore((s) => s.selectEnvironmentAction);
  const openEnvModal = useAppStore((s) => s.openEnvModal);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeEnvName = environmentBundle.active_environment;
  const resolvedEntries = Object.values(environmentBundle.resolved_variables);
  const resolvedCount = resolvedEntries.length;
  const secretCount = resolvedEntries.filter((v) => v.is_secret).length;
  const hasActiveState = Boolean(activeEnvName) || resolvedCount > 0;
  const isMac = isApplePlatform();

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Switch Environment or Manage .env Secrets (Cmd/Ctrl+Shift+E)"
        className={`flex h-7 items-center gap-1.5 rounded border px-2 text-xs transition-colors ${
          hasActiveState
            ? "border-zinc-700/90 bg-surface-panel text-zinc-100 hover:bg-zinc-800"
            : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        }`}
      >
        {!activeEnvName && secretCount > 0 ? (
          <KeyRound className="h-3 w-3 shrink-0 text-emerald-400" />
        ) : (
          <Globe
            className={`h-3 w-3 shrink-0 ${
              activeEnvName ? "text-emerald-400" : "text-zinc-500"
            }`}
          />
        )}

        <span className="max-w-28 truncate font-medium">
          {activeEnvName ?? "No Env"}
        </span>

        {resolvedCount > 0 && (
          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.2 font-mono text-[10px] font-medium text-emerald-300">
            {resolvedCount}
          </span>
        )}

        <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
      </button>

      {open && (
        <div className="absolute right-0 top-8 z-50 mt-1 w-64 rounded-lg border border-zinc-800 bg-surface-canvas p-1.5 shadow-2xl">
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
            <span>Active Environment</span>
            <kbd className="font-mono text-[10px] text-zinc-500">
              {isMac ? "⌘⇧E" : "Ctrl+Shift+E"}
            </kbd>
          </div>

          <div className="max-h-52 overflow-y-auto space-y-0.5 py-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void selectEnvironmentAction(null);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800/80"
            >
              <span className="text-zinc-400">No Environment</span>
              {!activeEnvName && (
                <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              )}
            </button>

            {environmentBundle.environments.map((env) => {
              const selected = activeEnvName === env.name;
              const varCount = Object.keys(env.variables).length;
              return (
                <button
                  key={env.name}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void selectEnvironmentAction(env.name);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                    selected
                      ? "bg-zinc-800/90 font-medium text-zinc-100"
                      : "text-zinc-200 hover:bg-zinc-800/70"
                  }`}
                >
                  <span className="truncate">{env.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10px] text-zinc-500">
                      {varCount}
                    </span>
                    {selected && (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="my-1 border-t border-zinc-800" />

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openEnvModal("environments");
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800/80"
            >
              <Settings2 className="h-3.5 w-3.5 text-indigo-400" />
              <span>Manage Environments...</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openEnvModal("secrets");
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800/80"
            >
              <span className="flex items-center gap-2">
                <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                <span>Local .env Secrets</span>
              </span>
              {secretCount > 0 && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  {secretCount}
                </span>
              )}
            </button>

            {resolvedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openEnvModal("effective");
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800/80"
              >
                <span className="flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Inspect Resolved</span>
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {resolvedCount}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
