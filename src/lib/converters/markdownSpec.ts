import type { InheritedContextPreview } from "../inheritance";
import { buildDisplayUrl } from "../urlSync";
import type {
  AuthConfig,
  KeyValueItem,
  RequestSpec,
  WorkspaceSnapshot,
} from "../../types";

function escapeMdCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function renderKeyValueMarkdownTable(
  title: string,
  items: KeyValueItem[],
): string {
  const nonEmpty = items.filter((i) => i.key.trim().length > 0);
  if (nonEmpty.length === 0) {
    return "";
  }

  const lines = [
    `#### ${title}`,
    "| Name | Example / Value | Required | Description |",
    "| :--- | :--- | :--- | :--- |",
  ];

  for (const item of nonEmpty) {
    lines.push(
      `| \`${escapeMdCell(item.key.trim())}\` | \`${escapeMdCell(item.value)}\` | ${
        item.active ? "Yes" : "Optional"
      } | ${escapeMdCell(item.description || "—")} |`,
    );
  }
  return lines.join("\n");
}

function describeAuth(
  auth: AuthConfig,
  inheritedContext?: InheritedContextPreview | null,
): string {
  const effective =
    auth.type === "inherit" && inheritedContext
      ? inheritedContext.inheritedAuth.auth
      : auth;

  switch (effective.type) {
    case "bearer":
      return "`Authorization: Bearer <token>`";
    case "basic":
      return "`Authorization: Basic <base64(username:password)>`";
    case "api_key":
      return `API Key \`${effective.key_name || "X-API-Key"}\` in ${
        effective.add_to === "query" ? "query string" : "header"
      }`;
    default:
      return "None";
  }
}

/**
 * Generates a token-lean, structured Markdown API specification for AI coding agents,
 * pull requests, and frontend/backend handoff docs.
 */
export function requestToMarkdownSpec(
  spec: RequestSpec,
  inheritedContext?: InheritedContextPreview | null,
): string {
  const sections: string[] = [];
  const fullUrl = buildDisplayUrl(spec.url, spec.query_params);

  sections.push(`## ${spec.name}`);
  sections.push(`\`\`\`http\n${spec.method.toUpperCase()} ${fullUrl}\n\`\`\``);

  if (spec.description.trim()) {
    sections.push(spec.description.trim());
  }

  const authSummary = describeAuth(spec.auth, inheritedContext);
  if (authSummary !== "None") {
    sections.push(`**Auth:** ${authSummary}`);
  }

  const pathTable = renderKeyValueMarkdownTable("Path Parameters", spec.path_params);
  if (pathTable) sections.push(pathTable);

  const queryTable = renderKeyValueMarkdownTable("Query Parameters", spec.query_params);
  if (queryTable) sections.push(queryTable);

  const combinedHeaders: KeyValueItem[] = [
    ...(inheritedContext?.inheritedHeaders
      .filter((h) => !h.overriddenByRequest)
      .map((h) => ({
        key: h.key,
        value: h.value,
        active: true,
        description: `Inherited from ${h.sourceName}`,
      })) ?? []),
    ...spec.headers,
  ];
  const headersTable = renderKeyValueMarkdownTable("Headers", combinedHeaders);
  if (headersTable) sections.push(headersTable);

  if (spec.body.mode === "json" && spec.body.content.trim()) {
    sections.push(`#### Request Body (\`application/json\`)\n\`\`\`json\n${spec.body.content.trim()}\n\`\`\``);
  } else if (spec.body.mode === "raw" && spec.body.content.trim()) {
    sections.push(`#### Request Body\n\`\`\`text\n${spec.body.content.trim()}\n\`\`\``);
  } else if (spec.body.mode === "urlencoded" && spec.body.form_fields.length > 0) {
    const formTable = renderKeyValueMarkdownTable(
      "Form URL-Encoded Fields",
      spec.body.form_fields,
    );
    if (formTable) sections.push(formTable);
  } else if (spec.body.mode === "multipart" && spec.body.multipart_fields.length > 0) {
    const lines = [
      "#### Multipart Form Fields",
      "| Field | Kind | Example / Path | Description |",
      "| :--- | :--- | :--- | :--- |",
    ];
    for (const f of spec.body.multipart_fields) {
      if (!f.key.trim()) continue;
      lines.push(
        `| \`${escapeMdCell(f.key)}\` | ${f.field_type} | \`${escapeMdCell(f.value)}\` | ${escapeMdCell(
          f.description || "—",
        )} |`,
      );
    }
    sections.push(lines.join("\n"));
  }

  if (spec.examples.length > 0) {
    const exParts: string[] = ["### Response Examples"];
    for (const ex of spec.examples) {
      exParts.push(
        `#### ${ex.name} (\`${ex.status}${ex.status_text ? ` ${ex.status_text}` : ""}\`)`,
      );

      const overrideNotes: string[] = [];
      for (const h of ex.request_overrides.headers) {
        overrideNotes.push(`Header \`${h.key}: ${h.value}\``);
      }
      for (const q of ex.request_overrides.query_params) {
        overrideNotes.push(`Query \`${q.key}=${q.value}\``);
      }
      if (overrideNotes.length > 0) {
        exParts.push(`*Request overrides:* ${overrideNotes.join(", ")}`);
      }

      if (ex.body.trim()) {
        const trimmed = ex.body.trim();
        const lang =
          trimmed.startsWith("{") || trimmed.startsWith("[") ? "json" : "text";
        exParts.push(`\`\`\`${lang}\n${trimmed}\n\`\`\``);
      }
    }
    sections.push(exParts.join("\n\n"));
  }

  return sections.join("\n\n");
}

export function workspaceToMarkdownSpec(snapshot: WorkspaceSnapshot): string {
  const parts: string[] = [`# ${snapshot.collection.name}`];
  if (snapshot.collection.description.trim()) {
    parts.push(snapshot.collection.description.trim());
  }

  for (const r of snapshot.requests) {
    parts.push("---");
    parts.push(requestToMarkdownSpec(r.spec, null));
  }

  return parts.join("\n\n");
}
