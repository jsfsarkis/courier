import { describe, expect, it } from "vitest";
import {
  areRequestSpecsEqual,
  isTabDirty,
  parentFolderFromRelPath,
  resolveInheritedContext,
} from "./inheritance";
import {
  createDefaultAuthConfig,
  createDefaultRequestSpec,
  type WorkspaceSnapshot,
} from "../types";

describe("inheritance helpers", () => {
  const snapshot: WorkspaceSnapshot = {
    root_path: "/tmp/acme-api",
    is_scratchpad: false,
    collection: {
      name: "Acme API",
      description: "",
      auth: {
        ...createDefaultAuthConfig("bearer"),
        token: "root-jwt",
      },
      headers: [
        { key: "x-locale", value: "en", active: true, description: "" },
        { key: "x-client", value: "ios", active: true, description: "" },
      ],
      order: [],
    },
    folders: [
      {
        rel_path: "users",
        meta: {
          name: "Users",
          description: "",
          auth: createDefaultAuthConfig("inherit"),
          headers: [{ key: "x-locale", value: "fr", active: true, description: "" }],
          order: [],
        },
      },
    ],
    requests: [],
    environments: [],
    dotenv_variables: {},
  };

  it("resolves inherited auth from closest non-inherit parent and flags overridden headers", () => {
    const preview = resolveInheritedContext(snapshot, "users", [
      { key: "X-Client", value: "web", active: true, description: "" },
    ]);

    expect(preview).not.toBeNull();
    expect(preview?.inheritedAuth.sourceName).toBe("Collection (Acme API)");
    expect(preview?.inheritedAuth.auth.type).toBe("bearer");
    expect(preview?.inheritedHeaders).toEqual([
      {
        key: "x-locale",
        value: "fr",
        sourceName: "Folder (Users)",
        overriddenByRequest: false,
      },
      {
        key: "x-client",
        value: "ios",
        sourceName: "Collection (Acme API)",
        overriddenByRequest: true,
      },
    ]);
  });

  it("extracts parent folder path and computes Clean-Git dirty tab status", () => {
    expect(parentFolderFromRelPath("users/v2/list-users.yaml")).toBe("users/v2");
    expect(parentFolderFromRelPath("list-users.yaml")).toBe("");
    expect(parentFolderFromRelPath(null)).toBe("");

    const saved = createDefaultRequestSpec({ url: "https://example.com" });
    const cleanClone = createDefaultRequestSpec({ url: "https://example.com" });
    const modified = createDefaultRequestSpec({ url: "https://example.com/v2" });

    expect(areRequestSpecsEqual(saved, cleanClone)).toBe(true);
    expect(
      isTabDirty(
        { id: "1", relPath: "list-users.yaml", savedSpec: saved, spec: cleanClone },
        true,
      ),
    ).toBe(false);
    expect(
      isTabDirty(
        { id: "1", relPath: "list-users.yaml", savedSpec: saved, spec: modified },
        true,
      ),
    ).toBe(true);
  });
});
