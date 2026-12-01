use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::models::{
    AuthConfig, CollectionMeta, EnvironmentFile, FolderEntry, ImportedCollectionPayload,
    KeyValueItem, RequestEntry, RequestSpec, WorkspaceSnapshot,
};
use crate::variables::{import_environments_into_root, list_environment_files, load_dotenv_layers, save_environment_file};

const COLLECTION_FILE: &str = "collection.yaml";
const FOLDER_FILE: &str = "_folder.yaml";
const ENVIRONMENTS_DIR: &str = "environments";

/// Loads a YAML workspace folder from disk. If `root` is an empty directory, initializes a clean
/// `collection.yaml`; if `root` already contains files without `collection.yaml`, synthesizes
/// default collection metadata in memory so merely opening an existing Git repo leaves `git status` clean.
pub fn load_workspace(root: &Path) -> Result<WorkspaceSnapshot, String> {
    if !root.exists() {
        fs::create_dir_all(root)
            .map_err(|e| format!("Failed creating workspace directory {}: {e}", root.display()))?;
    }
    if !root.is_dir() {
        return Err(format!("Workspace path is not a directory: {}", root.display()));
    }

    let folder_title = root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Workspace")
        .to_string();

    let is_empty_dir = fs::read_dir(root)
        .map_err(|e| format!("Failed reading workspace directory {}: {e}", root.display()))?
        .next()
        .is_none();

    let collection_path = root.join(COLLECTION_FILE);
    let collection = if collection_path.is_file() {
        read_yaml_file::<CollectionMeta>(&collection_path)?
    } else {
        let default_meta = CollectionMeta {
            name: folder_title,
            ..Default::default()
        };
        if is_empty_dir {
            write_yaml_atomic(&collection_path, &default_meta)?;
        }
        default_meta
    };

    let mut folders = Vec::new();
    let mut requests = Vec::new();
    scan_directory(root, root, &mut folders, &mut requests)?;

    sort_workspace_items(&collection, &mut folders, &mut requests);

    let environments = list_environment_files(root)?;
    let dotenv_variables = load_dotenv_layers(root, None);

    Ok(WorkspaceSnapshot {
        root_path: root.to_string_lossy().to_string(),
        is_scratchpad: false,
        is_local_collection: false,
        collection,
        folders,
        requests,
        environments,
        dotenv_variables,
    })
}

fn scan_directory(
    workspace_root: &Path,
    current_dir: &Path,
    folders: &mut Vec<FolderEntry>,
    requests: &mut Vec<RequestEntry>,
) -> Result<(), String> {
    let entries = fs::read_dir(current_dir)
        .map_err(|e| format!("Failed reading directory {}: {e}", current_dir.display()))?;

    let mut subdirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|e| format!("Directory entry error: {e}"))?;
        let file_name = entry.file_name();
        let name_str = file_name.to_string_lossy();

        // Skip hidden directories/files (`.git`, `.env*`, `.DS_Store`) and build artifacts.
        if name_str.starts_with('.') {
            continue;
        }

        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed inspecting {}: {e}", path.display()))?;

        if file_type.is_dir() {
            if matches!(
                name_str.as_ref(),
                "node_modules" | "target" | "dist" | ENVIRONMENTS_DIR
            ) {
                continue;
            }
            subdirs.push(path);
        } else if file_type.is_file() && is_yaml_filename(&name_str) {
            if current_dir == workspace_root && name_str == COLLECTION_FILE {
                continue;
            }
            if name_str == FOLDER_FILE {
                continue;
            }
            files.push(path);
        }
    }

    subdirs.sort();
    files.sort();

    for file_path in files {
        let rel_path = to_posix_rel_path(workspace_root, &file_path)?;
        let raw = fs::read_to_string(&file_path)
            .map_err(|e| format!("Failed reading {}: {e}", file_path.display()))?;

        // Ignore unrelated YAML configs (e.g. `docker-compose.yml`) that lack `method:`.
        if !looks_like_request_yaml(&raw) {
            continue;
        }

        let spec: RequestSpec = serde_yaml::from_str(&raw)
            .map_err(|e| format!("Invalid request YAML in '{rel_path}': {e}"))?;
        requests.push(RequestEntry { rel_path, spec });
    }

    for subdir in subdirs {
        let rel_path = to_posix_rel_path(workspace_root, &subdir)?;
        let folder_meta_path = subdir.join(FOLDER_FILE);
        let meta = if folder_meta_path.is_file() {
            read_yaml_file::<CollectionMeta>(&folder_meta_path)?
        } else {
            let dir_title = subdir
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Folder")
                .to_string();
            CollectionMeta {
                name: dir_title,
                auth: AuthConfig {
                    auth_type: "inherit".to_string(),
                    ..Default::default()
                },
                ..Default::default()
            }
        };

        folders.push(FolderEntry { rel_path, meta });
        scan_directory(workspace_root, &subdir, folders, requests)?;
    }

    Ok(())
}

