use super::{db, json, routes, AgentBridgeScopes, AppHandle, Arc, Connection, Logs, Mutex, V};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    server::conn::http1,
    service::service_fn,
    Request, Response,
};
use hyper_util::rt::TokioIo;
use std::{collections::HashMap, convert::Infallible, time::Duration};
use subtle::ConstantTimeEq;
use tokio::{net::TcpListener, sync::Semaphore, time::timeout};

pub(super) struct Session {
    pub port: u16,
    pub token: String,
    pub scopes: AgentBridgeScopes,
    pub logs: Logs,
    pub app: Option<AppHandle>,
    pub conn: Mutex<Connection>,
    pub keys: Arc<Mutex<HashMap<String, String>>>,
}
pub(super) async fn serve(tcp: TcpListener, session: Arc<Session>) {
    let limit = Arc::new(Semaphore::new(32));
    loop {
        let Ok((socket, _)) = tcp.accept().await else {
            tokio::time::sleep(Duration::from_millis(30)).await;
            continue;
        };
        let Ok(slot) = limit.clone().try_acquire_owned() else {
            continue;
        };
        let s = session.clone();
        tokio::spawn(async move {
            let _slot = slot;
            let _ = timeout(
                Duration::from_secs(15),
                http1::Builder::new()
                    .keep_alive(false)
                    .max_buf_size(32768)
                    .serve_connection(
                        TokioIo::new(socket),
                        service_fn(move |req| handle(s.clone(), req)),
                    ),
            )
            .await;
        });
    }
}
async fn handle(
    s: Arc<Session>,
    req: Request<Incoming>,
) -> Result<Response<Full<Bytes>>, Infallible> {
    let method = req.method().to_string();
    let path = req.uri().path().to_owned();
    let (status, body) = dispatch(&s, req)
        .await
        .unwrap_or_else(|_| (500, json!({"error":"本地数据处理失败"})));
    let summary = hyper::StatusCode::from_u16(status)
        .ok()
        .and_then(|v| v.canonical_reason())
        .unwrap_or("请求完成");
    if let Ok(mut logs) = s.logs.lock() {
        if logs.len() >= 20 {
            logs.pop_front();
        }
        let route = match path
            .strip_prefix("/api/v1/")
            .and_then(|x| x.split('/').next())
        {
            Some(
                resource @ ("health" | "chapters" | "basket" | "notes" | "interpretations"
                | "schema" | "lessons"),
            ) => format!(
                "/api/v1/{resource}{}",
                if path.matches('/').count() > 3 {
                    "/:id"
                } else {
                    ""
                }
            ),
            _ => "/未知路径".into(),
        };
        logs.push_back(json!({"timestamp":db::now(),"method":if matches!(method.as_str(),"GET"|"POST"|"PUT"){method.as_str()}else{"OTHER"},"path":route,"status":status,"summary":summary}));
    }
    Ok(Response::builder()
        .status(status)
        .header("content-type", "application/json; charset=utf-8")
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff")
        .body(Full::new(Bytes::from(body.to_string())))
        .expect("固定响应头"))
}
async fn dispatch(s: &Session, req: Request<Incoming>) -> db::Result<(u16, V)> {
    let (p, body) = req.into_parts();
    let header = |key: &str| {
        p.headers
            .get(key)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
    };
    let host = header("host");
    if p.headers.get_all("host").iter().count() != 1
        || !(host == format!("127.0.0.1:{}", s.port) || host == format!("localhost:{}", s.port))
        || p.uri.authority().is_some()
    {
        return Ok((403, json!({"error":"Host 不允许"})));
    }
    let health = p.method == "GET" && p.uri.path() == "/api/v1/health";
    if !health
        && (p.headers.get_all("authorization").iter().count() != 1
            || !bool::from(
                header("authorization")
                    .as_bytes()
                    .ct_eq(format!("Bearer {}", s.token).as_bytes()),
            ))
    {
        return Ok((401, json!({"error":"需要有效临时令牌"})));
    }
    const MAX: usize = 2 * 1024 * 1024;
    let large = || Ok((413, json!({"error":"请求体超过 2 MiB"})));
    if header("content-length").parse::<u64>().unwrap_or(0) > MAX as u64 {
        return large();
    }
    let Ok(data) = Limited::new(body, MAX).collect().await else {
        return large();
    };
    if health {
        return Ok((200, json!({"ok":true,"app":"haoshang"})));
    }
    routes::route(s, &p, &data.to_bytes())
}
