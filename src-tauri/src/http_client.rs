use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::time::{Duration, Instant};

use base64::Engine;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION, CONTENT_TYPE, USER_AGENT};
use reqwest::multipart::{Form, Part};
use reqwest::{Method, redirect::Policy};
use url::Url;

use crate::models::{HttpResponseOutput, KeyValueItem, RequestSpec};
use crate::variables::{apply_path_params, interpolate};

/// Executes a single HTTP request according to `spec`, interpolating `{{var}}` and `<<var>>`
/// placeholders across URL, path/query params, headers, auth, and body fields.
pub async fn execute_request(
    spec: &RequestSpec,
    vars: &BTreeMap<String, String>,
) -> Result<HttpResponseOutput, String> {
    let method_str = spec.method.trim().to_uppercase();
    if method_str.is_empty() {
        return Err("HTTP method cannot be empty".to_string());
    }
    let method = Method::from_bytes(method_str.as_bytes())
        .map_err(|_| format!("Unsupported HTTP method: {method_str}"))?;

    let url = build_request_url(spec, vars)?;

    let redirect_policy = if spec.settings.follow_redirects {
        Policy::limited(10)
    } else {
        Policy::none()
    };

    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(!spec.settings.verify_ssl)
        .redirect(redirect_policy)
        .timeout(Duration::from_millis(spec.settings.timeout_ms.max(100)))
        .build()
        .map_err(|e| format!("Failed building HTTP client: {e}"))?;

    let (headers, has_explicit_content_type) = build_headers(spec, vars)?;
    let is_multipart = spec.body.mode == "multipart";

    let mut req_builder = client.request(method, url.clone());

    for (name, value) in headers.iter() {
        // Let reqwest generate `multipart/form-data; boundary=...` automatically.
        if is_multipart && name == CONTENT_TYPE {
            continue;
        }
        req_builder = req_builder.header(name, value);
    }

    req_builder = attach_body(req_builder, spec, vars, has_explicit_content_type).await?;

    let started = Instant::now();
    let response = req_builder
        .send()
        .await
        .map_err(|e| format_reqwest_error(&e))?;

    let status = response.status().as_u16();
    let status_text = response
        .status()
        .canonical_reason()
        .unwrap_or("")
        .to_string();
    let resolved_url = response.url().to_string();

    let resp_headers: Vec<KeyValueItem> = response
        .headers()
        .iter()
        .map(|(k, v)| KeyValueItem {
            key: k.as_str().to_string(),
            value: v.to_str().unwrap_or("<non-ascii>").to_string(),
            active: true,
            description: String::new(),
        })
        .collect();

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Failed reading response body: {e}"))?;
    let elapsed_ms = started.elapsed().as_millis() as u64;
    let size_bytes = bytes.len();
    let body = decode_response_body(&bytes);

    Ok(HttpResponseOutput {
        status,
        status_text,
        elapsed_ms,
        size_bytes,
        headers: resp_headers,
        body,
        resolved_url,
    })
}

fn build_request_url(spec: &RequestSpec, vars: &BTreeMap<String, String>) -> Result<Url, String> {
    let raw = spec.url.trim();
    if raw.is_empty() {
        return Err("Request URL cannot be empty".to_string());
    }

    let interpolated = interpolate(raw, vars);
    // Surface unresolved host variables clearly instead of prepending `http://` onto `<<host>>`.
    if interpolated.starts_with("<<") || interpolated.starts_with("{{") {
        return Err(format!("Unresolved variable in URL: {interpolated}"));
    }

    let with_scheme = if interpolated.contains("://") {
        interpolated
    } else {
        format!("http://{interpolated}")
    };

    let with_paths = apply_path_params(&with_scheme, &spec.path_params, vars);
    let mut url = Url::parse(&with_paths).map_err(|e| format!("Invalid URL '{with_paths}': {e}"))?;

    let active_query: Vec<(String, String)> = spec
        .query_params
        .iter()
        .filter(|q| q.active && !q.key.trim().is_empty())
        .map(|q| (interpolate(q.key.trim(), vars), interpolate(&q.value, vars)))
        .collect();

    let api_key_query = if spec.auth.auth_type == "api_key" && spec.auth.add_to == "query" {
        let k = interpolate(spec.auth.key_name.trim(), vars);
        if !k.is_empty() {
            Some((k, interpolate(&spec.auth.key_value, vars)))
        } else {
            None
        }
    } else {
        None
    };

    if !active_query.is_empty() || api_key_query.is_some() {
        let mut pairs = url.query_pairs_mut();
        for (k, v) in active_query {
            pairs.append_pair(&k, &v);
        }
        if let Some((k, v)) = api_key_query {
            pairs.append_pair(&k, &v);
        }
    }

    Ok(url)
}