fn sort_workspace_items(
    collection: &CollectionMeta,
    folders: &mut [FolderEntry],
    requests: &mut [RequestEntry],
) {
    let mut order_by_parent: BTreeMap<String, Vec<String>> = BTreeMap::new();
    if !collection.order.is_empty() {
        order_by_parent.insert(String::new(), collection.order.clone());
    }
    for f in folders.iter() {
        if !f.meta.order.is_empty() {
            order_by_parent.insert(f.rel_path.clone(), f.meta.order.clone());
        }
    }

    folders.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));

    requests.sort_by(|a, b| {
        let parent_a = parent_posix_dir(&a.rel_path);
        let parent_b = parent_posix_dir(&b.rel_path);
        if parent_a != parent_b {
            return parent_a.cmp(parent_b);
        }
        if let Some(order_list) = order_by_parent.get(parent_a) {
            let file_a = file_basename(&a.rel_path);
            let file_b = file_basename(&b.rel_path);
            let pos_a = order_list.iter().position(|x| x == file_a);
            let pos_b = order_list.iter().position(|x| x == file_b);
            match (pos_a, pos_b) {
                (Some(ia), Some(ib)) => return ia.cmp(&ib),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                (None, None) => {}
            }
        }
        a.rel_path.cmp(&b.rel_path)
    });
}

/// Resolves `auth: inherit` and merges active parent headers from `collection.yaml` and any
/// ancestor `_folder.yaml` files along `parent_folder_path` (`collection -> folders -> request`).
pub fn resolve_effective_request(
    snapshot: &WorkspaceSnapshot,
    parent_folder_path: &str,
    request: &RequestSpec,
) -> RequestSpec {
    let mut ancestor_metas: Vec<&CollectionMeta> = vec![&snapshot.collection];

    let trimmed_parent = parent_folder_path.trim().trim_matches('/');
    if !trimmed_parent.is_empty() {
        let mut prefix = String::new();
        for seg in trimmed_parent.split('/') {
            if seg.is_empty() {
                continue;
            }
            if !prefix.is_empty() {
                prefix.push('/');
            }
            prefix.push_str(seg);
            if let Some(folder) = snapshot.folders.iter().find(|f| f.rel_path == prefix) {
                ancestor_metas.push(&folder.meta);
            }
        }
    }

    // Walk closest-parent-first when resolving `auth: inherit`.
    let effective_auth = if request.auth.auth_type != "inherit" {
        request.auth.clone()
    } else {
        ancestor_metas
            .iter()
            .rev()
            .find(|meta| meta.auth.auth_type != "inherit")
            .map(|meta| meta.auth.clone())
            .unwrap_or(AuthConfig {
                auth_type: "none".to_string(),
                ..Default::default()
            })
    };

    // Merge active headers top-down (`collection -> parent folders -> request`); child keys win.
    let mut merged_headers: Vec<KeyValueItem> = Vec::new();
    for meta in &ancestor_metas {
        merge_active_headers(&mut merged_headers, &meta.headers);
    }
    merge_active_headers(&mut merged_headers, &request.headers);

    let mut effective = request.clone();
    effective.auth = effective_auth;
    effective.headers = merged_headers;
    effective
}

