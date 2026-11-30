import type { RequestSettings } from "../types";

interface SettingsEditorProps {
  settings: RequestSettings;
  onChange: (settings: RequestSettings) => void;
}

export function SettingsEditor({ settings, onChange }: SettingsEditorProps) {
  return (
    <div className="max-w-xl space-y-4 p-4">
      <label className="flex items-start justify-between gap-4 rounded-md border border-zinc-800/80 bg-zinc-900/40 p-3 cursor-pointer">
        <div>
          <div className="text-xs font-medium text-zinc-200">Verify SSL Certificates</div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Disable when testing against local HTTPS servers using self-signed certificates.
          </div>
        </div>
        <input
          type="checkbox"
          checked={settings.verify_ssl}
          onChange={(e) => onChange({ ...settings, verify_ssl: e.target.checked })}
          className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-indigo-500 cursor-pointer"
        />
      </label>

      <label className="flex items-start justify-between gap-4 rounded-md border border-zinc-800/80 bg-zinc-900/40 p-3 cursor-pointer">
        <div>
          <div className="text-xs font-medium text-zinc-200">Follow HTTP Redirects</div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Automatically follow 3xx Location redirects (up to 10 hops).
          </div>
        </div>
        <input
          type="checkbox"
          checked={settings.follow_redirects}
          onChange={(e) => onChange({ ...settings, follow_redirects: e.target.checked })}
          className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-indigo-500 cursor-pointer"
        />
      </label>

      <div className="flex items-center justify-between gap-4 rounded-md border border-zinc-800/80 bg-zinc-900/40 p-3">
        <div>
          <div className="text-xs font-medium text-zinc-200">Request Timeout (ms)</div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            Abort the request if the server does not respond within this duration.
          </div>
        </div>
        <input
          type="number"
          min={100}
          step={1000}
          value={settings.timeout_ms}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            onChange({
              ...settings,
              timeout_ms: Number.isFinite(parsed) && parsed > 0 ? parsed : 30_000,
            });
          }}
          className="h-8 w-28 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-right font-mono text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none"
        />
      </div>
    </div>
  );
}
