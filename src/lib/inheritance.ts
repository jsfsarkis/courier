import type {
  AuthConfig,
  CollectionMeta,
  KeyValueItem,
  OpenTab,
  RequestSpec,
  WorkspaceSnapshot,
} from "../types";

export interface InheritedHeaderPreview {
  key: string;
  value: string;
  sourceName: string;
  overriddenByRequest: boolean;
}

export interface InheritedContextPreview {
  inheritedAuth: {
    sourceName: string;
    auth: AuthConfig;
  };
  inheritedHeaders: InheritedHeaderPreview[];
}

export function parentFolderFromRelPath(relPath: string | null): string {
  if (!relPath) {
    return "";
  }
  const idx = relPath.lastIndexOf("/");
  return idx >= 0 ? relPath.slice(0, idx) : "";
}

export function areRequestSpecsEqual(a: RequestSpec, b: RequestSpec): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isTabDirty(tab: OpenTab, isTeamWorkspace: boolean): boolean {
  if (!isTeamWorkspace) {
    return false;
  }
  if (tab.relPath === null || tab.savedSpec === null) {
    // Ad-hoc tab inside a Team Workspace has not been written to a `.yaml` file yet.
    return true;
  }
  return !areRequestSpecsEqual(tab.spec, tab.savedSpec);
}

/**
 * Computes the effective inherited Auth and parent Headers along `collection.yaml -> _folder.yaml`
 * so the Request UI can display transparent read-only inheritance previews.
 */
export function resolveInheritedContext(
  snapshot: WorkspaceSnapshot | null,
  parentFolderPath: string,
  requestHeaders: KeyValueItem[],
): InheritedContextPreview | null {
  if (!snapshot) {
    return null;
  }

  const chain: { label: string; meta: CollectionMeta }[] = [
    {
      label: `Collection (${snapshot.collection.name})`,
      meta: snapshot.collection,
    },
  ];

  const trimmed = parentFolderPath.trim().replace(/^\/+|\/+$/g, "");
  if (trimmed.length > 0) {
    let prefix = "";
    for (const seg of trimmed.split("/")) {
      if (!seg) continue;
      prefix = prefix ? `${prefix}/${seg}` : seg;
      const folder = snapshot.folders.find((f) => f.rel_path === prefix);
      if (folder) {
        chain.push({
          label: `Folder (${folder.meta.name})`,
          meta: folder.meta,
        });
      }
    }
  }

  let resolvedAuth: { sourceName: string; auth: AuthConfig } = {
    sourceName: chain[0].label,
    auth: {
      ...chain[0].meta.auth,
      type: chain[0].meta.auth.type === "inherit" ? "none" : chain[0].meta.auth.type,
    },
  };

  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const candidate = chain[i];
    if (candidate.meta.auth.type !== "inherit") {
      resolvedAuth = {
        sourceName: candidate.label,
        auth: candidate.meta.auth,
      };
      break;
    }
  }

  const activeRequestHeaderKeys = new Set(
    requestHeaders
      .filter((h) => h.active && h.key.trim().length > 0)
      .map((h) => h.key.trim().toLowerCase()),
  );

  const mergedParentHeaders: { key: string; value: string; sourceName: string }[] = [];
  for (const node of chain) {
    for (const h of node.meta.headers) {
      if (!h.active || !h.key.trim()) {
        continue;
      }
      const lower = h.key.trim().toLowerCase();
      const idx = mergedParentHeaders.findIndex(
        (existing) => existing.key.trim().toLowerCase() === lower,
      );
      const entry = {
        key: h.key,
        value: h.value,
        sourceName: node.label,
      };
      if (idx >= 0) {
        mergedParentHeaders[idx] = entry;
      } else {
        mergedParentHeaders.push(entry);
      }
    }
  }

  return {
    inheritedAuth: resolvedAuth,
    inheritedHeaders: mergedParentHeaders.map((h) => ({
      ...h,
      overriddenByRequest: activeRequestHeaderKeys.has(h.key.trim().toLowerCase()),
    })),
  };
}