fn merge_active_headers(acc: &mut Vec<KeyValueItem>, incoming: &[KeyValueItem]) {
    for item in incoming.iter().filter(|h| h.active && !h.key.trim().is_empty()) {
        if let Some(existing) = acc
            .iter_mut()
            .find(|h| h.key.eq_ignore_ascii_case(item.key.trim()))
        {
            *existing = item.clone();
        } else {
            acc.push(item.clone());
        }
    }
}

pub fn save_collection_meta(root: &Path, meta: &CollectionMeta) -> Result<(), String> {
    write_yaml_atomic(&root.join(COLLECTION_FILE), meta)
}

pub fn create_folder(
    root: &Path,
    parent_rel_path: &str,
    name: &str,
) -> Result<FolderEntry, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Folder name cannot be empty".to_string());
    }

    let parent_dir = if parent_rel_path.trim().is_empty() {
        root.to_path_buf()
    } else {
        resolve_safe_rel_path(root, parent_rel_path)?
    };

    let base_slug = slugify_name(clean_name);
    let target_dir = next_available_dir(&parent_dir, &base_slug);
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed creating folder {}: {e}", target_dir.display()))?;

    let meta = CollectionMeta {
        name: clean_name.to_string(),
        auth: AuthConfig {
            auth_type: "inherit".to_string(),
            ..Default::default()
        },
        ..Default::default()
    };
    write_yaml_atomic(&target_dir.join(FOLDER_FILE), &meta)?;

    let rel_path = to_posix_rel_path(root, &target_dir)?;
    Ok(FolderEntry { rel_path, meta })
}

pub fn save_folder_meta(
    root: &Path,
    folder_rel_path: &str,
    meta: &CollectionMeta,
) -> Result<(), String> {
    let dir = resolve_safe_rel_path(root, folder_rel_path)?;
    if !dir.is_dir() {
        return Err(format!("Folder does not exist: {folder_rel_path}"));
    }
    write_yaml_atomic(&dir.join(FOLDER_FILE), meta)
}

pub fn rename_folder(
    root: &Path,
    folder_rel_path: &str,
    new_name: &str,
) -> Result<String, String> {
    let clean_name = new_name.trim();
    if clean_name.is_empty() {
        return Err("Folder name cannot be empty".to_string());
    }

    let old_dir = resolve_safe_rel_path(root, folder_rel_path)?;
    if !old_dir.is_dir() {
        return Err(format!("Folder does not exist: {folder_rel_path}"));
    }

    let parent_dir = old_dir
        .parent()
        .ok_or_else(|| "Cannot rename workspace root directory".to_string())?;
    let desired_slug = slugify_name(clean_name);
    let current_dir_name = old_dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");

    let final_dir = if desired_slug == current_dir_name {
        old_dir.clone()
    } else {
        let target = next_available_dir(parent_dir, &desired_slug);
        fs::rename(&old_dir, &target)
            .map_err(|e| format!("Failed renaming folder '{folder_rel_path}': {e}"))?;
        target
    };

    let folder_meta_path = final_dir.join(FOLDER_FILE);
    let mut meta = if folder_meta_path.is_file() {
        read_yaml_file::<CollectionMeta>(&folder_meta_path)?
    } else {
        CollectionMeta {
            name: clean_name.to_string(),
            auth: AuthConfig {
                auth_type: "inherit".to_string(),
                ..Default::default()
            },
            ..Default::default()
        }
    };
    meta.name = clean_name.to_string();
    write_yaml_atomic(&folder_meta_path, &meta)?;

    to_posix_rel_path(root, &final_dir)
}

pub fn delete_folder(root: &Path, folder_rel_path: &str) -> Result<(), String> {
    let dir = resolve_safe_rel_path(root, folder_rel_path)?;
    if dir == root {
        return Err("Refusing to delete workspace root directory".to_string());
    }
    if dir.is_dir() {
        fs::remove_dir_all(&dir)
            .map_err(|e| format!("Failed deleting folder '{folder_rel_path}': {e}"))?;
    }
    Ok(())
}

