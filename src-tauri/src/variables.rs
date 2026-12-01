use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::models::{
    EnvironmentBundle, EnvironmentFile, ImportedEnvironmentPayload, KeyValueItem, ResolvedVariable,
};

const ENVIRONMENTS_DIR: &str = "environments";

pub fn env_slug(name: &str) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in name.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == ' ' || ch == '-' || ch == '_' || ch == '.')
            && !prev_dash
            && !slug.is_empty()
        {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "environment".to_string()
    } else {
        trimmed
    }
}

pub fn list_environment_files(workspace_root: &Path) -> Result<Vec<EnvironmentFile>, String> {
    let env_dir = workspace_root.join(ENVIRONMENTS_DIR);
    if !env_dir.is_dir() {
        return Ok(Vec::new());
    }

    let mut envs = Vec::new();
    let entries = fs::read_dir(&env_dir)
        .map_err(|e| format!("Failed reading {}: {e}", env_dir.display()))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("Environment entry error: {e}"))?;
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        let lower = file_name.to_lowercase();
        if path.is_file()
            && !file_name.starts_with('.')
            && (lower.ends_with(".yaml") || lower.ends_with(".yml"))
        {
            let raw = fs::read_to_string(&path)
                .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
            let mut parsed: EnvironmentFile = serde_yaml::from_str(&raw)
                .map_err(|e| format!("Failed parsing {}: {e}", path.display()))?;
            if parsed.name.trim().is_empty() {
                parsed.name = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("env")
                    .to_string();
            }
            envs.push(parsed);
        }
    }

    envs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(envs)
}

pub fn save_environment_file(
    workspace_root: &Path,
    previous_name: Option<&str>,
    env: &EnvironmentFile,
) -> Result<Vec<EnvironmentFile>, String> {
    let clean_name = env.name.trim();
    if clean_name.is_empty() {
        return Err("Environment name cannot be empty".to_string());
    }

    let env_dir = workspace_root.join(ENVIRONMENTS_DIR);
    fs::create_dir_all(&env_dir)
        .map_err(|e| format!("Failed creating {}: {e}", env_dir.display()))?;

    let cleaned_vars: BTreeMap<String, String> = env
        .variables
        .iter()
        .filter_map(|(k, v)| {
            let trimmed = k.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some((trimmed.to_string(), v.clone()))
            }
        })
        .collect();

    let normalized = EnvironmentFile {
        name: clean_name.to_string(),
        variables: cleaned_vars,
    };

    let target_slug = env_slug(clean_name);
    let target_path = env_dir.join(format!("{target_slug}.yaml"));

    // Remove the old YAML file if the environment was renamed to a different slug.
    if let Some(prev) = previous_name {
        if !prev.trim().is_empty() && !prev.trim().eq_ignore_ascii_case(clean_name) {
            remove_matching_env_files(&env_dir, prev.trim(), Some(&target_path))?;
        }
    }

    let tmp_path = env_dir.join(format!("{target_slug}.yaml.tmp"));
    let yaml = serde_yaml::to_string(&normalized)
        .map_err(|e| format!("Failed serializing environment '{clean_name}': {e}"))?;
    fs::write(&tmp_path, yaml)
        .map_err(|e| format!("Failed writing {}: {e}", tmp_path.display()))?;
    fs::rename(&tmp_path, &target_path)
        .map_err(|e| format!("Failed saving {}: {e}", target_path.display()))?;

    list_environment_files(workspace_root)
}

