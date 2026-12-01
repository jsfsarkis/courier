use std::fs;
use std::path::Path;
use std::process::Command;

use crate::models::{GitStatusInfo, GitSyncResult};
use crate::variables::ensure_gitignore_dotenv;

struct CmdOutput {
    ok: bool,
    stdout: String,
    stderr: String,
}

impl CmdOutput {
    fn combined(&self) -> String {
        match (self.stdout.trim().is_empty(), self.stderr.trim().is_empty()) {
            (true, true) => String::new(),
            (false, true) => self.stdout.trim().to_string(),
            (true, false) => self.stderr.trim().to_string(),
            (false, false) => format!("{}\n{}", self.stdout.trim(), self.stderr.trim()),
        }
    }
}

fn run_git(cwd: &Path, args: &[&str]) -> Result<CmdOutput, String> {
    let mut cmd = Command::new("git");
    cmd.current_dir(cwd)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C");

    // Prevent flashing a console window on Windows GUI builds when invoking system `git`.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Failed invoking system `git`: {e}"))?;

    Ok(CmdOutput {
        ok: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

/// Inspects Git branch, upstream ahead/behind counts, and dirty files strictly scoped to
/// `workspace_dir` (`-- .`), so unrelated dirty files elsewhere in a monorepo are ignored.
pub fn get_git_status(workspace_dir: &Path) -> GitStatusInfo {
    if !workspace_dir.is_dir() {
        return GitStatusInfo::default();
    }

    let Ok(prefix_out) = run_git(workspace_dir, &["rev-parse", "--show-prefix"]) else {
        return GitStatusInfo::default();
    };
    if !prefix_out.ok {
        return GitStatusInfo::default();
    }

    let repo_prefix = prefix_out.stdout.trim().to_string();

    let Ok(status_out) = run_git(
        workspace_dir,
        &["status", "--porcelain=v2", "--branch", "--", "."],
    ) else {
        return GitStatusInfo::default();
    };
    if !status_out.ok {
        return GitStatusInfo::default();
    }

    let mut info = GitStatusInfo {
        is_repo: true,
        branch: "HEAD".to_string(),
        ..Default::default()
    };

    for line in status_out.stdout.lines() {
        if let Some(head) = line.strip_prefix("# branch.head ") {
            let trimmed = head.trim();
            info.branch = if trimmed == "(detached)" {
                "HEAD (detached)".to_string()
            } else {
                trimmed.to_string()
            };
        } else if line.starts_with("# branch.upstream ") {
            info.has_upstream = true;
        } else if let Some(ab) = line.strip_prefix("# branch.ab ") {
            for part in ab.split_whitespace() {
                if let Some(a) = part.strip_prefix('+') {
                    info.ahead = a.parse::<u32>().unwrap_or(0);
                } else if let Some(b) = part.strip_prefix('-') {
                    info.behind = b.parse::<u32>().unwrap_or(0);
                }
            }
        } else if line.starts_with("1 ") {
            // Format: `1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>`
            if let Some(raw_path) = line.splitn(9, ' ').nth(8) {
                push_scoped_dirty(&mut info.dirty_files, raw_path, &repo_prefix, false);
            }
        } else if line.starts_with("2 ") {
            // Format: `2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\t<origPath>`
            let before_tab = line.split('\t').next().unwrap_or(line);
            if let Some(raw_path) = before_tab.splitn(10, ' ').nth(9) {
                push_scoped_dirty(&mut info.dirty_files, raw_path, &repo_prefix, false);
            }
        } else if line.starts_with("u ") {
            // Format: `u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`
            if let Some(raw_path) = line.splitn(11, ' ').nth(10) {
                push_scoped_dirty(&mut info.dirty_files, raw_path, &repo_prefix, true);
            }
        } else if let Some(raw_path) = line.strip_prefix("? ") {
            push_scoped_dirty(&mut info.dirty_files, raw_path, &repo_prefix, false);
        }
    }

    info
}

fn push_scoped_dirty(
    list: &mut Vec<String>,
    raw_repo_path: &str,
    repo_prefix: &str,
    is_conflict: bool,
) {
    let trimmed = raw_repo_path.trim().trim_matches('"');
    let rel = if !repo_prefix.is_empty() {
        trimmed.strip_prefix(repo_prefix).unwrap_or(trimmed)
    } else {
        trimmed
    };
    if rel.is_empty() {
        return;
    }
    let formatted = if is_conflict {
        format!("CONFLICT: {rel}")
    } else {
        rel.to_string()
    };
    if !list.contains(&formatted) {
        list.push(formatted);
    }
}

pub fn git_init(workspace_dir: &Path) -> Result<GitSyncResult, String> {
    if has_any_dotenv_file(workspace_dir) {
        ensure_gitignore_dotenv(workspace_dir)?;
    }
    let out = run_git(workspace_dir, &["init"])?;
    let status = get_git_status(workspace_dir);
    Ok(GitSyncResult {
        ok: out.ok,
        summary: if out.ok {
            "Initialized Git repository".to_string()
        } else {
            "Failed initializing Git repository".to_string()
        },
        details: out.combined(),
        status,
    })
}

/// Executes `git pull --rebase --autostash` inside `workspace_dir` and surfaces conflicts clearly.
pub fn git_pull(workspace_dir: &Path) -> Result<GitSyncResult, String> {
    let initial = get_git_status(workspace_dir);
    if !initial.is_repo {
        return Ok(GitSyncResult {
            ok: false,
            summary: "Workspace folder is not inside a Git repository".to_string(),
            details: String::new(),
            status: initial,
        });
    }

    let pull_out = if initial.has_upstream {
        run_git(workspace_dir, &["pull", "--rebase", "--autostash"])?
    } else {
        let origin_check = run_git(workspace_dir, &["remote", "get-url", "origin"])?;
        if !origin_check.ok {
            return Ok(GitSyncResult {
                ok: false,
                summary: "No upstream remote configured to pull from".to_string(),
                details: "Add a Git remote (`git remote add origin <url>`) first.".to_string(),
                status: initial,
            });
        }
        run_git(
            workspace_dir,
            &["pull", "--rebase", "--autostash", "origin", &initial.branch],
        )?
    };

    let status = get_git_status(workspace_dir);
    let combined = pull_out.combined();
    let hit_conflict = status.dirty_files.iter().any(|f| f.starts_with("CONFLICT:"))
        || combined.contains("CONFLICT")
        || combined.to_lowercase().contains("could not apply");

    let summary = if pull_out.ok {
        "Pulled latest changes cleanly".to_string()
    } else if hit_conflict {
        "Rebase conflict detected during pull — resolve conflicts or run `git rebase --abort`"
            .to_string()
    } else {
        "Git pull failed".to_string()
    };

    Ok(GitSyncResult {
        ok: pull_out.ok,
        summary,
        details: combined,
        status,
    })
}

/// Stages and commits ONLY files under `workspace_dir` (`-- .`), then optionally pushes to upstream/`origin`.
pub fn git_commit_and_push(
    workspace_dir: &Path,
    message: &str,
    push: bool,
) -> Result<GitSyncResult, String> {
    let clean_msg = message.trim();
    if clean_msg.is_empty() {
        return Err("Commit message cannot be empty".to_string());
    }

    let initial = get_git_status(workspace_dir);
    if !initial.is_repo {
        return Ok(GitSyncResult {
            ok: false,
            summary: "Workspace folder is not inside a Git repository".to_string(),
            details: String::new(),
            status: initial,
        });
    }

    // Ensure local `.env*` secrets are protected in `.gitignore` before `git add -A -- .`.
    if has_any_dotenv_file(workspace_dir) {
        ensure_gitignore_dotenv(workspace_dir)?;
    }

    let add_out = run_git(workspace_dir, &["add", "-A", "--", "."])?;
    if !add_out.ok {
        return Ok(GitSyncResult {
            ok: false,
            summary: "Failed staging workspace files".to_string(),
            details: add_out.combined(),
            status: get_git_status(workspace_dir),
        });
    }

    let has_head = run_git(workspace_dir, &["rev-parse", "--verify", "HEAD"])
        .map(|o| o.ok)
        .unwrap_or(false);

    let has_staged_in_scope = if has_head {
        // `git diff --cached --quiet` exits 1 when staged differences exist.
        !run_git(workspace_dir, &["diff", "--cached", "--quiet", "--", "."])?.ok
    } else {
        let ls = run_git(workspace_dir, &["ls-files", "--cached", "--", "."])?;
        !ls.stdout.trim().is_empty()
    };

    let mut details_parts: Vec<String> = Vec::new();
    let mut committed = false;

    if has_staged_in_scope {
        let commit_out = if has_head {
            run_git(workspace_dir, &["commit", "-m", clean_msg, "--", "."])?
        } else {
            run_git(workspace_dir, &["commit", "-m", clean_msg])?
        };
        details_parts.push(commit_out.combined());
        if !commit_out.ok {
            return Ok(GitSyncResult {
                ok: false,
                summary: "Git commit failed".to_string(),
                details: details_parts.join("\n"),
                status: get_git_status(workspace_dir),
            });
        }
        committed = true;
    }

    let after_commit = get_git_status(workspace_dir);
    if !push {
        return Ok(GitSyncResult {
            ok: true,
            summary: if committed {
                "Committed workspace changes locally".to_string()
            } else {
                "No workspace changes to commit".to_string()
            },
            details: details_parts.join("\n").trim().to_string(),
            status: after_commit,
        });
    }

    if !committed && after_commit.ahead == 0 {
        return Ok(GitSyncResult {
            ok: true,
            summary: "Workspace is clean and up to date".to_string(),
            details: String::new(),
            status: after_commit,
        });
    }

    if after_commit.has_upstream {
        let push_out = run_git(workspace_dir, &["push"])?;
        details_parts.push(push_out.combined());
        let final_status = get_git_status(workspace_dir);
        return Ok(GitSyncResult {
            ok: push_out.ok,
            summary: if push_out.ok {
                if committed {
                    "Committed and pushed workspace changes".to_string()
                } else {
                    "Pushed local commits to remote".to_string()
                }
            } else {
                "Committed locally, but `git push` failed".to_string()
            },
            details: details_parts.join("\n").trim().to_string(),
            status: final_status,
        });
    }

    let has_origin = run_git(workspace_dir, &["remote", "get-url", "origin"])
        .map(|o| o.ok)
        .unwrap_or(false);

    if !has_origin {
        return Ok(GitSyncResult {
            ok: true,
            summary: "Committed locally (no 'origin' remote configured to push)".to_string(),
            details: details_parts.join("\n").trim().to_string(),
            status: after_commit,
        });
    }

    let push_out = run_git(workspace_dir, &["push", "-u", "origin", "HEAD"])?;
    details_parts.push(push_out.combined());
    let final_status = get_git_status(workspace_dir);

    Ok(GitSyncResult {
        ok: push_out.ok,
        summary: if push_out.ok {
            "Committed and pushed to origin".to_string()
        } else {
            "Committed locally, but pushing to origin failed".to_string()
        },
        details: details_parts.join("\n").trim().to_string(),
        status: final_status,
    })
}

fn has_any_dotenv_file(workspace_dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(workspace_dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if name == ".env" || name.starts_with(".env.") {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("courier_git_{label}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn config_test_identity(repo_dir: &Path) {
        run_git(repo_dir, &["config", "user.email", "test@courier.local"]).unwrap();
        run_git(repo_dir, &["config", "user.name", "Courier Test"]).unwrap();
    }

    #[test]
    fn scopes_status_and_commits_to_monorepo_subfolder_and_syncs_with_remote() {
        let sandbox = make_temp_dir("e2e");
        let bare_remote = sandbox.join("remote.git");
        let clone_a = sandbox.join("monorepo_a");
        let clone_b = sandbox.join("monorepo_b");

        fs::create_dir_all(&bare_remote).unwrap();
        run_git(&bare_remote, &["init", "--bare"]).unwrap();

        // Initialize monorepo A with two sibling directories: `api-specs/` and `backend/`.
        fs::create_dir_all(clone_a.join("api-specs")).unwrap();
        fs::create_dir_all(clone_a.join("backend")).unwrap();
        run_git(&clone_a, &["init"]).unwrap();
        config_test_identity(&clone_a);
        run_git(
            &clone_a,
            &["remote", "add", "origin", bare_remote.to_str().unwrap()],
        )
        .unwrap();

        fs::write(clone_a.join("backend/server.rs"), "fn main() {}\n").unwrap();
        fs::write(clone_a.join("api-specs/collection.yaml"), "name: Team API\n").unwrap();
        run_git(&clone_a, &["add", "-A"]).unwrap();
        run_git(&clone_a, &["commit", "-m", "chore: initial monorepo"]).unwrap();
        run_git(&clone_a, &["push", "-u", "origin", "HEAD"]).unwrap();

        let ws_a = clone_a.join("api-specs");

        // Dirty BOTH `backend/server.rs` (even staged!) and `api-specs/discover.yaml` + `.env.local`.
        fs::write(clone_a.join("backend/server.rs"), "fn main() { /* dirty */ }\n").unwrap();
        run_git(&clone_a, &["add", "backend/server.rs"]).unwrap();

        fs::write(ws_a.join("discover.yaml"), "name: Discover\nmethod: GET\nurl: https://example.com\n").unwrap();
        fs::write(ws_a.join(".env.local"), "SECRET_TOKEN=\"shh\"\n").unwrap();

        let scoped_status = get_git_status(&ws_a);
        assert!(scoped_status.is_repo);
        assert!(scoped_status.has_upstream);
        assert!(scoped_status.dirty_files.contains(&"discover.yaml".to_string()));
        assert!(!scoped_status.dirty_files.iter().any(|f| f.contains("server.rs")));

        // Commit & push scoped to `api-specs/`: `.env.local` is auto-gitignored and `backend/server.rs` remains uncommitted!
        let sync_res = git_commit_and_push(&ws_a, "feat(api): add discover spec", true).unwrap();
        assert!(sync_res.ok, "commit+push failed: {}", sync_res.details);
        assert!(sync_res.status.dirty_files.is_empty());
        assert_eq!(sync_res.status.ahead, 0);

        let backend_status = get_git_status(&clone_a.join("backend"));
        assert_eq!(backend_status.dirty_files, vec!["server.rs".to_string()]);

        // Clone B pulls, adds a new endpoint, and pushes to bare remote.
        run_git(
            &sandbox,
            &[
                "clone",
                bare_remote.to_str().unwrap(),
                clone_b.to_str().unwrap(),
            ],
        )
        .unwrap();
        config_test_identity(&clone_b);
        let ws_b = clone_b.join("api-specs");
        assert!(ws_b.join("discover.yaml").is_file());
        assert!(!ws_b.join(".env.local").exists());

        fs::write(ws_b.join("episodes.yaml"), "name: Episodes\nmethod: GET\nurl: https://example.com/ep\n").unwrap();
        let res_b = git_commit_and_push(&ws_b, "feat(api): add episodes spec", true).unwrap();
        assert!(res_b.ok);

        // Clone A pulls (`--rebase --autostash`) even while `backend/server.rs` is still dirty!
        let pull_a = git_pull(&ws_a).unwrap();
        assert!(pull_a.ok, "pull failed: {}", pull_a.details);
        assert!(ws_a.join("episodes.yaml").is_file());

        // Trigger a deliberate rebase conflict on `discover.yaml` and verify conflict reporting.
        fs::write(ws_b.join("discover.yaml"), "name: Remote Version\nmethod: POST\nurl: https://b.example\n").unwrap();
        assert!(git_commit_and_push(&ws_b, "remote edit", true).unwrap().ok);

        fs::write(ws_a.join("discover.yaml"), "name: Local Version\nmethod: PUT\nurl: https://a.example\n").unwrap();
        assert!(git_commit_and_push(&ws_a, "local conflicting edit", false).unwrap().ok);

        let conflict_pull = git_pull(&ws_a).unwrap();
        assert!(!conflict_pull.ok);
        assert!(conflict_pull.summary.to_lowercase().contains("conflict"));

        let _ = fs::remove_dir_all(&sandbox);
    }
}