pub fn create_request(
    root: &Path,
    folder_rel_path: &str,
    name: &str,
    method: &str,
) -> Result<RequestEntry, String> {
    let clean_name = if name.trim().is_empty() {
        "Untitled Request"
    } else {
        name.trim()
    };

    let parent_dir = if folder_rel_path.trim().is_empty() {
        root.to_path_buf()
    } else {
        resolve_safe_rel_path(root, folder_rel_path)?
    };
    fs::create_dir_all(&parent_dir)
        .map_err(|e| format!("Failed creating parent folder {}: {e}", parent_dir.display()))?;

    let base_slug = slugify_name(clean_name);
    let file_path = next_available_yaml_file(&parent_dir, &base_slug);

    let spec = RequestSpec {
        name: clean_name.to_string(),
        method: method.trim().to_uppercase(),
        url: String::new(),
        auth: AuthConfig {
            auth_type: "inherit".to_string(),
            ..Default::default()
        },
        ..Default::default()
    };

    write_yaml_atomic(&file_path, &spec)?;
    let rel_path = to_posix_rel_path(root, &file_path)?;
    Ok(RequestEntry { rel_path, spec })
}

pub fn save_request(root: &Path, rel_path: &str, spec: &RequestSpec) -> Result<(), String> {
    let file_path = resolve_safe_rel_path(root, rel_path)?;
    if let Some(parent) = file_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating parent directory: {e}"))?;
    }
    write_yaml_atomic(&file_path, spec)
}

pub fn rename_request(
    root: &Path,
    rel_path: &str,
    new_name: &str,
) -> Result<RequestEntry, String> {
    let clean_name = new_name.trim();
    if clean_name.is_empty() {
        return Err("Request name cannot be empty".to_string());
    }

    let old_path = resolve_safe_rel_path(root, rel_path)?;
    if !old_path.is_file() {
        return Err(format!("Request file does not exist: {rel_path}"));
    }

    let mut spec = read_yaml_file::<RequestSpec>(&old_path)?;
    spec.name = clean_name.to_string();

    let parent_dir = old_path
        .parent()
        .ok_or_else(|| "Invalid request path".to_string())?;
    let desired_slug = slugify_name(clean_name);
    let current_stem = old_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");

    let final_path = if desired_slug == current_stem {
        write_yaml_atomic(&old_path, &spec)?;
        old_path
    } else {
        let target = next_available_yaml_file(parent_dir, &desired_slug);
        write_yaml_atomic(&target, &spec)?;
        fs::remove_file(&old_path)
            .map_err(|e| format!("Failed removing old file '{rel_path}': {e}"))?;
        target
    };

    let new_rel_path = to_posix_rel_path(root, &final_path)?;
    Ok(RequestEntry {
        rel_path: new_rel_path,
        spec,
    })
}

pub fn delete_request(root: &Path, rel_path: &str) -> Result<(), String> {
    let path = resolve_safe_rel_path(root, rel_path)?;
    if path.is_file() {
        fs::remove_file(&path)
            .map_err(|e| format!("Failed deleting request '{rel_path}': {e}"))?;
    }
    Ok(())
}