/// Persists imported environments (`environments/<slug>.yaml`) and any secret entries
/// (`.env.<slug>.local`), merging with existing keys of the same environment name and returning
/// the first imported environment's normalized name.
pub fn import_environments_into_root(
    env_root: &Path,
    incoming: &[ImportedEnvironmentPayload],
    guard_gitignore: bool,
) -> Result<Option<String>, String> {
    let mut existing = list_environment_files(env_root)?;
    let mut first_imported_name: Option<String> = None;

    for item in incoming {
        let clean_name = if item.name.trim().is_empty() {
            "Imported Environment".to_string()
        } else {
            item.name.trim().to_string()
        };

        let mut merged_vars = existing
            .iter()
            .find(|e| e.name.eq_ignore_ascii_case(&clean_name))
            .map(|e| e.variables.clone())
            .unwrap_or_default();
        for (k, v) in &item.variables {
            let trimmed = k.trim();
            if !trimmed.is_empty() {
                merged_vars.insert(trimmed.to_string(), v.clone());
            }
        }

        existing = save_environment_file(
            env_root,
            None,
            &EnvironmentFile {
                name: clean_name.clone(),
                variables: merged_vars,
            },
        )?;

        if !item.secrets.is_empty() {
            let mut merged_secrets = load_dotenv_secret_file(env_root, Some(&clean_name));
            for (k, v) in &item.secrets {
                let trimmed = k.trim();
                if !trimmed.is_empty() {
                    merged_secrets.insert(trimmed.to_string(), v.clone());
                }
            }
            if !merged_secrets.is_empty() {
                save_dotenv_secret_file(
                    env_root,
                    Some(&clean_name),
                    &merged_secrets,
                    guard_gitignore,
                )?;
            }
        }

        if first_imported_name.is_none() {
            first_imported_name = Some(clean_name);
        }
    }

    Ok(first_imported_name)
}

pub fn delete_environment_file(
    workspace_root: &Path,
    name: &str,
) -> Result<Vec<EnvironmentFile>, String> {
    let env_dir = workspace_root.join(ENVIRONMENTS_DIR);
    if env_dir.is_dir() {
        remove_matching_env_files(&env_dir, name.trim(), None)?;
    }
    list_environment_files(workspace_root)
}

fn remove_matching_env_files(
    env_dir: &Path,
    target_name: &str,
    keep_path: Option<&Path>,
) -> Result<(), String> {
    let target_slug = env_slug(target_name);
    let entries = fs::read_dir(env_dir)
        .map_err(|e| format!("Failed reading {}: {e}", env_dir.display()))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if Some(path.as_path()) == keep_path || !path.is_file() {
            continue;
        }
        let stem_matches = path
            .file_stem()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case(&target_slug))
            .unwrap_or(false);

        let name_matches = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_yaml::from_str::<EnvironmentFile>(&raw).ok())
            .map(|parsed| parsed.name.trim().eq_ignore_ascii_case(target_name))
            .unwrap_or(false);

        if stem_matches || name_matches {
            fs::remove_file(&path)
                .map_err(|e| format!("Failed removing {}: {e}", path.display()))?;
        }
    }
    Ok(())
}

pub fn dotenv_secret_filename(env_name: Option<&str>) -> String {
    match env_name.map(str::trim).filter(|s| !s.is_empty()) {
        None => ".env.local".to_string(),
        Some(name) => format!(".env.{}.local", env_slug(name)),
    }
}

fn read_single_dotenv_file(path: &Path) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    if path.is_file() {
        if let Ok(iter) = dotenvy::from_path_iter(path) {
            for item in iter.flatten() {
                map.insert(item.0, item.1);
            }
        }
    }
    map
}

/// Reads a single secret override file (`.env.local` or `.env.<env>.local`) without merging other layers.
pub fn load_dotenv_secret_file(
    workspace_root: &Path,
    env_name: Option<&str>,
) -> BTreeMap<String, String> {
    let filename = dotenv_secret_filename(env_name);
    read_single_dotenv_file(&workspace_root.join(filename))
}

/// Loads dotenv variables in ascending priority so higher-priority files overwrite lower ones:
/// `.env` < `.env.local` < `.env.<slug>` < `.env.<slug>.local`
pub fn load_dotenv_layers(
    workspace_root: &Path,
    active_env: Option<&str>,
) -> BTreeMap<String, String> {
    let mut merged = BTreeMap::new();
    for (filename, _) in dotenv_layer_candidates(active_env) {
        for (k, v) in read_single_dotenv_file(&workspace_root.join(filename)) {
            merged.insert(k, v);
        }
    }
    merged
}

fn dotenv_layer_candidates(active_env: Option<&str>) -> Vec<(String, bool)> {
    let mut candidates = vec![
        (".env".to_string(), true),
        (".env.local".to_string(), true),
    ];

    if let Some(env_name) = active_env.map(str::trim).filter(|s| !s.is_empty()) {
        let slug = env_slug(env_name);
        candidates.push((format!(".env.{slug}"), true));
        candidates.push((format!(".env.{slug}.local"), true));
    }

    candidates
}