/// Builds request headers and returns `(HeaderMap, has_explicit_content_type)` so body encoders
/// only apply default `Content-Type` headers when the caller did not specify one.
fn build_headers(
    spec: &RequestSpec,
    vars: &BTreeMap<String, String>,
) -> Result<(HeaderMap, bool), String> {
    let mut map = HeaderMap::new();
    let mut seen_lower = HashSet::new();

    for item in spec.headers.iter().filter(|h| h.active && !h.key.trim().is_empty()) {
        let raw_name = interpolate(item.key.trim(), vars);
        let raw_val = interpolate(&item.value, vars);
        let name = HeaderName::from_bytes(raw_name.as_bytes())
            .map_err(|e| format!("Invalid header name '{raw_name}': {e}"))?;
        let val = HeaderValue::from_str(&raw_val)
            .map_err(|e| format!("Invalid value for header '{raw_name}': {e}"))?;
        seen_lower.insert(name.as_str().to_string());
        map.append(name, val);
    }

    if !seen_lower.contains(USER_AGENT.as_str()) {
        map.insert(USER_AGENT, HeaderValue::from_static("Courier/0.1.0"));
    }

    // Explicit `Authorization` header takes precedence over the Auth tab config.
    if !seen_lower.contains(AUTHORIZATION.as_str()) {
        match spec.auth.auth_type.as_str() {
            "bearer" => {
                let token = interpolate(spec.auth.token.trim(), vars);
                if !token.is_empty() {
                    let header_val = HeaderValue::from_str(&format!("Bearer {token}"))
                        .map_err(|e| format!("Invalid Bearer token characters: {e}"))?;
                    map.insert(AUTHORIZATION, header_val);
                }
            }
            "basic" => {
                let user = interpolate(&spec.auth.username, vars);
                let pass = interpolate(&spec.auth.password, vars);
                if !user.is_empty() || !pass.is_empty() {
                    let encoded = base64::engine::general_purpose::STANDARD
                        .encode(format!("{user}:{pass}"));
                    let header_val = HeaderValue::from_str(&format!("Basic {encoded}"))
                        .map_err(|e| format!("Invalid Basic auth header: {e}"))?;
                    map.insert(AUTHORIZATION, header_val);
                }
            }
            "api_key" if spec.auth.add_to != "query" => {
                let key_name = interpolate(spec.auth.key_name.trim(), vars);
                let key_val = interpolate(&spec.auth.key_value, vars);
                if !key_name.is_empty() {
                    let name = HeaderName::from_bytes(key_name.as_bytes())
                        .map_err(|e| format!("Invalid API key header name '{key_name}': {e}"))?;
                    let val = HeaderValue::from_str(&key_val)
                        .map_err(|e| format!("Invalid API key header value: {e}"))?;
                    map.insert(name, val);
                }
            }
            _ => {}
        }
    }

    let has_content_type = seen_lower.contains(CONTENT_TYPE.as_str());
    Ok((map, has_content_type))
}

