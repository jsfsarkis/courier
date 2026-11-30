import { useState } from "react";
import { Eye, EyeOff, GitFork } from "lucide-react";
import type { AuthConfig, AuthType } from "../types";

interface AuthEditorProps {
  auth: AuthConfig;
  onChange: (auth: AuthConfig) => void;
  allowInherit?: boolean;
  inheritedPreview?: {
    sourceName: string;
    auth: AuthConfig;
  } | null;
}

const BASE_AUTH_MODES: { id: AuthType; label: string }[] = [
  { id: "none", label: "None" },
  { id: "bearer", label: "Bearer Token" },
  { id: "basic", label: "Basic Auth" },
  { id: "api_key", label: "API Key" },
];

function formatAuthTypeLabel(type: AuthType): string {
  switch (type) {
    case "bearer":
      return "Bearer Token";
    case "basic":
      return "Basic Auth";
    case "api_key":
      return "API Key";
    default:
      return "No Auth";
  }
}

export function AuthEditor({
  auth,
  onChange,
  allowInherit = false,
  inheritedPreview = null,
}: AuthEditorProps) {
  const [revealSecret, setRevealSecret] = useState(false);

  const modes: { id: AuthType; label: string }[] = allowInherit
    ? [{ id: "inherit", label: "Inherit" }, ...BASE_AUTH_MODES]
    : BASE_AUTH_MODES;

  const effectiveType: AuthType =
    !allowInherit && auth.type === "inherit" ? "none" : auth.type;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800/80 px-3 py-2">
        {modes.map((m) => {
          const active = effectiveType === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChange({ ...auth, type: m.id })}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-auto p-4">
        {effectiveType === "inherit" && (
          <div className="max-w-xl rounded-md border border-zinc-800/90 bg-zinc-900/40 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <GitFork className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              <span>Inheriting authentication from parent</span>
            </div>
            {inheritedPreview ? (
              <p className="text-[11px] text-zinc-400">
                Resolved from{" "}
                <span className="font-medium text-zinc-200">
                  {inheritedPreview.sourceName}
                </span>{" "}
                →{" "}
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                  {formatAuthTypeLabel(inheritedPreview.auth.type)}
                </span>
              </p>
            ) : (
              <p className="text-[11px] text-zinc-500">
                Walks `_folder.yaml` → `collection.yaml` at send time.
              </p>
            )}
          </div>
        )}

        {effectiveType === "none" && (
          <p className="text-xs text-zinc-500">
            No authentication header or query parameter will be added automatically.
          </p>
        )}

        {effectiveType === "bearer" && (
          <div className="max-w-xl space-y-2">
            <label className="block text-xs font-medium text-zinc-300">
              Bearer Token
            </label>
            <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900/70 focus-within:border-indigo-500/70">
              <input
                type={revealSecret ? "text" : "password"}
                spellCheck={false}
                placeholder="eyJhbGciOiJIUzI1NiIs... or {{token}}"
                value={auth.token}
                onChange={(e) => onChange({ ...auth, type: "bearer", token: e.target.value })}
                className="h-8 flex-1 bg-transparent px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setRevealSecret((v) => !v)}
                className="px-2.5 text-zinc-500 hover:text-zinc-200"
                title={revealSecret ? "Hide token" : "Show token"}
              >
                {revealSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              Sent as <code className="text-zinc-400">Authorization: Bearer &lt;token&gt;</code>
            </p>
          </div>
        )}

        {effectiveType === "basic" && (
          <div className="max-w-xl space-y-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Username</label>
              <input
                type="text"
                spellCheck={false}
                placeholder="username"
                value={auth.username}
                onChange={(e) =>
                  onChange({ ...auth, type: "basic", username: e.target.value })
                }
                className="h-8 w-full rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Password</label>
              <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900/70 focus-within:border-indigo-500/70">
                <input
                  type={revealSecret ? "text" : "password"}
                  spellCheck={false}
                  placeholder="password"
                  value={auth.password}
                  onChange={(e) =>
                    onChange({ ...auth, type: "basic", password: e.target.value })
                  }
                  className="h-8 flex-1 bg-transparent px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setRevealSecret((v) => !v)}
                  className="px-2.5 text-zinc-500 hover:text-zinc-200"
                >
                  {revealSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}

        {effectiveType === "api_key" && (
          <div className="max-w-xl space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Key Name</label>
                <input
                  type="text"
                  spellCheck={false}
                  placeholder="X-API-Key"
                  value={auth.key_name}
                  onChange={(e) =>
                    onChange({ ...auth, type: "api_key", key_name: e.target.value })
                  }
                  className="h-8 w-full rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/70 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Add To</label>
                <select
                  value={auth.add_to || "header"}
                  onChange={(e) =>
                    onChange({
                      ...auth,
                      type: "api_key",
                      add_to: e.target.value as "header" | "query",
                    })
                  }
                  className="h-8 w-full rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 text-xs text-zinc-200 focus:border-indigo-500/70 focus:outline-none"
                >
                  <option value="header" className="bg-zinc-900">
                    HTTP Header
                  </option>
                  <option value="query" className="bg-zinc-900">
                    Query Parameter
                  </option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Key Value</label>
              <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900/70 focus-within:border-indigo-500/70">
                <input
                  type={revealSecret ? "text" : "password"}
                  spellCheck={false}
                  placeholder="sk_live_..."
                  value={auth.key_value}
                  onChange={(e) =>
                    onChange({ ...auth, type: "api_key", key_value: e.target.value })
                  }
                  className="h-8 flex-1 bg-transparent px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setRevealSecret((v) => !v)}
                  className="px-2.5 text-zinc-500 hover:text-zinc-200"
                >
                  {revealSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
