import { describe, expect, it } from "vitest";
import { isCurlCommand, parseCurlCommand, toCurlCommand } from "./curl";
import { detectJsonImportKind, parseEnvironmentJson } from "./environments";
import { exportToHoppscotchJson, parseHoppscotchJson } from "./hoppscotch";
import { requestToMarkdownSpec } from "./markdownSpec";
import { parsePostmanJson } from "./postman";

describe("Phase 4 spec converters", () => {
  it("imports Hoppscotch Discover - V6.json with headers, <<var>> syntax, docs, and all 5 saved examples", () => {
    const discoverV6Fixture = `{
      "v": 11,
      "name": "Discover - V6",
      "description": "Curated v6 home discovery feed endpoints.",
      "auth": { "authType": "none", "authActive": true },
      "headers": [],
      "folders": [],
      "requests": [
        {
          "v": "17",
          "name": "Discover",
          "method": "GET",
          "endpoint": "<<url_listener>>/api/curations/v6/discover",
          "description": "Paginated list of CMS spots (\`v5_spots\`), each filled with v6 objects.",
          "auth": { "authType": "inherit", "authActive": true },
          "params": [
            {
              "key": "page",
              "value": "1",
              "active": true,
              "description": "Optional. 1-based page of spots."
            }
          ],
          "headers": [
            {
              "key": "fa-token",
              "value": "<<fa_token>>",
              "active": true,
              "description": "Listener or guest JWT token"
            },
            {
              "key": "fa-lang",
              "value": "ar",
              "active": true,
              "description": "Preferred content language"
            }
          ],
          "body": { "contentType": null, "body": null },
          "requestVariables": [],
          "responses": {
            "200 Guest": {
              "name": "200 Guest",
              "status": "OK",
              "code": 200,
              "headers": [{ "key": "content-type", "value": "application/json; charset=utf-8" }],
              "body": "{\\"status\\":1,\\"role\\":\\"guest\\"}",
              "originalRequest": {
                "endpoint": "<<url_listener>>/api/curations/v6/discover",
                "params": [{ "key": "page", "value": "1", "active": true }],
                "headers": [
                  { "key": "fa-token", "value": "<<fa_guest_token>>", "active": true },
                  { "key": "fa-lang", "value": "ar", "active": true }
                ],
                "body": { "contentType": null, "body": null }
              }
            },
            "200 Listener": {
              "name": "200 Listener",
              "status": "OK",
              "code": 200,
              "headers": [{ "key": "content-type", "value": "application/json" }],
              "body": "{\\"status\\":1,\\"role\\":\\"listener\\"}",
              "originalRequest": {
                "params": [{ "key": "page", "value": "1", "active": true }],
                "headers": [
                  { "key": "fa-token", "value": "<<fa_token>>", "active": true },
                  { "key": "fa-lang", "value": "ar", "active": true }
                ]
              }
            },
            "401": {
              "name": "401",
              "status": "Unauthorized",
              "code": 401,
              "headers": [],
              "body": "{\\"status\\":0,\\"error\\":\\"Unauthorized\\"}"
            },
            "200 Past Last Page": {
              "name": "200 Past Last Page",
              "status": "OK",
              "code": 200,
              "headers": [],
              "body": "{\\"status\\":1,\\"data\\":{\\"spots\\":[]}}",
              "originalRequest": {
                "params": [{ "key": "page", "value": "999", "active": true }],
                "headers": [
                  { "key": "fa-token", "value": "<<fa_token>>", "active": true },
                  { "key": "fa-lang", "value": "ar", "active": true }
                ]
              }
            },
            "500": {
              "name": "500",
              "status": "Internal Server Error",
              "code": 500,
              "headers": [],
              "body": "{\\"status\\":0,\\"error\\":\\"Internal error\\"}"
            }
          }
        }
      ]
    }`;

    const bundle = parseHoppscotchJson(discoverV6Fixture);
    expect(bundle.collection.name).toBe("Discover - V6");
    expect(bundle.requests).toHaveLength(1);

    const discover = bundle.requests[0].spec;
    expect(discover.url).toBe("<<url_listener>>/api/curations/v6/discover");
    expect(discover.description).toContain("v5_spots");
    expect(discover.headers.map((h) => h.key)).toEqual(["fa-token", "fa-lang"]);
    expect(discover.headers[0].description).toBe("Listener or guest JWT token");
    expect(discover.query_params[0].description).toBe("Optional. 1-based page of spots.");

    expect(discover.examples.map((e) => e.name)).toEqual([
      "200 Guest",
      "200 Listener",
      "401",
      "200 Past Last Page",
      "500",
    ]);
    expect(discover.examples[0].request_overrides.headers).toEqual([
      { key: "fa-token", value: "<<fa_guest_token>>", active: true, description: "" },
    ]);
    expect(discover.examples[3].request_overrides.query_params).toEqual([
      { key: "page", value: "999", active: true, description: "" },
    ]);

    // Verify Hoppscotch JSON round-trip export and AI Markdown Spec generation.
    const reExported = exportToHoppscotchJson(bundle);
    const reParsed = parseHoppscotchJson(reExported);
    expect(reParsed.requests[0].spec.examples).toHaveLength(5);

    const md = requestToMarkdownSpec(discover);
    expect(md).toContain("GET <<url_listener>>/api/curations/v6/discover?page=1");
    expect(md).toContain("`fa-token`");
    expect(md).toContain("#### 200 Guest (`200 OK`)");
    expect(md).toContain("<<fa_guest_token>>");
  });

  it("parses and generates multiline cURL commands with auth, headers, JSON, and insecure flags", () => {
    const rawCurl = `curl -X POST 'https://api.example.com/v1/users/:orgId?notify=true' \\
      -k \\
      -H 'Authorization: Bearer {{api_token}}' \\
      -H 'X-Trace: 123' \\
      --data-raw '{"name":"Ada"}'`;

    expect(isCurlCommand(rawCurl)).toBe(true);
    const spec = parseCurlCommand(rawCurl);
    expect(spec.method).toBe("POST");
    expect(spec.url).toBe("https://api.example.com/v1/users/:orgId");
    expect(spec.path_params[0].key).toBe("orgId");
    expect(spec.query_params).toEqual([
      { key: "notify", value: "true", active: true, description: "" },
    ]);
    expect(spec.auth.type).toBe("bearer");
    expect(spec.auth.token).toBe("{{api_token}}");
    expect(spec.body.mode).toBe("json");
    expect(spec.settings.verify_ssl).toBe(false);

    const exportedCurl = toCurlCommand(spec, {
      api_token: { value: "live-jwt", source: ".env.local", is_secret: true },
    });
    expect(exportedCurl).toContain("Authorization: Bearer live-jwt");
    expect(exportedCurl).toContain("--insecure");
  });

  it("imports Postman v2.1 collections with nested folders, auth, and saved responses", () => {
    const postmanJson = JSON.stringify({
      info: {
        name: "Team Service",
        description: "Postman v2.1 docs",
        schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
      },
      auth: {
        type: "bearer",
        bearer: [{ key: "token", value: "{{service_jwt}}" }],
      },
      variable: [
        { key: "baseUrl", value: "https://api.example.com", type: "string" },
        { key: "service_jwt", value: "secret-jwt-123", type: "secret" },
        { key: "ignoredVar", value: "skip", disabled: true },
      ],
      item: [
        {
          name: "Billing",
          item: [
            {
              name: "Get Invoice",
              request: {
                method: "GET",
                header: [{ key: "X-Region", value: "eu", description: "Routing region" }],
                url: {
                  raw: "https://api.example.com/invoices/:invoiceId?expand=lines",
                  query: [{ key: "expand", value: "lines", description: "Include line items" }],
                  variable: [{ key: "invoiceId", value: "inv_123", description: "Invoice ID" }],
                },
              },
              response: [
                {
                  name: "200 Invoice Found",
                  status: "OK",
                  code: 200,
                  header: [{ key: "content-type", value: "application/json" }],
                  body: '{"id":"inv_123"}',
                },
              ],
            },
          ],
        },
      ],
    });

    const bundle = parsePostmanJson(postmanJson);
    expect(bundle.collection.auth.type).toBe("bearer");
    expect(bundle.folders).toHaveLength(1);
    expect(bundle.folders[0].rel_path).toBe("billing");
    expect(bundle.requests).toHaveLength(1);
    expect(bundle.requests[0].rel_path).toBe("billing/get-invoice.yaml");
    expect(bundle.requests[0].spec.path_params[0].value).toBe("inv_123");
    expect(bundle.requests[0].spec.examples[0].name).toBe("200 Invoice Found");
    expect(bundle.environments).toEqual([
      {
        name: "Team Service",
        variables: { baseUrl: "https://api.example.com" },
        secrets: { service_jwt: "secret-jwt-123" },
      },
    ]);
  });

  it("parses and auto-detects Postman and Hoppscotch environment JSON files", () => {
    const postmanEnv = JSON.stringify({
      name: "Staging",
      _postman_variable_scope: "environment",
      values: [
        { key: "baseUrl", value: "https://staging.example.com", type: "default", enabled: true },
        { key: "apiKey", value: "sec_999", type: "secret", enabled: true },
        { key: "disabledKey", value: "nope", enabled: false },
      ],
    });
    expect(detectJsonImportKind(postmanEnv)).toBe("environment");
    expect(parseEnvironmentJson(postmanEnv)).toEqual([
      {
        name: "Staging",
        variables: { baseUrl: "https://staging.example.com" },
        secrets: { apiKey: "sec_999" },
      },
    ]);

    const hoppEnvs = JSON.stringify([
      {
        v: 2,
        name: "Production",
        variables: [
          { key: "url_listener", initialValue: "", currentValue: "https://api.example.com", secret: false },
          { key: "fa_token", initialValue: "", currentValue: "prod_tok", secret: true },
        ],
      },
    ]);
    expect(detectJsonImportKind(hoppEnvs)).toBe("environment");
    expect(parseEnvironmentJson(hoppEnvs)).toEqual([
      {
        name: "Production",
        variables: { url_listener: "https://api.example.com" },
        secrets: { fa_token: "prod_tok" },
      },
    ]);
  });
});
