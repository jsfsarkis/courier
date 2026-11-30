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
    root_path: "/tmp/podeo-api",
    is_scratchpad: false,
    collection: {
      name: "Podeo API",
      description: "",
      auth: {
        ...createDefaultAuthConfig("bearer"),
        token: "root-jwt",
      },
      headers: [
        { key: "fa-lang", value: "en", active: true, description: "" },
        { key: "x-client", value: "ios", active: true, description: "" },
      ],
      order: [],
    },
    folders: [
      {
        rel_path: "curations",
        meta: {
          name: "Curations",
          description: "",
          auth: createDefaultAuthConfig("inherit"),
          headers: [{ key: "fa-lang", value: "ar", active: true, description: "" }],
          order: [],
        },
      },
    ],
    requests: [],
    environments: [],
    dotenv_variables: {},
  };

  it("resolves inherited auth from closest non-inherit parent and flags overridden headers", () => {
    const preview = resolveInheritedContext(snapshot, "curations", [
      { key: "X-Client", value: "web", active: true, description: "" },
    ]);

    expect(preview).not.toBeNull();
    expect(preview?.inheritedAuth.sourceName).toBe("Collection (Podeo API)");
    expect(preview?.inheritedAuth.auth.type).toBe("bearer");
    expect(preview?.inheritedHeaders).toEqual([
      {
        key: "fa-lang",
        value: "ar",
        sourceName: "Folder (Curations)",
        overriddenByRequest: false,
      },
      {
        key: "x-client",
        value: "ios",
        sourceName: "Collection (Podeo API)",
        overriddenByRequest: true,
      },
    ]);
  });

  it("extracts parent folder path and computes Clean-Git dirty tab status", () => {
    expect(parentFolderFromRelPath("curations/v6/discover.yaml")).toBe("curations/v6");
    expect(parentFolderFromRelPath("discover.yaml")).toBe("");
    expect(parentFolderFromRelPath(null)).toBe("");

    const saved = createDefaultRequestSpec({ url: "https://example.com" });
    const cleanClone = createDefaultRequestSpec({ url: "https://example.com" });
    const modified = createDefaultRequestSpec({ url: "https://example.com/v2" });

    expect(areRequestSpecsEqual(saved, cleanClone)).toBe(true);
    expect(
      isTabDirty(
        { id: "1", relPath: "discover.yaml", savedSpec: saved, spec: cleanClone },
        true,
      ),
    ).toBe(false);
    expect(
      isTabDirty(
        { id: "1", relPath: "discover.yaml", savedSpec: saved, spec: modified },
        true,
      ),
    ).toBe(true);
  });
});