/// Resolves the full environment bundle with per-variable source attribution:
/// `environments/<active>.yaml` overlaid by `.env` < `.env.local` < `.env.<env>` < `.env.<env>.local`.
pub fn build_environment_bundle(
    workspace_root: &Path,
    active_env: Option<&str>,
) -> Result<EnvironmentBundle, String> {
    let environments = list_environment_files(workspace_root)?;
    let matched_env = active_env.and_then(|target| {
        environments
            .iter()
            .find(|e| e.name.eq_ignore_ascii_case(target.trim()))
    });

    let effective_name = matched_env.map(|e| e.name.clone());
    let mut resolved = BTreeMap::new();

    if let Some(env_file) = matched_env {
        let source_label = format!("environments/{}.yaml", env_slug(&env_file.name));
        for (k, v) in &env_file.variables {
            resolved.insert(
                k.clone(),
                ResolvedVariable {
                    value: v.clone(),
                    source: source_label.clone(),
                    is_secret: false,
                },
            );
        }
    }

    for (filename, is_secret) in dotenv_layer_candidates(effective_name.as_deref()) {
        for (k, v) in read_single_dotenv_file(&workspace_root.join(&filename)) {
            resolved.insert(
                k,
                ResolvedVariable {
                    value: v,
                    source: filename.clone(),
                    is_secret,
                },
            );
        }
    }

    Ok(EnvironmentBundle {
        active_environment: effective_name,
        environments,
        resolved_variables: resolved,
    })
}

/// Builds the final variable map for request execution:
/// committed `environments/<active>.yaml` variables overlaid by gitignored `.env*` secrets.
pub fn build_variable_map(
    environments: &[EnvironmentFile],
    active_env: Option<&str>,
    workspace_root: &Path,
) -> BTreeMap<String, String> {
    let mut vars = BTreeMap::new();

    if let Some(target) = active_env {
        if let Some(env_file) = environments
            .iter()
            .find(|e| e.name.eq_ignore_ascii_case(target))
        {
            for (k, v) in &env_file.variables {
                vars.insert(k.clone(), v.clone());
            }
        }
    }

    for (k, v) in load_dotenv_layers(workspace_root, active_env) {
        vars.insert(k, v);
    }

    vars
}

/// Interpolates both `{{var}}` (Postman/Bruno style) and `<<var>>` (Hoppscotch style).
/// Unresolved variables remain untouched so typos are immediately visible in URLs/payloads.
pub fn interpolate(input: &str, vars: &BTreeMap<String, String>) -> String {
    if input.is_empty() || vars.is_empty() {
        return input.to_string();
    }

    let after_curly = replace_delimited(input, "{{", "}}", vars);
    replace_delimited(&after_curly, "<<", ">>", vars)
}

fn replace_delimited(
    input: &str,
    open: &str,
    close: &str,
    vars: &BTreeMap<String, String>,
) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;

    while let Some(start) = rest.find(open) {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + open.len()..];
        if let Some(end) = after_open.find(close) {
            let key = after_open[..end].trim();
            if let Some(val) = vars.get(key) {
                out.push_str(val);
            } else {
                out.push_str(open);
                out.push_str(&after_open[..end]);
                out.push_str(close);
            }
            rest = &after_open[end + close.len()..];
        } else {
            out.push_str(&rest[start..]);
            return out;
        }
    }

    out.push_str(rest);
    out
}

/// Substitutes active `:param` path segments in the URL path (without clobbering `https://` or `:8080` ports).
pub fn apply_path_params(
    url_str: &str,
    path_params: &[KeyValueItem],
    vars: &BTreeMap<String, String>,
) -> String {
    if path_params.is_empty() {
        return url_str.to_string();
    }

    let param_map: BTreeMap<&str, String> = path_params
        .iter()
        .filter(|p| p.active && !p.key.trim().is_empty())
        .map(|p| (p.key.trim().trim_start_matches(':'), interpolate(&p.value, vars)))
        .collect();

    if param_map.is_empty() {
        return url_str.to_string();
    }

    // Split scheme://authority from path+query so `:port` in host:8080 is never treated as a path param.
    let (prefix, remainder) = if let Some(scheme_idx) = url_str.find("://") {
        let after_scheme = &url_str[scheme_idx + 3..];
        if let Some(slash_idx) = after_scheme.find('/') {
            let split_at = scheme_idx + 3 + slash_idx;
            (&url_str[..split_at], &url_str[split_at..])
        } else {
            return url_str.to_string();
        }
    } else if url_str.starts_with('/') {
        ("", url_str)
    } else if let Some(slash_idx) = url_str.find('/') {
        (&url_str[..slash_idx], &url_str[slash_idx..])
    } else {
        return url_str.to_string();
    };

    let (path_part, query_and_hash) = match remainder.find(['?', '#']) {
        Some(idx) => (&remainder[..idx], &remainder[idx..]),
        None => (remainder, ""),
    };

    let replaced_segments: Vec<String> = path_part
        .split('/')
        .map(|seg| {
            if let Some(name) = seg.strip_prefix(':') {
                if let Some(val) = param_map.get(name) {
                    if !val.is_empty() {
                        return urlencoding_segment(val);
                    }
                }
            }
            seg.to_string()
        })
        .collect();

    format!("{prefix}{}{query_and_hash}", replaced_segments.join("/"))
}