async fn attach_body(
    mut builder: reqwest::RequestBuilder,
    spec: &RequestSpec,
    vars: &BTreeMap<String, String>,
    has_explicit_content_type: bool,
) -> Result<reqwest::RequestBuilder, String> {
    match spec.body.mode.as_str() {
        "none" | "" => Ok(builder),
        "json" => {
            if !has_explicit_content_type {
                builder = builder.header(CONTENT_TYPE, "application/json");
            }
            Ok(builder.body(interpolate(&spec.body.content, vars)))
        }
        "raw" => {
            if !has_explicit_content_type {
                builder = builder.header(CONTENT_TYPE, "text/plain; charset=utf-8");
            }
            Ok(builder.body(interpolate(&spec.body.content, vars)))
        }
        "urlencoded" => {
            if !has_explicit_content_type {
                builder = builder.header(CONTENT_TYPE, "application/x-www-form-urlencoded");
            }
            let mut serializer = url::form_urlencoded::Serializer::new(String::new());
            for field in spec
                .body
                .form_fields
                .iter()
                .filter(|f| f.active && !f.key.trim().is_empty())
            {
                serializer.append_pair(
                    &interpolate(field.key.trim(), vars),
                    &interpolate(&field.value, vars),
                );
            }
            Ok(builder.body(serializer.finish()))
        }
        "multipart" => {
            let mut form = Form::new();
            for field in spec
                .body
                .multipart_fields
                .iter()
                .filter(|f| f.active && !f.key.trim().is_empty())
            {
                let key = interpolate(field.key.trim(), vars);
                if field.field_type == "file" {
                    let path_str = interpolate(field.value.trim(), vars);
                    if path_str.is_empty() {
                        return Err(format!("Multipart file field '{key}' has no file selected"));
                    }
                    let bytes = tokio::fs::read(&path_str)
                        .await
                        .map_err(|e| format!("Failed reading file '{path_str}' for '{key}': {e}"))?;
                    let filename = Path::new(&path_str)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("upload.bin")
                        .to_string();
                    form = form.part(key, Part::bytes(bytes).file_name(filename));
                } else {
                    form = form.text(key, interpolate(&field.value, vars));
                }
            }
            Ok(builder.multipart(form))
        }
        other => Err(format!("Unsupported body mode: {other}")),
    }
}

/// Decodes UTF-8 responses directly, falls back to lossy decoding for legacy text encodings,
/// and summarizes binary payloads (containing NUL bytes) to avoid locking up the UI editor.
fn decode_response_body(bytes: &[u8]) -> String {
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    if bytes.iter().take(512).any(|&b| b == 0) {
        return format!("[Binary payload: {} bytes]", bytes.len());
    }
    String::from_utf8_lossy(bytes).into_owned()
}

