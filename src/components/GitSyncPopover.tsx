import { useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  GitBranch,
  Loader2,
  RefreshCw,
  UploadCloud,
  X,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";

export function GitSyncPopover() {
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const workspaceSnapshot = useAppStore((s) => s.workspaceSnapshot);
  const gitStatus = useAppStore((s) => s.gitStatus);
  const gitSyncing = useAppStore((s) => s.gitSyncing);
  const lastGitResult = useAppStore((s) => s.lastGitResult);
  const gitPopoverOpen = useAppStore((s) => s.gitPopoverOpen);
  const setGitPopoverOpen = useAppStore((s) => s.setGitPopoverOpen);
  const refreshGitStatus = useAppStore((s) => s.refreshGitStatus);
  const initGitRepoAction = useAppStore((s) => s.initGitRepoAction);
  const pullGitAction = useAppStore((s) => s.pullGitAction);
  const commitAndPushGitAction = useAppStore((s) => s.commitAndPushGitAction);

  const [commitMessage, setCommitMessage] = useState("chore(api): update request specs");
  const [showDetails, setShowDetails] = useState(false);

  const isRepo = Boolean(gitStatus?.is_repo);
  if (!activeWorkspacePath || (workspaceSnapshot?.is_local_collection && !isRepo)) {
    return null;
  }
  const dirtyCount = gitStatus?.dirty_files.length ?? 0;
  const ahead = gitStatus?.ahead ?? 0;
  const behind = gitStatus?.behind ?? 0;
  const hasConflict = Boolean(
    gitStatus?.dirty_files.some((f) => f.startsWith("CONFLICT:")),
  );

  const handleCommit = async (push: boolean) => {
    if (!commitMessage.trim()) return;
    await commitAndPushGitAction(commitMessage, push);
  };

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          const next = !gitPopoverOpen;
          setGitPopoverOpen(next);
          if (next) {
            void refreshGitStatus();
          }
        }}
        title="Scoped Workspace Git Sync"
        className={`flex h-7 items-center gap-1.5 rounded border px-2 text-xs transition-colors ${
          hasConflict
            ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
            : "border-zinc-800 bg-zinc-900/80 text-zinc-200 hover:bg-zinc-800"
        }`}
      >
        <GitBranch className="h-3 w-3 text-indigo-400 shrink-0" />
        {isRepo ? (
          <>
            <span className="max-w-28 truncate font-mono text-[11px]">
              {gitStatus!.branch}
            </span>
            {dirtyCount > 0 ? (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-amber-400">
                {dirtyCount}
              </span>
            ) : (
              <span
                title="Clean working tree in this workspace folder"
                className="h-1.5 w-1.5 rounded-full bg-emerald-400"
              />
            )}
            {behind > 0 && (
              <span className="flex items-center font-mono text-[10px] text-sky-400">
                <ArrowDown className="h-2.5 w-2.5" />
                {behind}
              </span>
            )}
            {ahead > 0 && (
              <span className="flex items-center font-mono text-[10px] text-indigo-400">
                <ArrowUp className="h-2.5 w-2.5" />
                {ahead}
              </span>
            )}
          </>
        ) : (
          <span className="text-[11px] text-zinc-400">Init Git</span>
        )}
      </button>

      {gitPopoverOpen && (
        <div className="absolute right-0 top-8 z-50 mt-1 w-88 rounded-lg border border-zinc-800 bg-zinc-950 p-3 shadow-2xl space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">
                Scoped Git Sync
              </div>
              <div className="truncate font-mono text-[10px] text-zinc-500">
                {activeWorkspacePath}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={gitSyncing}
                onClick={() => void refreshGitStatus()}
                title="Refresh Git Status"
                className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${gitSyncing ? "animate-spin" : ""}`}
                />
              </button>
              <button
                type="button"
                onClick={() => setGitPopoverOpen(false)}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!isRepo ? (
            <div className="space-y-2.5 py-1">
              <p className="text-xs text-zinc-400">
                This folder is not tracked by Git yet. Initialize a repository to sync YAML specs with your team.
              </p>
              <button
                type="button"
                disabled={gitSyncing}
                onClick={() => void initGitRepoAction()}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded bg-indigo-600 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>Initialize Git Repository</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/90 bg-zinc-900/50 px-2.5 py-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <GitBranch className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                  <span className="truncate font-mono font-medium text-zinc-200">
                    {gitStatus!.branch}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={gitSyncing}
                  onClick={() => void pullGitAction()}
                  title="git pull --rebase --autostash"
                  className="flex h-6 shrink-0 items-center gap-1 rounded border border-zinc-700/80 bg-zinc-800 px-2 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
                >
                  {gitSyncing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ArrowDown className="h-3 w-3 text-sky-400" />
                  )}
                  <span>Pull</span>
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Changed in workspace ({dirtyCount})</span>
                  {gitStatus!.has_upstream && (
                    <span className="font-mono text-[10px]">
                      ↑{ahead} ↓{behind}
                    </span>
                  )}
                </div>

                {dirtyCount === 0 ? (
                  <div className="rounded border border-zinc-800/60 bg-zinc-900/25 px-2.5 py-2 text-[11px] text-zinc-500">
                    All saved `.yaml` files in this folder are clean.
                  </div>
                ) : (
                  <div className="max-h-28 overflow-y-auto rounded border border-zinc-800/80 bg-zinc-900/35 p-1.5 space-y-0.5">
                    {gitStatus!.dirty_files.map((file) => (
                      <div
                        key={file}
                        className={`truncate font-mono text-[11px] px-1.5 py-0.5 rounded ${
                          file.startsWith("CONFLICT:")
                            ? "bg-rose-500/15 text-rose-300 font-semibold"
                            : "text-zinc-300"
                        }`}
                      >
                        {file}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <input
                  type="text"
                  placeholder="Commit message..."
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCommit(true);
                    }
                  }}
                  className="h-8 w-full rounded border border-zinc-800 bg-zinc-900/70 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
                />

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={
                      gitSyncing ||
                      !commitMessage.trim() ||
                      (dirtyCount === 0 && ahead === 0)
                    }
                    onClick={() => void handleCommit(true)}
                    className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-45"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    <span>Commit & Push</span>
                  </button>

                  <button
                    type="button"
                    disabled={gitSyncing || !commitMessage.trim() || dirtyCount === 0}
                    onClick={() => void handleCommit(false)}
                    className="h-8 rounded border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-45"
                  >
                    Commit
                  </button>
                </div>
              </div>
            </>
          )}

          {lastGitResult && (
            <div
              className={`rounded-md border p-2 text-[11px] space-y-1 ${
                lastGitResult.ok
                  ? "border-emerald-500/30 bg-emerald-950/20 text-emerald-300"
                  : "border-rose-500/35 bg-rose-950/20 text-rose-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium">
                  {lastGitResult.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{lastGitResult.summary}</span>
                </div>
                {lastGitResult.details && (
                  <button
                    type="button"
                    onClick={() => setShowDetails((v) => !v)}
                    className="shrink-0 underline text-[10px] opacity-80 hover:opacity-100"
                  >
                    {showDetails ? "Hide" : "Logs"}
                  </button>
                )}
              </div>
              {showDetails && lastGitResult.details && (
                <pre className="max-h-28 overflow-auto rounded bg-zinc-950/80 p-1.5 font-mono text-[10px] text-zinc-300 whitespace-pre-wrap selectable-text">
                  {lastGitResult.details}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
