import type { ImportedEnvironment } from "../../types";

function coerceStringValue(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return "";
}

/**
 * Splits a Postman `variable` / `values` array into committed `variables` and gitignored `secrets`
 * (`type: "secret"`), skipping disabled rows.
 */
export function extractPostmanVariables(rawList: unknown): {
  variables: Record<string, string>;
  secrets: Record<string, string>;
} {
  const variables: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  if (!Array.isArray(rawList)) {
    return { variables, secrets };
  }

  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (item.disabled === true || item.enabled === false) continue;

    const key = typeof item.key === "string" ? item.key.trim() : "";
    if (!key) continue;

    const rawVal =
      item.value !== undefined && item.value !== ""
        ? item.value
        : item.current_value !== undefined && item.current_value !== ""
          ? item.current_value
          : item.initial_value !== undefined
            ? item.initial_value
            : item.value;
    const value = coerceStringValue(rawVal);
    const isSecret =
      typeof item.type === "string" && item.type.trim().toLowerCase() === "secret";

    if (isSecret) {
      secrets[key] = value;
    } else {
      variables[key] = value;
    }
  }

  return { variables, secrets };
}

/**
 * Splits a Hoppscotch `variables` array (`v1` `{ key, value }` or `v2` `{ key, initialValue, currentValue, secret }`)
 * into committed `variables` and gitignored `secrets`.
 */
export function extractHoppscotchVariables(rawList: unknown): {
  variables: Record<string, string>;
  secrets: Record<string, string>;
} {
  const variables: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  if (!Array.isArray(rawList)) {
    return { variables, secrets };
  }

  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (item.active === false) continue;

    const key = typeof item.key === "string" ? item.key.trim() : "";
    if (!key) continue;

    const candidates = [item.currentValue, item.value, item.initialValue];
    const nonEmpty = candidates.find(
      (c) => (typeof c === "string" && c.length > 0) || typeof c === "number" || typeof c === "boolean",
    );
    const value = coerceStringValue(nonEmpty ?? candidates.find((c) => c !== undefined));

    if (item.secret === true) {
      secrets[key] = value;
    } else {
      variables[key] = value;
    }
  }

  return { variables, secrets };
}

function isPostmanEnvNode(obj: Record<string, unknown>): boolean {
  const scope =
    typeof obj._postman_variable_scope === "string"
      ? obj._postman_variable_scope.toLowerCase()
      : "";
  if (scope === "environment" || scope === "globals") {
    return true;
  }
  return (
    Array.isArray(obj.values) &&
    !("item" in obj) &&
    !("requests" in obj) &&
    !("folders" in obj)
  );
}

function isHoppscotchEnvNode(obj: Record<string, unknown>): boolean {
  return (
    Array.isArray(obj.variables) &&
    !("requests" in obj) &&
    !("folders" in obj) &&
    !("item" in obj)
  );
}

function convertSingleEnvNode(
  obj: Record<string, unknown>,
  fallbackName: string,
): ImportedEnvironment | null {
  const rawName = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : fallbackName;

  if (isPostmanEnvNode(obj)) {
    const { variables, secrets } = extractPostmanVariables(obj.values);
    return { name: rawName, variables, secrets };
  }

  if (isHoppscotchEnvNode(obj)) {
    const { variables, secrets } = extractHoppscotchVariables(obj.variables);
    return { name: rawName, variables, secrets };
  }

  return null;
}

/**
 * Auto-detects whether a JSON string is an Environment export, Postman Collection, or Hoppscotch Collection.
 */
export function detectJsonImportKind(
  rawJson: string,
): "environment" | "postman" | "hoppscotch" | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (Array.isArray(parsed)) {
      const firstObj = parsed.find(
        (x): x is Record<string, unknown> => Boolean(x && typeof x === "object"),
      );
      if (!firstObj) return null;
      if (isPostmanEnvNode(firstObj) || isHoppscotchEnvNode(firstObj)) {
        return "environment";
      }
      return "hoppscotch";
    }

    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if (isPostmanEnvNode(obj) || isHoppscotchEnvNode(obj)) {
        return "environment";
      }
      if ("info" in obj && "item" in obj) {
        return "postman";
      }
      return "hoppscotch";
    }
  } catch {
    // Ignore incomplete JSON while the user is typing.
  }
  return null;
}

/**
 * Parses Postman (`*.postman_environment.json` / `*.postman_globals.json`) and Hoppscotch
 * environment JSON exports (single object or array of environments).
 */
export function parseEnvironmentJson(rawJson: string): ImportedEnvironment[] {
  const parsed: unknown = JSON.parse(rawJson);

  if (Array.isArray(parsed)) {
    const envs: ImportedEnvironment[] = [];
    parsed.forEach((item, idx) => {
      if (item && typeof item === "object") {
        const converted = convertSingleEnvNode(
          item as Record<string, unknown>,
          `Environment ${idx + 1}`,
        );
        if (converted) {
          envs.push(converted);
        }
      }
    });
    if (envs.length === 0) {
      throw new Error("No valid Postman or Hoppscotch environments found in JSON array.");
    }
    return envs;
  }

  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const single = convertSingleEnvNode(obj, "Imported Environment");
    if (single) {
      return [single];
    }

    // Fallback if user selected a Postman Collection JSON that contains top-level `variable` entries.
    if ("info" in obj && Array.isArray(obj.variable)) {
      const info = (obj.info as Record<string, unknown> | undefined) ?? {};
      const colName =
        typeof info.name === "string" && info.name.trim()
          ? info.name.trim()
          : "Collection";
      const { variables, secrets } = extractPostmanVariables(obj.variable);
      if (Object.keys(variables).length > 0 || Object.keys(secrets).length > 0) {
        return [{ name: colName, variables, secrets }];
      }
    }
  }

  throw new Error(
    "Unrecognized environment JSON. Expected a Postman environment (`values`) or Hoppscotch environment (`variables`).",
  );
}
