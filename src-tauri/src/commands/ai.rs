use crate::{db::settings, AppState};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::State;

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    ExplainTerms,
    CompareReferences,
    CheckOmissions,
    PolishOral,
    AudienceQuestions,
    SummarizeHandout,
}
#[derive(Deserialize)]
pub struct AssistantRequest {
    pub action: Action,
    pub content: String,
    pub context: Option<String>,
}
fn prompt(action: Action) -> &'static str {
    match action {
        Action::ExplainTerms => "结合本段解释疑难字词，列出读音、语境义与不确定处。",
        Action::CompareReferences => "只比较所给参考材料，简述共同点和分歧，不复述长段译文。",
        Action::CheckOmissions => "逐句对照提供的原文和白话，标出可能遗漏或增译的位置。",
        Action::PolishOral => "保留原意和个人语气，改写为适合口头分享的短句。",
        Action::AudienceQuestions => "提出三个适合初读者讨论的开放问题。",
        Action::SummarizeHandout => "将提供的公开内容整理成简短学员讲义。",
    }
}
fn failure(code: &str, message: &str) -> Value {
    json!({"ok":false,"code":code,"message":message,"content":""})
}
async fn chat(base: &str, key: &str, model: &str, instruction: &str, content: &str) -> Value {
    if key.trim().is_empty() {
        return failure(
            "missing_api_key",
            "请先在设置中填写 API Key。未配置时仍可正常研读和备课。",
        );
    }
    if base.trim().is_empty() || model.trim().is_empty() {
        return failure("missing_config", "请填写接口地址和模型名称。");
    }
    let base = base.trim().trim_end_matches('/');
    let url = if base.ends_with("/chat/completions") {
        base.to_owned()
    } else {
        format!("{base}/chat/completions")
    };
    let Ok(url) = reqwest::Url::parse(&url) else {
        return failure("invalid_url", "请检查接口地址。");
    };
    if !(url.scheme() == "https"
        || url.scheme() == "http"
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
    {
        return failure("invalid_url", "请使用 HTTPS 或本机接口。");
    }
    let Ok(client) = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(60))
        .build()
    else {
        return failure("client_error", "无法初始化网络连接。");
    };
    let body = json!({"model":model.trim(),"messages":[{"role":"system","content":format!("你是克制的庄子研读助教。只依据所给材料，不编造出处；区分原文与个人理解。{instruction}")},{"role":"user","content":content}]});
    let Ok(response) = client
        .post(url)
        .bearer_auth(key.trim())
        .json(&body)
        .send()
        .await
    else {
        return failure("network_error", "连接失败，请检查网络与接口地址。");
    };
    if !response.status().is_success() {
        return failure(
            "http_error",
            &format!("服务返回 {}，请检查地址、密钥或模型。", response.status()),
        );
    }
    if let Ok(v) = response.json::<Value>().await {
        if let Some(s) = v["choices"][0]["message"]["content"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
        {
            return json!({"ok":true,"code":"ok","message":"请求成功","content":s});
        }
    }
    failure("invalid_response", "服务返回的内容为空或格式不兼容。")
}
pub fn reject_private_references(c: &rusqlite::Connection, text: &str) -> crate::db::Result<()> {
    crate::db::check_local_only(text)?;
    let blocked:bool=c.query_row("SELECT EXISTS(SELECT 1 FROM builtin_references WHERE ai_allowed=0 AND length(content)>0 AND instr(?1,content)>0)",[text],|r|r.get(0))?;
    if blocked {
        return Err("材料含仅供本地研读的学者译文，请移除后重试".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn invoke_ai_assistant(
    store: State<'_, AppState>,
    request: AssistantRequest,
) -> Result<Value, String> {
    let text = match request.context {
        Some(ctx) => format!("{ctx}\n\n{}", request.content),
        None => request.content,
    };
    let (s, key) = store.query(|c| {
        reject_private_references(c, &text)?;
        Ok((settings(c)?, super::backup::ai_key(c)?))
    })?;
    Ok(chat(
        s["ai_base_url"].as_str().unwrap_or_default(),
        &key,
        s["ai_model"].as_str().unwrap_or_default(),
        prompt(request.action),
        &text,
    )
    .await)
}
#[tauri::command]
pub async fn test_ai_connection(base_url: String, api_key: String, model: String) -> Value {
    chat(&base_url, &api_key, &model, "只回复 OK", "连接测试").await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_key_never_connects() {
        let r = tauri::async_runtime::block_on(chat("", "", "", "", ""));
        assert_eq!(r["code"], "missing_api_key");
        assert_eq!(r["ok"], false);
    }

    #[test]
    fn rejects_insecure_remote_before_sending() {
        let result = tauri::async_runtime::block_on(chat(
            "http://example.invalid/v1",
            "dummy",
            "model",
            "",
            "",
        ));
        assert_eq!(result["code"], "invalid_url");
    }

    #[cfg(feature = "loopback-test")]
    #[test]
    fn local_compatible_endpoint() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1/", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut client, _) = listener.accept().unwrap();
            client
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut bytes = Vec::new();
            let mut buf = [0; 2048];
            loop {
                let n = client.read(&mut buf).unwrap();
                assert!(n > 0);
                bytes.extend_from_slice(&buf[..n]);
                if let Some(pos) = bytes.windows(4).position(|b| b == b"\r\n\r\n") {
                    if let Ok(body) = serde_json::from_slice::<Value>(&bytes[pos + 4..]) {
                        let headers = String::from_utf8_lossy(&bytes[..pos]).to_lowercase();
                        assert!(headers.starts_with("post /v1/chat/completions "));
                        assert!(headers.contains("authorization: bearer dummy"));
                        assert_eq!(body["model"], "local");
                        assert_eq!(body["messages"][1]["content"], "连接测试");
                        break;
                    }
                }
            }
            let body = r#"{"choices":[{"message":{"content":"OK"}}]}"#;
            write!(
                client,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        });
        let result = tauri::async_runtime::block_on(test_ai_connection(
            base,
            "dummy".into(),
            "local".into(),
        ));
        assert_eq!(result["content"], "OK", "{result}");
        server.join().unwrap();
    }
}
