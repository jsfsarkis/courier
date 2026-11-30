use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::models::{EnvironmentFile, KeyValueItem};

/// Loads dotenv variables in ascending priority so higher-priority files overwrite lower ones:
/// `.env` < `.env.local` < `.env.<active_env>.local`
pub fn load_dotenv_layers(workspace_root: &Path, active_env: Option<&str>) -> BTreeMap<String, String> {
    let mut merged = BTreeMap::new();
    let mut candidates = vec![".env".to_string(), ".env.local".to_string()];

    if let Some(env_name) = active_env {
        let slug = env_name.trim().to_lowercase().replace(' ', "-");
        if !slug.is_empty() {
            candidates.push(format!(".env.{slug}"));
            candidates.push(format!(".env.{slug}.local"));
        }
    }

    for filename in candidates {
        let path = workspace_root.join(filename);
        if path.is_file() {
            if let Ok(iter) = dotenvy::from_path_iter(&path) {
                for item in iter.flatten() {
                    merged.insert(item.0, item.1);
                }
            }
        }
    }

    merged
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

/// Writes `.env.local` secrets and ensures `.gitignore` excludes dotenv files in team folders.
pub fn save_dotenv_local(
    workspace_root: &Path,
    variables: &BTreeMap<String, String>,
) -> Result<(), String> {
    ensure_gitignore_dotenv(workspace_root)?;
    let mut lines = vec![
        "# Local secret overrides (gitignored — safe for API keys and tokens)".to_string(),
    ];
    for (k, v) in variables {
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        let escaped = v.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\n");
        lines.push(format!("{key}=\"{escaped}\""));
    }
    lines.push(String::new());
    fs::write(workspace_root.join(".env.local"), lines.join("\n"))
        .map_err(|e| format!("Failed writing .env.local: {e}"))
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
        let resolved = apply_path_params("http://localhost:8080/podcasts/:id/episodes?page=1", &params, &vars);
        assert_eq!(resolved, "http://localhost:8080/podcasts/1234/episodes?page=1");
    }
}
