# Courier

Minimal, Git-native desktop HTTP/REST client for **macOS** and **Linux**, built with **Tauri v2 (Rust)** and **React + TypeScript**.

Courier stores team API collections as clean, human-readable `.yaml` files right inside your repository (or a monorepo subfolder), pairs committed environments with gitignored `.env` secret overrides, and keeps `git status` clean while you test requests.

---

## Highlights

- **Git-Native YAML Workspaces** — Plain-text `collection.yaml`, `_folder.yaml`, and `<request>.yaml` files on disk with live external file-watcher reload (`notify`). No cloud account or proprietary database.
- **Clean-Git Draft Model** — Editing parameters or payloads marks the tab as a local draft (`•`) without modifying `.yaml` files on disk. Hit **Send** freely while keeping `git status` clean; press `Mod+S` to commit changes to YAML or **Revert** to discard.
- **Collection & Folder Inheritance** — Configure `Bearer`, `Basic`, or `API Key` authentication and shared headers at the collection or folder level and inherit (`auth: inherit`) across child endpoints.
- **Environments + Gitignored `.env` Secrets** — Commit non-secret base URLs in `environments/*.yaml` and override sensitive tokens locally in `.env.local` or `.env.<env>.local` (automatically guarded in `.gitignore`). Supports both `{{var}}` and `<<var>>` variable syntax.
- **Docs, Saved Examples & Spec Converters** — GitHub-Flavored Markdown docs on collections/folders/requests, offline-browsable saved response examples (with per-example request overrides), paste-in **cURL**, **Hoppscotch (`v1`–`v17`)** & **Postman `v2.1`** importers, and token-lean **AI Markdown Spec** export for coding agents and PRs.
- **Monorepo-Safe 1-Click Git Sync** — Branch badge, `git pull --rebase --autostash`, and `commit + push` strictly pathspec-scoped (`-- .`) to the open workspace directory.
- **Tiny Native Footprint** — Native Rust `reqwest` (`rustls-tls`) HTTP engine and ~5 MB installer, with Dark/Light themes and a `Mod+K` command palette.

---

## On-Disk Workspace Structure

```text
my-team-api/
├── .gitignore                 # Auto-ensures .env, .env.local, and .env.*.local are ignored
├── .env.local                 # Local gitignored secrets (tokens, API keys)
├── collection.yaml            # Root metadata, shared auth, shared headers, Markdown docs
├── environments/
│   ├── staging.yaml           # Committed non-secret environment variables
│   └── production.yaml
└── curations/
    ├── _folder.yaml           # Folder metadata & inherited auth/headers
    └── discover.yaml          # Endpoint spec, param descriptions & saved response examples
```

---

## Keyboard Shortcuts

`Mod` maps to `⌘ Cmd` on macOS and `Ctrl` on Linux.

| Shortcut | Action |
| :--- | :--- |
| `Mod + Enter` | Send active HTTP request |
| `Mod + S` | Save request draft to `.yaml` on disk |
| `Mod + K` | Open Command Palette (jump to endpoints, envs, workspaces, Git, converters) |
| `Mod + T` | New request tab |
| `Mod + W` | Close active request tab |
| `Mod + L` | Focus and select URL bar (paste `cURL` directly here to import) |
| `Mod + B` | Toggle sidebar |
| `Mod + Shift + E` | Open Environments & `.env` Secrets manager |

---

## Development & Building

### Prerequisites
- **Rust** (`rustup` stable toolchain)
- **Node.js** (v20+) & `npm`
- **Linux only:** standard Tauri v2 WebKitGTK packages (`libwebkit2gtk-4.1-dev`, `build-essential`, `libssl-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`)

### Run in Development
```bash
npm install
npm run tauri dev
```

### Run Automated Tests
```bash
# Frontend unit tests (URL sync, inheritance, variables, Hoppscotch/Postman/cURL converters)
npm test

# Rust unit & integration tests (HTTP engine, YAML workspaces, .env layers, scoped Git sync)
cd src-tauri && cargo test
```

### Build Production Installer
```bash
npm run tauri build
```
Outputs native bundles under `src-tauri/target/release/bundle/` (`.app` / `.dmg` on macOS; `.deb` / `.rpm` / `.AppImage` on Linux; `-setup.exe` / `.msi` on Windows).

> **Note for unsigned macOS builds:** When sharing an un-notarized `.dmg` with teammates, run `xattr -cr /Applications/Courier.app` once after dragging **Courier** to `/Applications` so macOS Gatekeeper clears the download quarantine attribute.

### CI/CD & GitHub Releases
GitHub Actions (`.github/workflows/release.yml`) runs automatically:
- **Pull requests to `master`:** Runs frontend unit tests, TypeScript/Vite production build checks, and Rust unit/integration tests.
- **Every push to `master`:** After tests pass, builds native installers in parallel for **macOS** (Apple Silicon `_aarch64.dmg` + Intel `_x64.dmg`), **Linux x64** (`.deb`, `.rpm`, `.AppImage`), and **Windows x64** (`-setup.exe`, `.msi`), then creates or updates the GitHub Release matching `"version"` in `src-tauri/tauri.conf.json` (e.g. `v0.1.0`).
- **Cutting a new version:** Bump `"version"` in `src-tauri/tauri.conf.json` (and optionally `package.json` / `src-tauri/Cargo.toml`) before pushing to `master` to publish a fresh versioned release while leaving prior releases intact.

---

## Tech Stack

- **Desktop & HTTP Core:** Tauri v2, Rust, `reqwest` (`rustls-tls`), `tokio`, `serde_yaml`, `dotenvy`, `notify`
- **UI:** React 19, TypeScript, Tailwind CSS v4, Zustand, CodeMirror 6 (`@codemirror/lang-json` & `@codemirror/lang-markdown`), `react-markdown` (`remark-gfm`)