fn format_reqwest_error(err: &reqwest::Error) -> String {
    if err.is_timeout() {
        "Request timed out".to_string()
    } else if err.is_connect() {
        format!("Connection failed: {err}")
    } else if err.is_redirect() {
        format!("Redirect error: {err}")
    } else {
        format!("HTTP request failed: {err}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AuthConfig, MultipartField, RequestBody, RequestSettings};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    /// Spawns a single-shot raw HTTP/1.1 echo server on localhost that returns the captured
    /// request string inside the response body (or a custom response when configured).
    async fn spawn_mock_server(custom_response: Option<String>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];

            // Read headers and full Content-Length payload if present.
            let mut expected_total: Option<usize> = None;
            loop {
                let n = socket.read(&mut chunk).await.unwrap_or(0);
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);

                if expected_total.is_none() {
                    if let Some(header_end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        let headers_str = String::from_utf8_lossy(&buf[..header_end]).to_lowercase();
                        let content_len = headers_str
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length:"))
                            .and_then(|v| v.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        expected_total = Some(header_end + 4 + content_len);
                    }
                }

                if let Some(total) = expected_total {
                    if buf.len() >= total {
                        break;
                    }
                }
            }

            let raw_req = String::from_utf8_lossy(&buf).to_string();
            let reply = custom_response.unwrap_or_else(|| {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nX-Server: courier-mock\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    raw_req.len(),
                    raw_req
                )
            });
            let _ = socket.write_all(reply.as_bytes()).await;
            let _ = socket.shutdown().await;
        });

        format!("http://{addr}")
    }

    #[tokio::test]
    async fn executes_get_with_path_query_and_bearer_auth() {
        let base = spawn_mock_server(None).await;
        let vars = BTreeMap::from([
            ("item_id".to_string(), "42".to_string()),
            ("jwt".to_string(), "secret-token".to_string()),
        ]);

        let spec = RequestSpec {
            name: "Get Item".into(),
            method: "GET".into(),
            url: format!("{base}/v1/items/:id"),
            path_params: vec![KeyValueItem {
                key: "id".into(),
                value: "{{item_id}}".into(),
                active: true,
                description: String::new(),
            }],
            query_params: vec![
                KeyValueItem {
                    key: "page".into(),
                    value: "2".into(),
                    active: true,
                    description: String::new(),
                },
                KeyValueItem {
                    key: "ignored".into(),
                    value: "nope".into(),
                    active: false,
                    description: String::new(),
                },
            ],
            auth: AuthConfig {
                auth_type: "bearer".into(),
                token: "<<jwt>>".into(),
                ..Default::default()
            },
            ..Default::default()
        };

        let out = execute_request(&spec, &vars).await.unwrap();
        assert_eq!(out.status, 200);
        assert!(out.body.starts_with("GET /v1/items/42?page=2 HTTP/1.1"));
        assert!(out.body.to_lowercase().contains("authorization: bearer secret-token"));
        assert!(out.headers.iter().any(|h| h.key == "x-server" && h.value == "courier-mock"));
    }

    #[tokio::test]
    async fn executes_post_json_and_basic_auth() {
        let base = spawn_mock_server(None).await;
        let spec = RequestSpec {
            method: "POST".into(),
            url: format!("{base}/login"),
            auth: AuthConfig {
                auth_type: "basic".into(),
                username: "alice".into(),
                password: "pw".into(),
                ..Default::default()
            },
            body: RequestBody {
                mode: "json".into(),
                content: r#"{"hello":"world"}"#.into(),
                ..Default::default()
            },
            ..Default::default()
        };

        let out = execute_request(&spec, &BTreeMap::new()).await.unwrap();
        assert_eq!(out.status, 200);
        assert!(out.body.to_lowercase().contains("content-type: application/json"));
        assert!(out.body.to_lowercase().contains("authorization: basic ywxp22u6chc=")
            || out.body.to_lowercase().contains("authorization: basic ywxpy2u6chc="));
        assert!(out.body.ends_with(r#"{"hello":"world"}"#));
    }

    #[tokio::test]
    async fn executes_multipart_file_upload_and_api_key_query() {
        let base = spawn_mock_server(None).await;
        let tmp_path = std::env::temp_dir().join(format!("courier_upload_{}.txt", uuid::Uuid::new_v4()));
        tokio::fs::write(&tmp_path, b"hello multipart file").await.unwrap();

        let spec = RequestSpec {
            method: "POST".into(),
            url: format!("{base}/upload"),
            auth: AuthConfig {
                auth_type: "api_key".into(),
                key_name: "api_key".into(),
                key_value: "k-999".into(),
                add_to: "query".into(),
                ..Default::default()
            },
            body: RequestBody {
                mode: "multipart".into(),
                multipart_fields: vec![
                    MultipartField {
                        key: "note".into(),
                        value: "attached".into(),
                        field_type: "text".into(),
                        active: true,
                        description: String::new(),
                    },
                    MultipartField {
                        key: "document".into(),
                        value: tmp_path.to_string_lossy().to_string(),
                        field_type: "file".into(),
                        active: true,
                        description: String::new(),
                    },
                ],
                ..Default::default()
            },
            ..Default::default()
        };

        let out = execute_request(&spec, &BTreeMap::new()).await.unwrap();
        let _ = tokio::fs::remove_file(&tmp_path).await;

        assert_eq!(out.status, 200);
        assert!(out.body.starts_with("POST /upload?api_key=k-999 HTTP/1.1"));
        assert!(out.body.to_lowercase().contains("content-type: multipart/form-data; boundary="));
        assert!(out.body.contains("hello multipart file"));
    }

    #[tokio::test]
    async fn respects_follow_redirects_false() {
        let redirect_reply = "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:9/never\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string();
        let base = spawn_mock_server(Some(redirect_reply)).await;

        let spec = RequestSpec {
            method: "GET".into(),
            url: format!("{base}/old"),
            settings: RequestSettings {
                verify_ssl: true,
                follow_redirects: false,
                timeout_ms: 5_000,
            },
            ..Default::default()
        };

        let out = execute_request(&spec, &BTreeMap::new()).await.unwrap();
        assert_eq!(out.status, 302);
    }

    #[tokio::test]
    async fn rejects_unresolved_host_variable_cleanly() {
        let spec = RequestSpec {
            method: "GET".into(),
            url: "<<url_listener>>/api/v6/discover".into(),
            ..Default::default()
        };
        let err = execute_request(&spec, &BTreeMap::new()).await.unwrap_err();
        assert!(err.contains("Unresolved variable"));
    }
}