/// Imports a converted collection bundle into `root`. If `root` already contains requests/folders
/// and `target_subfolder` is empty, nests the imported collection inside its own slugified folder
/// so existing `collection.yaml` metadata and endpoints are never overwritten.
pub fn import_collection_bundle(
    root: &Path,
    target_subfolder: &str,
    bundle: &ImportedCollectionPayload,
) -> Result<WorkspaceSnapshot, String> {
    let existing = load_workspace(root)?;
    let workspace_is_blank = existing.folders.is_empty() && existing.requests.is_empty();

    let base_prefix = if !target_subfolder.trim().is_empty() {
        let sub_dir = resolve_safe_rel_path(root, target_subfolder)?;
        fs::create_dir_all(&sub_dir)
            .map_err(|e| format!("Failed creating {}: {e}", sub_dir.display()))?;
        to_posix_rel_path(root, &sub_dir)?
    } else if workspace_is_blank {
        save_collection_meta(root, &bundle.collection)?;
        String::new()
    } else {
        let desired = slugify_name(&bundle.collection.name);
        let nested_dir = next_available_dir(root, &desired);
        fs::create_dir_all(&nested_dir)
            .map_err(|e| format!("Failed creating {}: {e}", nested_dir.display()))?;
        let mut folder_meta = bundle.collection.clone();
        if folder_meta.auth.auth_type == "none" {
            folder_meta.auth.auth_type = "inherit".to_string();
        }
        write_yaml_atomic(&nested_dir.join(FOLDER_FILE), &folder_meta)?;
        to_posix_rel_path(root, &nested_dir)?
    };

    write_bundle_entries(root, &base_prefix, &bundle.folders, &bundle.requests)?;
    if !bundle.environments.is_empty() {
        import_environments_into_root(root, &bundle.environments, true)?;
    }
    load_workspace(root)
}

/// Exports a collection bundle as a standalone `.yaml` folder hierarchy inside `dest_root`.
pub fn export_bundle_to_yaml_dir(
    dest_root: &Path,
    bundle: &ImportedCollectionPayload,
) -> Result<(), String> {
    fs::create_dir_all(dest_root)
        .map_err(|e| format!("Failed creating export directory {}: {e}", dest_root.display()))?;
    save_collection_meta(dest_root, &bundle.collection)?;
    write_bundle_entries(dest_root, "", &bundle.folders, &bundle.requests)?;
    for env in &bundle.environments {
        if !env.name.trim().is_empty() {
            save_environment_file(
                dest_root,
                None,
                &EnvironmentFile {
                    name: env.name.trim().to_string(),
                    variables: env.variables.clone(),
                },
            )?;
        }
    }
    Ok(())
}

/// Creates a new standalone collection workspace directory inside `collections_parent` (with
/// automatic `-2`, `-3` collision suffixing) and writes the full `.yaml` hierarchy to disk.
pub fn create_local_collection_workspace(
    collections_parent: &Path,
    bundle: &ImportedCollectionPayload,
) -> Result<WorkspaceSnapshot, String> {
    fs::create_dir_all(collections_parent).map_err(|e| {
        format!(
            "Failed creating local collections directory {}: {e}",
            collections_parent.display()
        )
    })?;

    let raw_slug = slugify_name(&bundle.collection.name);
    let base_slug = if raw_slug == "request"
        && !bundle.collection.name.trim().eq_ignore_ascii_case("request")
    {
        "imported-collection".to_string()
    } else {
        raw_slug
    };

    let target_dir = next_available_dir(collections_parent, &base_slug);
    export_bundle_to_yaml_dir(&target_dir, bundle)?;
    if !bundle.environments.is_empty() {
        import_environments_into_root(&target_dir, &bundle.environments, false)?;
    }

    let mut snapshot = load_workspace(&target_dir)?;
    snapshot.is_local_collection = true;
    Ok(snapshot)
}

fn write_bundle_entries(
    root: &Path,
    prefix: &str,
    folders: &[FolderEntry],
    requests: &[RequestEntry],
) -> Result<(), String> {
    for folder in folders {
        let rel = if prefix.is_empty() {
            folder.rel_path.clone()
        } else {
            format!("{prefix}/{}", folder.rel_path)
        };
        let dir = resolve_safe_rel_path(root, &rel)?;
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Failed creating folder {}: {e}", dir.display()))?;
        write_yaml_atomic(&dir.join(FOLDER_FILE), &folder.meta)?;
    }

    for req in requests {
        let rel = if prefix.is_empty() {
            req.rel_path.clone()
        } else {
            format!("{prefix}/{}", req.rel_path)
        };
        let desired_path = resolve_safe_rel_path(root, &rel)?;
        if let Some(parent) = desired_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating parent folder {}: {e}", parent.display()))?;
        }
        let final_path = if desired_path.exists() {
            let stem = desired_path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("request");
            next_available_yaml_file(desired_path.parent().unwrap_or(root), stem)
        } else {
            desired_path
        };
        write_yaml_atomic(&final_path, &req.spec)?;
    }

    Ok(())
}