fn urlencoding_segment(val: &str) -> String {
    url::form_urlencoded::byte_serialize(val.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}

/// Writes `.env.local` or `.env.<env>.local` secrets and optionally ensures `.gitignore`
/// excludes all dotenv files inside Team Workspace directories.
pub fn save_dotenv_secret_file(
    workspace_root: &Path,
    env_name: Option<&str>,
    variables: &BTreeMap<String, String>,
    guard_gitignore: bool,
) -> Result<(), String> {
    fs::create_dir_all(workspace_root)
        .map_err(|e| format!("Failed creating {}: {e}", workspace_root.display()))?;

    if guard_gitignore {
        ensure_gitignore_dotenv(workspace_root)?;
    }

    let filename = dotenv_secret_filename(env_name);
    let mut lines = vec![format!(
        "# Courier local secret overrides ({filename} — gitignored)"
    )];
    for (k, v) in variables {
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        let escaped = v
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('\n', "\\n");
        lines.push(format!("{key}=\"{escaped}\""));
    }
    lines.push(String::new());

    let target = workspace_root.join(&filename);
    let tmp = workspace_root.join(format!("{filename}.tmp"));
    fs::write(&tmp, lines.join("\n"))
        .map_err(|e| format!("Failed writing {}: {e}", tmp.display()))?;
    fs::rename(&tmp, &target)
        .map_err(|e| format!("Failed saving {}: {e}", target.display()))
}

pub fn save_dotenv_local(
    workspace_root: &Path,
    variables: &BTreeMap<String, String>,
) -> Result<(), String> {
    save_dotenv_secret_file(workspace_root, None, variables, true)
}

pub fn ensure_gitignore_dotenv(workspace_root: &Path) -> Result<(), String> {
    let gitignore_path = workspace_root.join(".gitignore");
    let existing = fs::read_to_string(&gitignore_path).unwrap_or_default();
    let required = [".env", ".env.local", ".env.*.local"];
    let mut missing = Vec::new();

    for pattern in required {
        if !existing.lines().any(|l| l.trim() == pattern) {
            missing.push(pattern);
        }
    }

    if !missing.is_empty() {
        let mut updated = existing;
        if !updated.is_empty() && !updated.ends_with('\n') {
            updated.push('\n');
        }
        updated.push_str("# Courier local secrets\n");
        for m in missing {
            updated.push_str(m);
            updated.push('\n');
        }
        fs::write(&gitignore_path, updated)
            .map_err(|e| format!("Failed updating .gitignore: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("courier_vars_{label}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn interpolates_both_hoppscotch_and_mustache_syntax() {
        let mut vars = BTreeMap::new();
        vars.insert("url_listener".into(), "https://api.podeo.co".into());
        vars.insert("fa_token".into(), "jwt-123".into());

        assert_eq!(
            interpolate("<<url_listener>>/v6/discover", &vars),
            "https://api.podeo.co/v6/discover"
        );
        assert_eq!(
            interpolate("Bearer {{ fa_token }}", &vars),
            "Bearer jwt-123"
        );
        assert_eq!(
            interpolate("<<missing>>/test", &vars),
            "<<missing>>/test"
        );
    }

    #[test]
    fn substitutes_path_params_without_touching_port() {
        let vars = BTreeMap::from([("pod_id".to_string(), "1234".to_string())]);
        let params = vec![KeyValueItem {
            key: "id".into(),
            value: "<<pod_id>>".into(),
            active: true,
            description: String::new(),
        }];
        let resolved = apply_path_params(
            "http://localhost:8080/podcasts/:id/episodes?page=1",
            &params,
            &vars,
        );
        assert_eq!(
            resolved,
            "http://localhost:8080/podcasts/1234/episodes?page=1"
        );
    }

    #[test]
    fn manages_environment_yamls_layers_dotenv_overrides_and_guards_gitignore() {
        let root = make_temp_dir("layers");

        let staging = EnvironmentFile {
            name: "Staging".into(),
            variables: BTreeMap::from([
                ("url_listener".into(), "https://staging.api.example.com".into()),
                ("fa_token".into(), "committed-placeholder".into()),
                ("shared_key".into(), "from-yaml".into()),
            ]),
        };
        save_environment_file(&root, None, &staging).unwrap();
        assert!(root.join("environments/staging.yaml").is_file());

        // Save global `.env.local` and environment-specific `.env.staging.local`.
        save_dotenv_secret_file(
            &root,
            None,
            &BTreeMap::from([
                ("shared_key".into(), "from-dotenv-local".into()),
                ("fa_token".into(), "global-secret".into()),
            ]),
            true,
        )
        .unwrap();

        save_dotenv_secret_file(
            &root,
            Some("Staging"),
            &BTreeMap::from([("fa_token".into(), "staging-secret-override".into())]),
            true,
        )
        .unwrap();

        // Verify `.gitignore` automatically guards all dotenv files.
        let gitignore = fs::read_to_string(root.join(".gitignore")).unwrap();
        assert!(gitignore.lines().any(|l| l.trim() == ".env"));
        assert!(gitignore.lines().any(|l| l.trim() == ".env.local"));
        assert!(gitignore.lines().any(|l| l.trim() == ".env.*.local"));

        let bundle = build_environment_bundle(&root, Some("Staging")).unwrap();
        assert_eq!(bundle.active_environment.as_deref(), Some("Staging"));
        assert_eq!(
            bundle.resolved_variables.get("url_listener").unwrap(),
            &ResolvedVariable {
                value: "https://staging.api.example.com".into(),
                source: "environments/staging.yaml".into(),
                is_secret: false,
            }
        );
        assert_eq!(
            bundle.resolved_variables.get("shared_key").unwrap(),
            &ResolvedVariable {
                value: "from-dotenv-local".into(),
                source: ".env.local".into(),
                is_secret: true,
            }
        );
        assert_eq!(
            bundle.resolved_variables.get("fa_token").unwrap(),
            &ResolvedVariable {
                value: "staging-secret-override".into(),
                source: ".env.staging.local".into(),
                is_secret: true,
            }
        );

        // Rename Staging -> Production and verify old YAML is cleaned up.
        let renamed = EnvironmentFile {
            name: "Production".into(),
            variables: staging.variables.clone(),
        };
        let envs = save_environment_file(&root, Some("Staging"), &renamed).unwrap();
        assert_eq!(envs.len(), 1);
        assert_eq!(envs[0].name, "Production");
        assert!(!root.join("environments/staging.yaml").exists());
        assert!(root.join("environments/production.yaml").is_file());

        let after_del = delete_environment_file(&root, "Production").unwrap();
        assert!(after_del.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn imports_environments_splitting_committed_variables_and_dotenv_secrets() {
        let root = make_temp_dir("env_import");
        let payload = vec![ImportedEnvironmentPayload {
            name: "Staging".into(),
            variables: BTreeMap::from([("baseUrl".into(), "https://staging.example.com".into())]),
            secrets: BTreeMap::from([("apiKey".into(), "sk_stage_42".into())]),
        }];

        let first = import_environments_into_root(&root, &payload, true).unwrap();
        assert_eq!(first.as_deref(), Some("Staging"));
        assert!(root.join("environments/staging.yaml").is_file());
        assert!(root.join(".env.staging.local").is_file());
        assert!(root.join(".gitignore").is_file());

        let bundle = build_environment_bundle(&root, Some("Staging")).unwrap();
        assert_eq!(
            bundle.resolved_variables.get("baseUrl").unwrap().value,
            "https://staging.example.com"
        );
        assert!(!bundle.resolved_variables.get("baseUrl").unwrap().is_secret);
        assert_eq!(
            bundle.resolved_variables.get("apiKey").unwrap().value,
            "sk_stage_42"
        );
        assert!(bundle.resolved_variables.get("apiKey").unwrap().is_secret);

        let _ = fs::remove_dir_all(&root);
    }
}
