import { useEffect, useState } from "react";
import { ArrowDownToLine, Eye, EyeOff, Globe, KeyRound, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { parseEnvironmentJson } from "../lib/converters/environments";
import { pickJsonFileAndRead } from "../lib/ipc";
import { useAppStore, type EnvModalTab } from "../store/useAppStore";
import { createEmptyKeyValueItem, type KeyValueItem } from "../types";
import { KeyValueTable } from "./KeyValueTable";

function recordToItems(record: Record<string, string>): KeyValueItem[] {
  return Object.entries(record).map(([key, value]) => ({
    key,
    value,
    active: true,
    description: "",
  }));
}

function itemsToRecord(items: KeyValueItem[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of items) {
    if (item.active && item.key.trim()) {
      out[item.key.trim()] = item.value;
    }
  }
  return out;
}

export function EnvironmentModal() {
  const activeWorkspacePath = useAppStore((s) => s.activeWorkspacePath);
  const environmentBundle = useAppStore((s) => s.environmentBundle);
  const envModalTab = useAppStore((s) => s.envModalTab);
  const closeEnvModal = useAppStore((s) => s.closeEnvModal);
  const saveEnvironmentAction = useAppStore((s) => s.saveEnvironmentAction);
  const deleteEnvironmentAction = useAppStore((s) => s.deleteEnvironmentAction);
  const loadSecretsAction = useAppStore((s) => s.loadSecretsAction);
  const saveSecretsAction = useAppStore((s) => s.saveSecretsAction);
  const importEnvironmentsAction = useAppStore((s) => s.importEnvironmentsAction);

  const [tab, setTab] = useState<EnvModalTab>(envModalTab);
  const [importError, setImportError] = useState<string | null>(null);

  // Committed YAML environment editor state
  const initialSelected =
    environmentBundle.active_environment ??
    environmentBundle.environments[0]?.name ??
    null;
  const [selectedEnvOriginalName, setSelectedEnvOriginalName] = useState<string | null>(
    initialSelected,
  );
  const [envDraftName, setEnvDraftName] = useState("");
  const [envDraftRows, setEnvDraftRows] = useState<KeyValueItem[]>([]);
  const [isCreatingNewEnv, setIsCreatingNewEnv] = useState(
    environmentBundle.environments.length === 0,
  );
  const [savingEnv, setSavingEnv] = useState(false);

  // Dotenv secret editor state (`null` = shared `.env.local`, `string` = `.env.<env>.local`)
  const [secretScopeEnv, setSecretScopeEnv] = useState<string | null>(null);
  const [secretRows, setSecretRows] = useState<KeyValueItem[]>([]);
  const [revealSecrets, setRevealSecrets] = useState(false);
  const [savingSecrets, setSavingSecrets] = useState(false);

  useEffect(() => {
    setTab(envModalTab);
  }, [envModalTab]);

  useEffect(() => {
    if (isCreatingNewEnv) {
      return;
    }
    const found = environmentBundle.environments.find(
      (e) => e.name === selectedEnvOriginalName,
    );
    if (found) {
      setEnvDraftName(found.name);
      setEnvDraftRows(recordToItems(found.variables));
    } else if (environmentBundle.environments.length > 0) {
      const first = environmentBundle.environments[0];
      setSelectedEnvOriginalName(first.name);
      setEnvDraftName(first.name);
      setEnvDraftRows(recordToItems(first.variables));
    }
  }, [environmentBundle.environments, isCreatingNewEnv, selectedEnvOriginalName]);

  useEffect(() => {
    if (tab !== "secrets") {
      return;
    }
    let cancelled = false;
    void loadSecretsAction(secretScopeEnv).then((loaded) => {
      if (!cancelled) {
        setSecretRows(recordToItems(loaded));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadSecretsAction, secretScopeEnv, tab]);

  const startNewEnvironment = () => {
    setIsCreatingNewEnv(true);
    setSelectedEnvOriginalName(null);
    setEnvDraftName("");
    setEnvDraftRows([]);
  };

  const handleSaveEnv = async () => {
    const cleanName = envDraftName.trim();
    if (!cleanName) {
      return;
    }
    setSavingEnv(true);
    try {
      await saveEnvironmentAction(
        isCreatingNewEnv ? null : selectedEnvOriginalName,
        {
          name: cleanName,
          variables: itemsToRecord(envDraftRows),
        },
        isCreatingNewEnv || environmentBundle.active_environment === null,
      );
      setIsCreatingNewEnv(false);
      setSelectedEnvOriginalName(cleanName);
    } finally {
      setSavingEnv(false);
    }
  };

  const handleDeleteEnv = async () => {
    if (!selectedEnvOriginalName) {
      return;
    }
    await deleteEnvironmentAction(selectedEnvOriginalName);
    setSelectedEnvOriginalName(null);
    if (environmentBundle.environments.length <= 1) {
      startNewEnvironment();
    }
  };

  const handleImportEnvJson = async () => {
    setImportError(null);
    const picked = await pickJsonFileAndRead();
    if (!picked) return;
    try {
      const envs = parseEnvironmentJson(picked.contents);
      await importEnvironmentsAction(envs);
      setIsCreatingNewEnv(false);
      if (envs[0]) {
        setSelectedEnvOriginalName(envs[0].name);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const secretDisplayRows = [...secretRows, createEmptyKeyValueItem()];

  const updateSecretRow = (idx: number, patch: Partial<KeyValueItem>) => {
    if (idx === secretRows.length) {
      setSecretRows([
        ...secretRows,
        { ...createEmptyKeyValueItem(), ...patch, active: true },
      ]);
      return;
    }
    setSecretRows(
      secretRows.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  };

  const handleSaveSecrets = async () => {
    setSavingSecrets(true);
    try {
      await saveSecretsAction(secretScopeEnv, itemsToRecord(secretRows));
    } finally {
      setSavingSecrets(false);
    }
  };

  const resolvedEntries = Object.entries(environmentBundle.resolved_variables);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={closeEnvModal}
    >
      <div
        className="flex h-[78vh] max-h-[640px] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Environments & Local Secrets
            </h2>
            <p className="text-[11px] text-zinc-500">
              Use <code className="text-zinc-300">{"{{var}}"}</code> or{" "}
              <code className="text-zinc-300">{"<<var>>"}</code> anywhere in URLs, params, headers, auth, or bodies.
            </p>
          </div>
          <button
            type="button"
            onClick={closeEnvModal}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-zinc-800/80 px-3">
          <button
            type="button"
            onClick={() => setTab("environments")}
            className={`relative flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium ${
              tab === "environments"
                ? "text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-indigo-400" />
            <span>Environments ({environmentBundle.environments.length})</span>
            {tab === "environments" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab("secrets")}
            className={`relative flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium ${
              tab === "secrets"
                ? "text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
            <span>Local .env Secrets</span>
            {tab === "secrets" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab("effective")}
            className={`relative flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium ${
              tab === "effective"
                ? "text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span>Resolved ({resolvedEntries.length})</span>
            {tab === "effective" && (
              <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-indigo-500" />
            )}
          </button>
        </div>

        {/* Tab 1: Committed YAML Environments */}
        {tab === "environments" && (
          <div className="flex flex-1 min-h-0">
            <div className="flex w-52 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950 p-2">
              <div className="mb-2 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={startNewEnvironment}
                  className="flex h-7 w-full items-center justify-center gap-1 rounded border border-zinc-800 bg-zinc-900 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5 text-indigo-400" />
                  <span>New Environment</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleImportEnvJson()}
                  title="Import Postman (*.postman_environment.json) or Hoppscotch environment JSON"
                  className="flex h-7 w-full items-center justify-center gap-1 rounded border border-zinc-800 bg-zinc-900/60 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Import JSON...</span>
                </button>

                {importError && (
                  <p className="px-1 text-[11px] text-rose-400">{importError}</p>
                )}
              </div>

              <div className="flex-1 overflow-y-auto space-y-0.5">
                {environmentBundle.environments.map((env) => {
                  const selected =
                    !isCreatingNewEnv && selectedEnvOriginalName === env.name;
                  return (
                    <button
                      key={env.name}
                      type="button"
                      onClick={() => {
                        setIsCreatingNewEnv(false);
                        setSelectedEnvOriginalName(env.name);
                        setEnvDraftName(env.name);
                        setEnvDraftRows(recordToItems(env.variables));
                      }}
                      className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs ${
                        selected
                          ? "bg-zinc-800 text-zinc-100 font-medium"
                          : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                      }`}
                    >
                      <span className="truncate">{env.name}</span>
                      {environmentBundle.active_environment === env.name && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-1 min-w-0 flex-col">
              <div className="flex items-end justify-between gap-3 border-b border-zinc-800/80 p-3">
                <div className="flex-1">
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    Environment Name {activeWorkspacePath ? "(environments/<name>.yaml)" : ""}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Staging or Production"
                    value={envDraftName}
                    onChange={(e) => setEnvDraftName(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none"
                  />
                </div>

                {!isCreatingNewEnv && selectedEnvOriginalName && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteEnv()}
                    className="flex h-8 items-center gap-1 rounded border border-zinc-800 px-2.5 text-xs text-zinc-400 hover:border-rose-500/40 hover:bg-rose-950/30 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                <p className="text-[11px] text-zinc-500">
                  Committed non-secret variables shared with your team (base URLs, version prefixes, public IDs).
                </p>
                <KeyValueTable
                  items={envDraftRows}
                  onChange={setEnvDraftRows}
                  keyPlaceholder="Variable name (e.g. url_listener)"
                  valuePlaceholder="Value"
                  showDescriptions={false}
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-900/30 px-4 py-2.5">
                <button
                  type="button"
                  disabled={savingEnv || !envDraftName.trim()}
                  onClick={() => void handleSaveEnv()}
                  className="h-7 rounded bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {savingEnv ? "Saving..." : "Save Environment YAML"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Gitignored Dotenv Secret Layer */}
        {tab === "secrets" && (
          <div className="flex flex-1 min-h-0 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 bg-emerald-950/20 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  {activeWorkspacePath
                    ? "Automatically protected in .gitignore — secrets override environments/*.yaml and are never committed."
                    : "Stored locally in your OS app-data folder — overrides Scratchpad environment values."}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setRevealSecrets((v) => !v)}
                className="flex shrink-0 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
              >
                {revealSecrets ? (
                  <>
                    <EyeOff className="h-3 w-3" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" />
                    <span>Reveal</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800/80 px-3 py-2">
              <button
                type="button"
                onClick={() => setSecretScopeEnv(null)}
                className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  secretScopeEnv === null
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                .env.local (All Environments)
              </button>

              {environmentBundle.environments.map((env) => {
                const slug = env.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
                const active = secretScopeEnv === env.name;
                return (
                  <button
                    key={env.name}
                    type="button"
                    onClick={() => setSecretScopeEnv(env.name)}
                    className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                      active
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    }`}
                  >
                    .env.{slug}.local
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              <div className="w-full rounded-md border border-zinc-800/80 overflow-hidden bg-zinc-900/30">
                <div className="grid grid-cols-[1fr_1.4fr_32px] border-b border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5 text-[11px] font-medium text-zinc-500">
                  <span className="px-1">Secret Variable</span>
                  <span className="border-l border-zinc-800/80 px-2">Secret Value</span>
                  <span />
                </div>
                <div className="divide-y divide-zinc-800/60">
                  {secretDisplayRows.map((row, idx) => {
                    const isGhost = idx === secretRows.length;
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-[1fr_1.4fr_32px] items-center px-2 text-xs hover:bg-zinc-900/50"
                      >
                        <input
                          type="text"
                          spellCheck={false}
                          placeholder={isGhost ? "fa_token..." : "Secret key"}
                          value={row.key}
                          onChange={(e) => updateSecretRow(idx, { key: e.target.value })}
                          className="h-7 bg-transparent px-1 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                        />
                        <input
                          type={revealSecrets ? "text" : "password"}
                          spellCheck={false}
                          placeholder={isGhost ? "Secret value..." : "Secret value"}
                          value={row.value}
                          onChange={(e) => updateSecretRow(idx, { value: e.target.value })}
                          className="h-7 border-l border-zinc-800/60 bg-transparent px-2 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                        />
                        <div className="flex items-center justify-center">
                          {!isGhost && (
                            <button
                              type="button"
                              onClick={() =>
                                setSecretRows(secretRows.filter((_, i) => i !== idx))
                              }
                              className="rounded p-1 text-zinc-600 hover:bg-zinc-800 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-900/30 px-4 py-2.5">
              <button
                type="button"
                disabled={savingSecrets}
                onClick={() => void handleSaveSecrets()}
                className="h-7 rounded bg-emerald-600 px-3.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {savingSecrets ? "Saving..." : "Save Gitignored Secrets"}
              </button>
            </div>
          </div>
        )}

        {/* Tab 3: Effective Merged Variables */}
        {tab === "effective" && (
          <div className="flex flex-1 min-h-0 flex-col p-4 overflow-y-auto">
            {resolvedEntries.length === 0 ? (
              <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">
                No variables active. Select an environment or add `.env.local` secrets.
              </div>
            ) : (
              <div className="rounded-md border border-zinc-800/80 overflow-hidden bg-zinc-900/30">
                <div className="grid grid-cols-[1fr_1.4fr_auto] border-b border-zinc-800/80 bg-zinc-900/70 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
                  <span>Variable</span>
                  <span className="border-l border-zinc-800/80 pl-3">Active Value</span>
                  <span className="pl-3">Source Layer</span>
                </div>
                <div className="divide-y divide-zinc-800/60">
                  {resolvedEntries.map(([key, info]) => (
                    <div
                      key={key}
                      className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2 px-3 py-1.5 font-mono text-xs"
                    >
                      <span className="truncate text-zinc-200">{key}</span>
                      <span className="border-l border-zinc-800/60 pl-3 truncate text-zinc-400">
                        {info.is_secret && !revealSecrets ? "••••••••••••" : info.value}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          info.is_secret
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-indigo-500/15 text-indigo-300"
                        }`}
                      >
                        {info.source}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