/// Rejects absolute paths or `..` traversal segments so IPC callers stay strictly inside `root`.
pub fn resolve_safe_rel_path(root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let trimmed = rel_path.trim().trim_start_matches('/');
    if trimmed.is_empty() {
        return Err("Relative path cannot be empty".to_string());
    }

    let candidate = Path::new(trimmed);
    let mut resolved = root.to_path_buf();

    for comp in candidate.components() {
        match comp {
            Component::Normal(part) => {
                let s = part.to_string_lossy();
                if s.starts_with('.') && s != FOLDER_FILE {
                    return Err(format!("Hidden path segment not allowed: {s}"));
                }
                resolved.push(part);
            }
            _ => {
                return Err(format!("Unsafe relative path rejected: {rel_path}"));
            }
        }
    }

    Ok(resolved)
}

fn to_posix_rel_path(root: &Path, target: &Path) -> Result<String, String> {
    let stripped = target
        .strip_prefix(root)
        .map_err(|_| format!("Path {} is outside workspace {}", target.display(), root.display()))?;
    let parts: Vec<String> = stripped
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();
    Ok(parts.join("/"))
}

fn parent_posix_dir(rel_path: &str) -> &str {
    match rel_path.rfind('/') {
        Some(idx) => &rel_path[..idx],
        None => "",
    }
}

fn file_basename(rel_path: &str) -> &str {
    match rel_path.rfind('/') {
        Some(idx) => &rel_path[idx + 1..],
        None => rel_path,
    }
}

fn is_yaml_filename(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.ends_with(".yaml") || lower.ends_with(".yml")
}

fn looks_like_request_yaml(raw: &str) -> bool {
    raw.lines().any(|line| {
        let trimmed = line.trim_start();
        trimmed.starts_with("method:") || trimmed.starts_with("\"method\":")
    })
}

fn slugify_name(name: &str) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;

    for ch in name.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == ' ' || ch == '-' || ch == '_' || ch == '/') && !prev_dash && !slug.is_empty()
        {
            slug.push('-');
            prev_dash = true;
        }
    }

    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() || trimmed == "collection" || trimmed == "_folder" {
        "request".to_string()
    } else {
        trimmed
    }
}

fn next_available_dir(parent: &Path, slug: &str) -> PathBuf {
    let first = parent.join(slug);
    if !first.exists() {
        return first;
    }
    let mut counter = 2usize;
    loop {
        let candidate = parent.join(format!("{slug}-{counter}"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn next_available_yaml_file(parent: &Path, slug: &str) -> PathBuf {
    let first = parent.join(format!("{slug}.yaml"));
    if !first.exists() {
        return first;
    }
    let mut counter = 2usize;
    loop {
        let candidate = parent.join(format!("{slug}-{counter}.yaml"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn read_yaml_file<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    serde_yaml::from_str(&raw).map_err(|e| format!("Failed parsing {}: {e}", path.display()))
}

fn write_yaml_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let tmp = path.with_extension("yaml.tmp");
    let yaml = serde_yaml::to_string(value)
        .map_err(|e| format!("Failed serializing {}: {e}", path.display()))?;
    fs::write(&tmp, yaml).map_err(|e| format!("Failed writing {}: {e}", tmp.display()))?;
    fs::rename(&tmp, path).map_err(|e| format!("Failed finalizing {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn make_temp_workspace(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("courier_ws_{label}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn initializes_empty_folder_and_performs_folder_and_request_crud() {
        let root = make_temp_workspace("crud");

        let initial = load_workspace(&root).unwrap();
        assert!(root.join("collection.yaml").is_file());
        assert!(initial.folders.is_empty());
        assert!(initial.requests.is_empty());

        let folder = create_folder(&root, "", "Curations V6").unwrap();
        assert_eq!(folder.rel_path, "curations-v6");
        assert!(root.join("curations-v6/_folder.yaml").is_file());

        let created_req = create_request(&root, "curations-v6", "Discover Spots", "GET").unwrap();
        assert_eq!(created_req.rel_path, "curations-v6/discover-spots.yaml");
        assert_eq!(created_req.spec.auth.auth_type, "inherit");

        let mut edited = created_req.spec.clone();
        edited.url = "<<url_listener>>/api/curations/v6/discover".into();
        save_request(&root, &created_req.rel_path, &edited).unwrap();

        let renamed = rename_request(&root, &created_req.rel_path, "Discover Feed").unwrap();
        assert_eq!(renamed.rel_path, "curations-v6/discover-feed.yaml");
        assert!(!root.join("curations-v6/discover-spots.yaml").exists());

        let reloaded = load_workspace(&root).unwrap();
        assert_eq!(reloaded.folders.len(), 1);
        assert_eq!(reloaded.requests.len(), 1);
        assert_eq!(reloaded.requests[0].spec.name, "Discover Feed");
        assert_eq!(
            reloaded.requests[0].spec.url,
            "<<url_listener>>/api/curations/v6/discover"
        );

        delete_request(&root, &renamed.rel_path).unwrap();
        delete_folder(&root, "curations-v6").unwrap();
        let after_delete = load_workspace(&root).unwrap();
        assert!(after_delete.folders.is_empty());
        assert!(after_delete.requests.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_parent_auth_inheritance_and_header_overrides() {
        let root = make_temp_workspace("inherit");

        save_collection_meta(
            &root,
            &CollectionMeta {
                name: "Podeo API".into(),
                auth: AuthConfig {
                    auth_type: "bearer".into(),
                    token: "collection-jwt".into(),
                    ..Default::default()
                },
                headers: vec![
                    KeyValueItem {
                        key: "fa-lang".into(),
                        value: "en".into(),
                        active: true,
                        description: String::new(),
                    },
                    KeyValueItem {
                        key: "x-trace".into(),
                        value: "root".into(),
                        active: true,
                        description: String::new(),
                    },
                ],
                ..Default::default()
            },
        )
        .unwrap();

        create_folder(&root, "", "curations").unwrap();
        save_folder_meta(
            &root,
            "curations",
            &CollectionMeta {
                name: "Curations".into(),
                auth: AuthConfig {
                    auth_type: "inherit".into(),
                    ..Default::default()
                },
                headers: vec![
                    KeyValueItem {
                        key: "fa-lang".into(),
                        value: "ar".into(),
                        active: true,
                        description: String::new(),
                    },
                    KeyValueItem {
                        key: "x-folder".into(),
                        value: "v6".into(),
                        active: true,
                        description: String::new(),
                    },
                ],
                ..Default::default()
            },
        )
        .unwrap();

        let snapshot = load_workspace(&root).unwrap();
        let req = RequestSpec {
            name: "Discover".into(),
            method: "GET".into(),
            url: "https://api.example.com/discover".into(),
            auth: AuthConfig {
                auth_type: "inherit".into(),
                ..Default::default()
            },
            headers: vec![KeyValueItem {
                key: "X-Trace".into(),
                value: "request-override".into(),
                active: true,
                description: String::new(),
            }],
            ..Default::default()
        };

        let resolved = resolve_effective_request(&snapshot, "curations", &req);
        assert_eq!(resolved.auth.auth_type, "bearer");
        assert_eq!(resolved.auth.token, "collection-jwt");
        assert_eq!(resolved.headers.len(), 3);
        assert_eq!(
            resolved.headers.iter().find(|h| h.key == "fa-lang").unwrap().value,
            "ar"
        );
        assert_eq!(
            resolved
                .headers
                .iter()
                .find(|h| h.key.eq_ignore_ascii_case("x-trace"))
                .unwrap()
                .value,
            "request-override"
        );
        assert_eq!(
            resolved.headers.iter().find(|h| h.key == "x-folder").unwrap().value,
            "v6"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_path_traversal_outside_workspace() {
        let root = make_temp_workspace("security");
        assert!(resolve_safe_rel_path(&root, "../etc/passwd").is_err());
        assert!(resolve_safe_rel_path(&root, "curations/../../secret.yaml").is_err());
        assert!(resolve_safe_rel_path(&root, ".git/config").is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn imports_bundle_cleanly_into_empty_and_populated_workspaces() {
        let root = make_temp_workspace("import");
        let bundle = ImportedCollectionPayload {
            collection: CollectionMeta {
                name: "Discover - V6".into(),
                description: "Imported docs".into(),
                ..Default::default()
            },
            folders: Vec::new(),
            requests: vec![RequestEntry {
                rel_path: "discover.yaml".into(),
                spec: RequestSpec {
                    name: "Discover".into(),
                    method: "GET".into(),
                    url: "<<url_listener>>/api/curations/v6/discover".into(),
                    ..Default::default()
                },
            }],
            environments: Vec::new(),
        };

        // First import into empty workspace populates root `collection.yaml` + `discover.yaml`.
        let first = import_collection_bundle(&root, "", &bundle).unwrap();
        assert_eq!(first.collection.name, "Discover - V6");
        assert_eq!(first.requests.len(), 1);
        assert_eq!(first.requests[0].rel_path, "discover.yaml");

        // Second import into non-empty workspace nests inside `discover-v6/` without clobbering root.
        let second = import_collection_bundle(&root, "", &bundle).unwrap();
        assert_eq!(second.folders.len(), 1);
        assert_eq!(second.folders[0].rel_path, "discover-v6");
        assert_eq!(second.requests.len(), 2);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn creates_isolated_local_collection_workspaces_with_collision_suffixes() {
        use crate::models::ImportedEnvironmentPayload;

        let collections_parent = make_temp_workspace("local_collections");
        let mut env_vars = BTreeMap::new();
        env_vars.insert("baseUrl".into(), "https://api.example.com".into());
        let mut secret_vars = BTreeMap::new();
        secret_vars.insert("apiKey".into(), "sk_test_123".into());

        let bundle = ImportedCollectionPayload {
            collection: CollectionMeta {
                name: "Payments API".into(),
                ..Default::default()
            },
            folders: Vec::new(),
            requests: vec![RequestEntry {
                rel_path: "charge.yaml".into(),
                spec: RequestSpec {
                    name: "Create Charge".into(),
                    method: "POST".into(),
                    url: "{{baseUrl}}/v1/charges".into(),
                    ..Default::default()
                },
            }],
            environments: vec![ImportedEnvironmentPayload {
                name: "Payments API".into(),
                variables: env_vars,
                secrets: secret_vars,
            }],
        };

        let first = create_local_collection_workspace(&collections_parent, &bundle).unwrap();
        assert!(first.is_local_collection);
        assert!(first.root_path.ends_with("payments-api"));
        assert_eq!(first.collection.name, "Payments API");
        assert_eq!(first.requests.len(), 1);
        assert_eq!(first.environments.len(), 1);
        assert_eq!(
            first.environments[0].variables.get("baseUrl").map(String::as_str),
            Some("https://api.example.com")
        );
        let resolved_bundle =
            crate::variables::build_environment_bundle(Path::new(&first.root_path), Some("Payments API"))
                .unwrap();
        assert_eq!(
            resolved_bundle.resolved_variables.get("apiKey").map(|v| v.value.as_str()),
            Some("sk_test_123")
        );

        let second = create_local_collection_workspace(&collections_parent, &bundle).unwrap();
        assert!(second.is_local_collection);
        assert!(second.root_path.ends_with("payments-api-2"));

        let _ = fs::remove_dir_all(&collections_parent);
    }
}
